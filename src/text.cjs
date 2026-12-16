/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 计算文档变更、源码范围与并发编辑偏移。
 */
function getDifference(before, after) {
  let start = 0;
  const limit = Math.min(before.length, after.length);
  while (start < limit && before[start] === after[start]) start++;
  let end = before.length;
  let nextEnd = after.length;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  return { start, end, text: after.slice(start, nextEnd) };
}

function replaceRange(text, change) {
  return text.slice(0, change.start) + change.text + text.slice(change.end);
}

function getLineRange(text, sourcepos) {
  const match = /^(\d+):\d+-(\d+):\d+$/.exec(sourcepos || '');
  if (!match) return;
  const first = Number(match[1]);
  const last = Number(match[2]);
  const lines = text.split('\n');
  if (first < 1 || last < first || last > lines.length) return;
  const start = first === 1 ? 0 : lines.slice(0, first - 1).join('\n').length + 1;
  const end = start + lines.slice(first - 1, last).join('\n').length;
  return { start, end };
}

function getSectionRange(text, headingPosition, nextPosition) {
  const heading = getLineRange(text, headingPosition);
  if (!heading) return;
  const limit = nextPosition === undefined ? text.length : getLineRange(text, nextPosition)?.start;
  if (limit === undefined || limit < heading.end) return;
  const start = Math.max(heading.start, text.startsWith('\uFEFF') ? 1 : 0);
  const section = text.slice(start, limit);
  // 最后一个正文行的尾空格可以表示硬换行，章节间的空白留在编辑范围外。
  const newline = section.indexOf('\n', section.trimEnd().length);
  return { start, end: newline < 0 ? limit : start + newline };
}

function rebaseRange(range, before, after) {
  if (before === after) return range;
  const change = getDifference(before, after);
  const delta = after.length - before.length;
  if (change.end <= range.start) return { start: range.start + delta, end: range.end + delta };
  if (change.start >= range.end) return range;
  return undefined;
}

// GitLab 和 Comrak 使用 UTF-8 字节列，VS Code 和 DOM 使用 UTF-16 偏移。
function getSourceRange(text, sourcepos) {
  const match = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(sourcepos || '');
  if (!match) return;
  const line = getLineRange(text, sourcepos);
  if (!line) return;
  const lines = text.slice(line.start, line.end).split('\n');
  const encoder = new TextEncoder();
  const first = encoder.encode(lines[0]);
  const last = lines.length === 1 ? first : encoder.encode(lines.at(-1));
  const start = Number(match[2]) - 1;
  const end = Number(match[4]);
  if (start < 0 || start > first.length || end > last.length) return;
  if (lines.length === 1 && start > end) return;
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  return {
    start: line.start + decoder.decode(first.subarray(0, start)).length,
    end: line.end - lines.at(-1).length + decoder.decode(last.subarray(0, end)).length,
  };
}

