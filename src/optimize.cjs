/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 按 Markdown 源码范围优化可见文字，保留标记和文档结构。
 */
const { parseLocal, renderLocal } = require('./render.cjs');
const { collectHeadings, getContentsEdit, hasManagedContents } = require('./contents.cjs');
const { getCellOffsets, escapeCellPipes, replaceRange } = require('./text.cjs');

// 这些标记可能属于普通 Text 节点，拆分后仅对偶数位置的正文执行替换。
const literals = [
  /&(?:#\d+|#x[\da-f]+|[a-z]\w*);|\\\||\[toc\]|\[[ x~]\]/,
  /\$\{[^{}]+\}|\{\{[^{}]+\}\}/,
  /:[\w+-]+:|@[\w.-]+/,
  /(?:https?:\/\/|www\.|[a-z]:[\\/]|(?:\.{1,2}|~)\/|(?<![\w\p{Script=Han}])\/)[^\s，。！？；、（）<>|]+/u,
];
const literalPattern = new RegExp('(' + literals.map(pattern => pattern.source).join('|') + ')', 'iu');

function validateReplacements(rules) {
  if (!Array.isArray(rules)) throw new Error('folio.optimize.replacements 应为数组。');
  for (const [index, rule] of rules.entries()) {
    const label = 'folio.optimize.replacements 第 ' + (index + 1) + ' 条规则';
    if (typeof rule?.find !== 'string' || !rule.find) throw new Error(label + '的 find 应为非空字符串。');
    if (typeof rule.replace !== 'string') throw new Error(label + '的 replace 应为字符串。');
    if (/[\r\n]/.test(rule.find + rule.replace)) throw new Error(label + '仅支持单行文本。');
  }
}

function needsSpace(left, right) {
  return (left === 'han' && right === 'word') || (left === 'word' && right === 'han');
}

function getTokenKind(token) {
  if (/\p{Script=Han}/u.test(token)) return 'han';
  if (/[A-Za-z]/.test(token)) return 'word';
}

function formatSpacing(text) {
  const tokens = /\p{Script=Han}+|[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*(?:\+\+|#)?/gu;
  let first, last, previous;
  let output = '';
  let end = 0;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    const kind = getTokenKind(token);
    const gap = text.slice(end, match.index);
    output += needsSpace(previous, kind) && /^[ \t　]*$/.test(gap) ? ' ' : gap;
    output += token;
    end = match.index + token.length;
    if (match.index === 0) first = kind;
    if (end === text.length) last = kind;
    previous = kind;
  }
  return { text: output + text.slice(end), first, last };
}

function formatText(source, rules) {
  const parts = source.split(literalPattern);
  let first, last;
  for (let index = 0; index < parts.length; index += 2) {
    let text = parts[index];
    for (const { find, replace } of rules.replacements) text = text.replaceAll(find, () => replace);
    if (rules.brackets) text = text.replaceAll('【', '「').replaceAll('】', '」');
    parts[index] = text;
    if (!rules.spacing) continue;
    const formatted = formatSpacing(text);
    parts[index] = formatted.text;
    if (index === 0) first = formatted.first;
    if (index === parts.length - 1) last = formatted.last;
  }
  return { text: parts.join(''), first, last };
}

function collectChanges(source, nodes, rules) {
  // sourcepos 使用 UTF-8 字节列。直接拼接原始字节可保留缩进、换行和标记。
  const bytes = Buffer.from(source);
  const contentsEnd = hasManagedContents(source) ? Buffer.byteLength(source.slice(0, getContentsEdit(source, []).end)) : 0;
  const lines = [0];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 10) lines.push(i + 1);
  }
  const changes = [];
  let headingsChanged = false;
  function visitNode(node, mapOffset) {
    const { value, sourcepos } = node.data;
    let start = lines[sourcepos.start.line - 1] + sourcepos.start.column - 1;
    if (value !== 'Document' && start < contentsEnd) return;
    let end = lines[sourcepos.end.line - 1] + sourcepos.end.column;
    if (mapOffset) {
      start = mapOffset(start);
      end = mapOffset(end);
    }
    switch (true) {
      case typeof value.Text === 'string': {
        if (start == null || end == null || end <= start) return;
        const raw = bytes.toString('utf8', start, end);
        if (raw !== value.Text && !raw.includes('&') && !raw.includes('\\|')) return;
        const formatted = formatText(raw, rules);
        const text = mapOffset ? escapeCellPipes(formatted.text) : formatted.text;
        if (text !== raw) changes.push({ start, end, text });
        return { start, end, first: formatted.first, last: formatted.last };
      }
      case !!value.Code: return { start, end, first: 'word', last: 'word' };
      case value === 'Escaped': return;
      case value === 'Emph':
        if (bytes.toString('utf8', start - 2, end + 2).toLowerCase() === '[[_toc_]]') return;
        break;
      case !!value.Link:
      case !!value.Image: {
        // 自动链接和简写引用的显示文字同时决定目标地址。
        const raw = bytes.toString('utf8', start, end);
        if (!/^!?\[/.test(raw) || !/\](?:\(|\[[^\]])/.test(raw)) return;
        break;
      }
      case value === 'TableCell':
        mapOffset = getCellOffsets(bytes, start, end);
        break;
    }
    const before = changes.length;
    let first, previous, codeTag;
    for (let index = node.first_child; index != null; index = nodes[index].next_sibling) {
      const child = nodes[index];
      const tag = child.data.value.HtmlInline;
      if (tag && /^<(code|kbd|pre|samp)\b/i.test(tag)) codeTag = true;
      if (codeTag) {
        if (tag && /^<\/(code|kbd|pre|samp)>/i.test(tag)) codeTag = false;
        previous = undefined;
        continue;
      }
      const current = visitNode(child, mapOffset);
      if (index === node.first_child) first = current?.first;
      if (current && previous?.end === current.start && needsSpace(previous?.last, current.first)) {
        changes.push({ start: current.start, end: current.start, text: ' ' });
      }
      previous = current;
    }
    if (value.Heading && changes.length !== before) headingsChanged = true;
    if (value.Link || ['Strong', 'Emph', 'Strikethrough'].includes(value)) {
      return { start, end, first, last: previous?.last };
    }
  }
  visitNode(nodes[0]);
  return { bytes, changes, updateContents: contentsEnd > 0 && headingsChanged };
}

function applyChanges(bytes, changes) {
  const parts = [];
  let offset = 0;
  changes.sort((a, b) => a.start - b.start || a.end - b.end);
  for (const change of changes) {
    if (change.start < offset) throw new Error('Markdown 文本范围重叠，请检查原文。');
    parts.push(bytes.subarray(offset, change.start), Buffer.from(change.text));
    offset = change.end;
  }
  parts.push(bytes.subarray(offset));
  return Buffer.concat(parts).toString('utf8');
}

function getProtectedLines(lines, nodes) {
  const protectedLines = new Uint8Array(lines.length);
  for (const { data: { value, sourcepos } } of nodes) {
    const block = value.CodeBlock || value.HtmlBlock;
    if (!block) continue;
    const start = sourcepos.start.line - 1;
    // 围栏包含起止标记。缩进代码的 sourcepos 还可能包含块后的分隔空行。
    const end = block.fenced ? sourcepos.end.line : start + block.literal.split('\n').length - 1;
    protectedLines.fill(1, start, end);
  }

  // 公式中的空行会被 Markdown 解析为段落边界，按成对的 $$ 保留整个公式。
  let mathStart = -1;
  for (const [index, line] of lines.entries()) {
    if (protectedLines[index] || !line.includes('$$')) continue;
    const text = line.trim();
    if (mathStart >= 0 && text.endsWith('$$')) {
      protectedLines.fill(1, mathStart, index + 1);
      mathStart = -1;
      continue;
    }
    if (text.startsWith('$$') && !text.includes('$$', 2)) mathStart = index;
  }
  return protectedLines;
}

function compactBlankLines(source, nodes) {
  const lines = source.split(/(?<=\n)/);
  const protectedLines = getProtectedLines(lines, nodes);
  const output = [];
  let separator = '';
  for (const [index, line] of lines.entries()) {
    if (!protectedLines[index] && /^[ \t]*\r?\n?$/.test(line)) {
      if (output.length) separator = line.endsWith('\r\n') ? '\r\n' : '\n';
      continue;
    }
    if (separator) output.push(separator);
    separator = '';
    output.push(line);
  }
  return output.join('');
}

function optimizeMarkdown(source, { brackets = true, spacing = true, blankLines = true, replacements = [] } = {}) {
  validateReplacements(replacements);
  if (!brackets && !spacing && !blankLines && !replacements.length) return source;
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const crlf = source.includes('\r\n') && !/(?<!\r)\n/.test(source);
  const body = source.slice(bom.length);
  const text = crlf ? body.replaceAll('\r\n', '\n') : body;
  const { nodes } = parseLocal(text);
  const { bytes, changes, updateContents } = collectChanges(text, nodes, { brackets, spacing, replacements });
  // 文本替换限于单行，清理空行时可直接复用原始语法树的行号。
  const formatted = changes.length ? applyChanges(bytes, changes) : text;
  let result = blankLines ? compactBlankLines(formatted, nodes) : formatted;
  if (updateContents) {
    const change = getContentsEdit(result, collectHeadings(renderLocal(result)));
    if (change) result = replaceRange(result, change);
  }
  return bom + (crlf ? result.replaceAll('\n', '\r\n') : result);
}

module.exports = { optimizeMarkdown };