function getProseRange(text, sourcepos, heading = false) {
  const range = getSourceRange(text, sourcepos);
  if (!range || !heading) return range;
  const raw = text.slice(range.start, range.end);
  const underline = raw.lastIndexOf('\n');
  if (underline >= 0) return { start: range.start, end: range.start + underline };
  const prefix = /^#{1,6}(?:[ \t]+|$)/.exec(raw);
  if (!prefix) return range;
  const body = raw.slice(prefix[0].length).replace(/(?:^|[ \t]+)#+[ \t]*$/, '');
  const start = range.start + prefix[0].length;
  return { start, end: start + body.length };
}

// Comrak 在单元格内解析行内标记前会将 \| 还原为 |，列号需映射回源码。
function getCellOffsets(bytes, start, end) {
  if (!bytes.subarray(start, end).includes('\\|')) return offset => offset;
  const offsets = [];
  for (let offset = start; offset < end; offset++) {
    offsets.push(offset);
    if (bytes[offset] === 92 && bytes[offset + 1] === 124) offset++;
  }
  offsets.push(end);
  return column => offsets[column - start];
}

function getCellDraft(text, sourcepos, breakColumns, range = getSourceRange(text, sourcepos)) {
  if (!range) return;
  const raw = text.slice(range.start, range.end);
  const padding = raw.trim() ? raw.match(/^[ \t]*/)[0].length : Math.ceil(raw.length / 2);
  const source = raw.slice(padding).replace(/[ \t]+$/, '');
  const start = range.start + padding;
  const breaks = [];
  let column = Number(sourcepos.split(':')[1].split('-')[0]) + padding;
  let previous = 0;
  const encoder = new TextEncoder();
  const value = source.replace(/<br[ \t]*\/?>/gi, (tag, offset) => {
    // Comrak 在解析表格的行内标记前会去掉竖线前的转义符。
    column += encoder.encode(source.slice(previous, offset).replaceAll('\\|', '|')).length;
    const isBreak = breakColumns.has(column);
    previous = offset + tag.length;
    column += tag.length;
    if (!isBreak) return tag;
    breaks.push(tag);
    return '\n';
  });
  return { ...range, start, end: start + source.length, value, breaks };
}

function getPrefixedDraft(text, sourcepos, offsets) {
  const range = getLineRange(text, sourcepos);
  if (!range) return;
  const lines = text.slice(range.start, range.end).split('\n');
  const columns = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(sourcepos);
  if (lines.length !== offsets.length) return;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
  const prefix = (line, bytes) => decoder.decode(encoder.encode(line).subarray(0, bytes));
  const first = prefix(lines[0], Number(columns[2]) - 1);
  const continuation = prefix(lines[0], offsets[0]).replace(/[^>\t ]/g, ' ');
  const last = prefix(lines.at(-1), Number(columns[4])).trimEnd();
  // 空的首行可以紧接任务标记。开始输入时补上标记与正文之间的空格。
  const joiner = first === lines[0] && /\[[ xX~]\]$/.test(first) ? ' ' : '';
  const end = range.end - lines.at(-1).length + last.length;
  lines[lines.length - 1] = last;
  const prefixes = lines.slice(1).map((line, i) => prefix(line, offsets[i + 1]));
  const value = lines.map((line, i) => line.slice(i ? prefixes[i - 1].length : first.length)).join('\n');
  const start = range.start + first.length;
  return { start, end: Math.max(start, end), value, prefixes, continuation, joiner };
}

function encodePrefixedDraft(draft, value) {
  if (draft.value !== value) {
    const change = getDifference(draft.value, value);
    const countBreaks = part => part.split('\n').length - 1;
    const first = countBreaks(draft.value.slice(0, change.start));
    const removed = countBreaks(draft.value.slice(change.start, change.end));
    const added = countBreaks(change.text);
    const prefixes = draft.prefixes.slice(first, first + Math.min(removed, added));
    while (prefixes.length < added) prefixes.push(draft.continuation);
    draft.prefixes.splice(first, removed, ...prefixes);
    draft.value = value;
  }
  let index = 0;
  const joiner = value && !/^\s/.test(value) ? draft.joiner : '';
  return joiner + value.replace(/\n/g, () => '\n' + draft.prefixes[index++]);
}

function getEmptyListDraft(text, sourcepos) {
  const position = /^(\d+):(\d+)-/.exec(sourcepos || '');
  if (!position) return;
  const line = getLineRange(text, position[1] + ':1-' + position[1] + ':1');
  if (!line) return;
  const raw = text.slice(line.start, line.end);
  const bytes = new TextEncoder().encode(raw).length;
  const range = getSourceRange(text, position[1] + ':' + position[2] + '-' + position[1] + ':' + bytes);
  if (!range) return;
  const marker = /^([-+*]|\d{1,9}[.)])([ \t]*)(?:\[[ xX~]\][ \t]*)?$/.exec(text.slice(range.start, range.end));
  if (!marker) return;
  const continuation = text.slice(line.start, range.start).replace(/[^>\t ]/g, ' ') +
    ' '.repeat(marker[1].length) + (marker[2] || ' ');
  return { start: line.end, end: line.end, value: '', prefixes: [], continuation, joiner: /[ \t]$/.test(raw) ? '' : ' ' };
}

function getListBounds(text, sourcepos) {
  const block = getLineRange(text, sourcepos);
  if (!block) return;
  const first = sourcepos.split('-')[0];
  const marker = getSourceRange(text, first + '-' + first);
  if (!marker) return;
  if (!/^(?:[-+*]|\d{1,9}[.)])(?=[ \t\n]|$)/.test(text.slice(marker.start, block.end))) return;
  const prefix = text.slice(block.start, marker.start);
  const quoteDepth = prefix.split('>').length - 1;
  let end = block.end;
  // Comrak 的列表项范围可能包含后面的空行或引用分隔行。
  while (end > marker.start) {
    const newline = text.lastIndexOf('\n', end - 1);
    if (newline < marker.start) break;
    const line = text.slice(newline + 1, end);
    if (!/^[ \t>]*$/.test(line) || line.split('>').length - 1 > quoteDepth) break;
    end = newline;
  }
  return { block, marker, prefix, end };
}

function getListRemovalRange(text, sourcepos, emptyBody) {
  const bounds = getListBounds(text, sourcepos);
  if (!bounds) return;
  const { block, marker, prefix } = bounds;
  let { end } = bounds;
  if (emptyBody) {
    const remaining = text.slice(marker.start, emptyBody.start) + text.slice(emptyBody.end, end);
    if (!/^(?:[-+*]|\d{1,9}[.)])[ \t]*(?:\[[ xX~]\][ \t]*)?$/.test(remaining)) return;
  }
  // 嵌套列表可以和父项共用首行，如 "- - 子项"。
  if (/[^\uFEFF \t>]/.test(prefix)) return { start: marker.start, end };
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  let start = Math.max(block.start, bom);
  if (text[end] === '\n') {
    end++;
    const afterBlank = start === bom || text.slice(Math.max(0, start - 2), start) === '\n\n';
    if (afterBlank && text[end] === '\n') end++;
  } else if (start > bom) {
    start--;
  }
  return { start, end };
}

function readListMarker(lines, position) {
  const [first, column, last] = position.split(/[:-]/).map(Number);
  const line = lines[first - 1];
  if (!line) return;
  // 列表标记前的缩进、引用和父标记均为 ASCII，文首 BOM 占三个 UTF-8 字节。
  const offset = column - 1 - (line.startsWith('\uFEFF') ? 2 : 0);
  const match = /^([-+*]|(\d{1,9})[.)])(?=[ \t]|$)([ \t]*)(?:\[[ xX~]\]([ \t]+|$))?/.exec(line.slice(offset));
  if (!match) return;
  const [, bullet, digits, gap, taskGap] = match;
  return { first, last, offset, bullet, digits, gap: gap || ' ', taskGap };
}

function renumberListRows(source, first, rows) {
  const lines = source.split('\n');
  for (const row of rows) {
    const line = row.first - first;
    const column = line === 0 ? 0 : row.offset;
    const digits = String(Number(row.digits) + 1).padStart(row.digits.length, '0');
    lines[line] = lines[line].slice(0, column) + digits + lines[line].slice(column + row.digits.length);
    if (digits.length === row.digits.length) continue;
    // 编号增加一位时，在同级标记所在列补空格，子列表、引用和代码块一起右移。
    for (let i = line + 1; i <= row.last - first; i++) {
      if (/^[ \t>]*$/.test(lines[i])) continue;
      const indent = Math.min(row.offset, lines[i].match(/^[ \t>]*/)[0].length);
      lines[i] = lines[i].slice(0, indent) + ' ' + lines[i].slice(indent);
    }
  }
  return lines.join('\n');
}

function getListInsertion(text, positions, index, side) {
  const bounds = getListBounds(text, positions[index]);
  if (!bounds) return;
  const lines = text.split('\n');
  const rows = positions.map(position => readListMarker(lines, position));
  if (rows.some(row => !row)) return;
  const current = rows[index];
  const above = side === 'above';
  const slot = above ? index : index + 1;
  const indent = bounds.prefix.replace(/^\uFEFF/, '').replace(/[^>\t ]/g, ' ');
  const loose = rows.some((row, i) => i && /^[ \t>]*$/.test(lines[row.first - 2]));
  const separator = loose ? '\n' + indent.trimEnd() + '\n' : '\n';
  const start = above ? bounds.marker.start : bounds.end;
  const before = above ? '' : separator + indent;
  const after = above ? separator + indent : '';
  let bullet = current.bullet;
  let original = '';
  let tail = '';
  // 只顺延连续编号。重复使用 1. 或手工跳号的列表保留原有编号习惯。
  const sequential = current.digits && rows.every((row, i) => Number(row.digits) === Number(rows[0].digits) + i);
  if (sequential && Number(rows.at(-1).digits) < 999999999) {
    const number = String(Number(rows[0].digits) + slot).padStart(current.digits.length, '0');
    bullet = number + current.bullet.at(-1);
    if (slot < rows.length) {
      const end = getLineRange(text, positions.at(-1)).end;
      original = text.slice(start, end);
      const first = above ? current.first : text.slice(0, start).split('\n').length;
      tail = renumberListRows(original, first, rows.slice(slot));
    }
  }
  const task = current.taskGap !== undefined;
  const prefix = before + bullet + current.gap + (task ? '[ ]' + (current.taskGap || ' ') : '');
  const continuation = indent + ' '.repeat(bullet.length) + current.gap;
  return { start, end: start + original.length, prefix, continuation, suffix: after + tail,
    original, markerOffset: before.length, task };
}

function encodeListInsertion(plan, value) {
  if (!value.trim()) return plan.original;
  return plan.prefix + value.replaceAll('\n', '\n' + plan.continuation) + plan.suffix;
}

function escapeCellPipes(value) {
  return value.replace(/(?<!\\)\|/g, '\\|');
}

function encodeCellDraft(cell, value) {
  if (cell.value !== value) {
    const change = getDifference(cell.value, value);
    const countLines = part => part.split('\n').length - 1;
    const first = countLines(cell.value.slice(0, change.start));
    const removed = countLines(cell.value.slice(change.start, change.end));
    const added = countLines(change.text);
    cell.breaks = cell.breaks.slice(0, first).concat(Array(added).fill('<br>'), cell.breaks.slice(first + removed));
    cell.value = value;
  }
  let index = 0;
  const markdown = escapeCellPipes(value).replace(/\n/g, () => cell.breaks[index++]);
  return markdown ? (cell.prefix || '') + markdown + (cell.suffix || '') : '';
}

function getTaskRange(text, sourcepos, tableCell) {
  const position = /^(\d+):(\d+)-/.exec(sourcepos || '');
  if (!position) return;
  const line = getLineRange(text, position[1] + ':1-' + position[1] + ':1');
  if (!line) return;
  const bytes = new TextEncoder().encode(text.slice(line.start, line.end)).length;
  const range = getSourceRange(text, position[1] + ':' + position[2] + '-' + position[1] + ':' + bytes);
  if (!range) return;
  const pattern = tableCell ? /^\s*\[([ xX~])\]/ : /^(?:[ \t>]*(?:[-+*]|\d+[.)]))[ \t]+\[([ xX~])\]/;
  const match = pattern.exec(text.slice(range.start, range.end));
  if (!match) return;
  const start = range.start + match[0].length - 2;
  return { start, end: start + 1 };
}

module.exports = { getCellOffsets, getTaskRange, getDifference, replaceRange, getLineRange, getSectionRange, getSourceRange, getProseRange, getCellDraft, encodeCellDraft, escapeCellPipes, getPrefixedDraft, getEmptyListDraft, getListRemovalRange, encodePrefixedDraft, getListInsertion, encodeListInsertion, rebaseRange };
