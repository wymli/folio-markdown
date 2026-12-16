/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 将预览划词选区映射回 Markdown 行内源码，并支持切换加粗、斜体、下划线、删除线与行内代码。
 */
const { getDifference } = require('./text.cjs');

const INLINE_FORMATS = [
  { id: 'bold', label: '加粗', open: '**', close: '**', layer: 2, hint: '加粗 (**文字**)' },
  { id: 'italic', label: '斜体', open: '*', close: '*', layer: 2, hint: '斜体 (*文字*)' },
  { id: 'underline', label: '下划线', open: '<u>', close: '</u>', layer: 1, hint: '下划线 (<u>文字</u>)' },
  { id: 'strike', label: '删除线', open: '~~', close: '~~', layer: 3, hint: '删除线 (~~文字~~)' },
  { id: 'code', label: '代码', open: '`', close: '`', layer: 4, hint: '行内代码 (`文字`)' },
];

const FORMAT_MAP = Object.fromEntries(INLINE_FORMATS.map(item => [item.id, item]));

const HTML_TAG_FORMAT = {
  strong: 'bold',
  b: 'bold',
  em: 'italic',
  i: 'italic',
  u: 'underline',
  del: 'strike',
  s: 'strike',
  strike: 'strike',
  code: 'code',
};

const ALLOWED_INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'code', 'del', 'em', 'i', 'ins', 'kbd',
  'q', 's', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'tt', 'u',
]);

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0',
};

const ESCAPABLE = new Set('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~');

function isWordChar(ch) {
  return Boolean(ch) && /[A-Za-z0-9]/.test(ch);
}

function decodeEntity(source, start) {
  const match = /^&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/i.exec(source.slice(start, start + 16));
  if (!match) return null;
  let ch;
  if (match[1]) ch = String.fromCodePoint(Number(match[1]));
  if (match[2]) ch = String.fromCodePoint(parseInt(match[2], 16));
  if (match[3]) ch = NAMED_ENTITIES[match[3].toLowerCase()];
  if (!ch) return null;
  return { ch, end: start + match[0].length };
}

function findMatchingBracket(source, openIndex) {
  let depth = 0;
  let i = openIndex;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      i += 2;
      continue;
    }
    if (ch === '`') {
      const run = source.slice(i).match(/^`+/)[0];
      const close = findCodeClose(source, i + run.length, run.length);
      i = close >= 0 ? close + run.length : i + run.length;
      continue;
    }
    if (ch === '[') depth++;
    if (ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function findCodeClose(source, from, length) {
  let i = from;
  while (i < source.length) {
    if (source[i] !== '`') {
      i++;
      continue;
    }
    const run = source.slice(i).match(/^`+/)[0];
    if (run.length === length) return i;
    i += run.length;
  }
  return -1;
}

function findLinkDestinationEnd(source, openParen) {
  let depth = 0;
  let i = openParen;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      i += 2;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return -1;
}

function canOpenDelimiter(source, index, length, marker) {
  const after = source[index + length];
  if (!after || /\s/.test(after)) return false;
  if (marker === '_' && isWordChar(source[index - 1]) && isWordChar(after)) return false;
  return true;
}

function canCloseDelimiter(source, index, length, marker) {
  const before = source[index - 1];
  if (!before || /\s/.test(before)) return false;
  if (marker === '_' && isWordChar(before) && isWordChar(source[index + length])) return false;
  return true;
}

function buildDelimiterTokens(source, start, end) {
  const items = [];
  const delimiters = [];
  const htmlStack = [];
  const spans = [];

  function pushText(ch, from, to, extra) {
    items.push({ kind: 'char', ch, start: from, end: to, ...extra });
  }

  function scanRange(from, to) {
    let i = from;
    while (i < to) {
      const ch = source[i];

      // 反斜杠转义 ASCII 标点
      if (ch === '\\' && i + 1 < to && ESCAPABLE.has(source[i + 1])) {
        pushText(source[i + 1], i, i + 2);
        i += 2;
        continue;
      }

      // 行内代码
      if (ch === '`') {
        const run = source.slice(i, to).match(/^`+/)[0];
        const close = findCodeClose(source, i + run.length, run.length);
        if (close >= 0 && close + run.length <= to) {
          let innerStart = i + run.length;
          let innerEnd = close;
          const rawInner = source.slice(innerStart, innerEnd);
          if (rawInner.length >= 2 && rawInner.startsWith(' ') && rawInner.endsWith(' ') && /[^ ]/.test(rawInner)) {
            innerStart++;
            innerEnd--;
          }
          const span = {
            format: 'code',
            open: run,
            close: run,
            outerStart: i,
            innerStart,
            innerEnd,
            outerEnd: close + run.length,
          };
          spans.push(span);
          for (let j = innerStart; j < innerEnd; j++) {
            pushText(source[j], j, j + 1, { inCode: true });
          }
          i = close + run.length;
          continue;
        }
      }

      // 行内图片 ![alt](url) —— 预览无可见字符
      if (ch === '!' && source[i + 1] === '[') {
        const closeBracket = findMatchingBracket(source, i + 1);
        if (closeBracket >= 0 && closeBracket < to && source[closeBracket + 1] === '(') {
          const destEnd = findLinkDestinationEnd(source, closeBracket + 1);
          if (destEnd > 0 && destEnd <= to) {
            i = destEnd;
            continue;
          }
        }
      }

      // 行内链接 [label](url)
      if (ch === '[') {
        const diffOpen = /^\[([+-])/.exec(source.slice(i, to));
        if (diffOpen) {
          const closeToken = diffOpen[1] + ']';
          const closeIdx = source.indexOf(closeToken, i + 2);
          if (closeIdx >= 0 && closeIdx + 2 <= to) {
            scanRange(i + 2, closeIdx);
            i = closeIdx + 2;
            continue;
          }
        }
        const closeBracket = findMatchingBracket(source, i);
        if (closeBracket >= 0 && closeBracket < to && source[closeBracket + 1] === '(') {
          const destEnd = findLinkDestinationEnd(source, closeBracket + 1);
          if (destEnd > 0 && destEnd <= to) {
            scanRange(i + 1, closeBracket);
            i = destEnd;
            continue;
          }
        }
      }

      // 行内 Diff {+...+} / {-...-}
      if (ch === '{' && (source[i + 1] === '+' || source[i + 1] === '-')) {
        const closeToken = source[i + 1] + '}';
        const closeIdx = source.indexOf(closeToken, i + 2);
        if (closeIdx >= 0 && closeIdx + 2 <= to) {
          scanRange(i + 2, closeIdx);
          i = closeIdx + 2;
          continue;
        }
      }

      // HTML 标签
      if (ch === '<') {
        const brMatch = /^<br[ \t]*\/?>/i.exec(source.slice(i, to));
        if (brMatch) {
          pushText('\n', i, i + brMatch[0].length);
          i += brMatch[0].length;
          continue;
        }
        const tagMatch = /^<(\/?)([a-z][a-z0-9]*)(?:\s[^>]*)?(\/?)>/i.exec(source.slice(i, to));
        if (tagMatch) {
          const closing = tagMatch[1] === '/';
          const tagName = tagMatch[2].toLowerCase();
          const selfClosing = tagMatch[3] === '/';
          const tagEnd = i + tagMatch[0].length;
          if (ALLOWED_INLINE_TAGS.has(tagName)) {
            const fmt = HTML_TAG_FORMAT[tagName];
            if (fmt && !selfClosing && !closing) {
              htmlStack.push({ tagName, format: fmt, open: tagMatch[0], outerStart: i, innerStart: tagEnd });
            }
            if (fmt && closing) {
              for (let k = htmlStack.length - 1; k >= 0; k--) {
                if (htmlStack[k].tagName !== tagName) continue;
                const opened = htmlStack.splice(k, 1)[0];
                spans.push({
                  format: opened.format,
                  open: opened.open,
                  close: tagMatch[0],
                  outerStart: opened.outerStart,
                  innerStart: opened.innerStart,
                  innerEnd: i,
                  outerEnd: tagEnd,
                });
                break;
              }
            }
            i = tagEnd;
            continue;
          }
        }
      }

      // HTML 字符实体
      if (ch === '&') {
        const entity = decodeEntity(source, i);
        if (entity && entity.end <= to) {
          pushText(entity.ch, i, entity.end);
          i = entity.end;
          continue;
        }
      }

      // Markdown 行内分隔符 * / _ / ~
      if (ch === '*' || ch === '_' || ch === '~') {
        let runEnd = i;
        while (runEnd < to && source[runEnd] === ch) runEnd++;
        const len = runEnd - i;
        const canOpen = canOpenDelimiter(source, i, len, ch);
        const canClose = canCloseDelimiter(source, i, len, ch);
        if ((ch === '~' && len === 2) || ch === '*' || ch === '_') {
          const token = {
            kind: 'delim',
            marker: ch,
            start: i,
            length: len,
            remaining: len,
            canOpen,
            canClose,
            consumedLeft: 0,
            consumedRight: 0,
          };
          items.push(token);
          delimiters.push(token);
          i = runEnd;
          continue;
        }
      }

      pushText(ch, i, i + 1);
      i++;
    }
  }

  scanRange(start, end);

  // 配对 Markdown 定界符（支持 * / ** / *** / _ / __ / ~~）
  for (let closeIdx = 0; closeIdx < delimiters.length; closeIdx++) {
    const closer = delimiters[closeIdx];
    while (closer.canClose && closer.remaining > 0) {
      let opener = null;
      for (let openIdx = closeIdx - 1; openIdx >= 0; openIdx--) {
        const candidate = delimiters[openIdx];
        if (!candidate.canOpen || candidate.remaining <= 0) continue;
        if (candidate.marker !== closer.marker) continue;
        if (closer.marker === '~' && (candidate.remaining < 2 || closer.remaining < 2)) continue;
        opener = candidate;
        break;
      }
      if (!opener) break;

      const use = closer.marker === '~' ? 2 : (opener.remaining >= 2 && closer.remaining >= 2 ? 2 : 1);
      const format = closer.marker === '~' ? 'strike' : (use === 2 ? 'bold' : 'italic');
      const tokenText = closer.marker.repeat(use);

      // 外层包裹靠近两端，内层包裹靠近文字：从 opener 右侧和 closer 左侧消耗。
      const openerEnd = opener.start + opener.length - opener.consumedRight;
      const openerStart = openerEnd - use;
      const closerStart = closer.start + closer.consumedLeft;
      const closerEnd = closerStart + use;

      opener.consumedRight += use;
      opener.remaining -= use;
      closer.consumedLeft += use;
      closer.remaining -= use;

      spans.push({
        format,
        open: tokenText,
        close: tokenText,
        outerStart: openerStart,
        innerStart: openerEnd,
        innerEnd: closerStart,
        outerEnd: closerEnd,
      });
    }
  }

  const chars = [];
  for (const item of items) {
    if (item.kind === 'char') {
      chars.push(item);
      continue;
    }
    // 未配对的定界符退化为普通可见字符
    const leftStart = item.start;
    const leftEnd = item.start + item.length - item.consumedRight;
    const activeStart = leftStart + item.consumedLeft;
    for (let pos = activeStart; pos < leftEnd; pos++) {
      chars.push({ ch: item.marker, start: pos, end: pos + 1 });
    }
  }

  return { chars, spans };
}

function normalizeWhitespaceMap(chars) {
  const normalized = [];
  let inSpace = false;
  for (const item of chars) {
    const isSpace = item.ch === ' ' || item.ch === '\t' || item.ch === '\n';
    if (isSpace) {
      if (!inSpace) {
        normalized.push({ ...item, ch: ' ' });
        inSpace = true;
      }
      continue;
    }
    inSpace = false;
    normalized.push(item);
  }
  return normalized;
}

function mapVisibleOffsets(chars, visibleText, visibleStart, visibleEnd) {
  let trimmedStart = visibleStart;
  let trimmedEnd = visibleEnd;
  while (trimmedStart < trimmedEnd && /\s/.test(visibleText[trimmedStart])) trimmedStart++;
  while (trimmedEnd > trimmedStart && /\s/.test(visibleText[trimmedEnd - 1])) trimmedEnd--;
  if (trimmedStart >= trimmedEnd) return null;

  const scanned = chars.map(item => item.ch).join('');
  if (scanned === visibleText && trimmedEnd <= chars.length) {
    return {
      start: chars[trimmedStart].start,
      end: chars[trimmedEnd - 1].end,
      selectedChars: chars.slice(trimmedStart, trimmedEnd),
    };
  }

  // 兼容源码中的多空格或软换行被浏览器折叠为单空格的情况
  const normChars = normalizeWhitespaceMap(chars);
  const normScanned = normChars.map(item => item.ch).join('');
  const normVisible = visibleText.replace(/[ \t\n]+/g, ' ');
  if (normScanned !== normVisible) return null;

  function toNormIndex(rawIndex) {
    return visibleText.slice(0, rawIndex).replace(/[ \t\n]+/g, ' ').length;
  }

  const ns = toNormIndex(trimmedStart);
  const ne = toNormIndex(trimmedEnd);
  if (ns >= ne || ne > normChars.length) return null;
  return {
    start: normChars[ns].start,
    end: normChars[ne - 1].end,
    selectedChars: normChars.slice(ns, ne),
  };
}

function hasCrossingSpan(spans, start, end) {
  for (const span of spans) {
    const startsInside = start > span.innerStart && start < span.innerEnd;
    const endsInside = end > span.innerStart && end < span.innerEnd;
    if (startsInside && end > span.innerEnd) return true;
    if (endsInside && start < span.innerStart) return true;
  }
  return false;
}

function resolveInlineSelection(markdown, visibleText, visibleStart, visibleEnd) {
  if (!markdown || !visibleText || visibleStart < 0 || visibleEnd <= visibleStart) return null;
  const { chars, spans } = buildDelimiterTokens(markdown, 0, markdown.length);
  const mapped = mapVisibleOffsets(chars, visibleText, visibleStart, visibleEnd);
  if (!mapped) return null;

  const { start, end, selectedChars } = mapped;
  if (start >= end || hasCrossingSpan(spans, start, end)) return null;

  const codeSpan = spans.find(span => span.format === 'code' && start >= span.innerStart && end <= span.innerEnd);
  const anyCode = selectedChars.some(item => item.inCode);
  if (anyCode && !codeSpan) return null;

  const activeSpans = {};
  for (const span of spans) {
    if (start >= span.innerStart && end <= span.innerEnd) {
      const prev = activeSpans[span.format];
      if (!prev || (span.innerEnd - span.innerStart) < (prev.innerEnd - prev.innerStart)) {
        activeSpans[span.format] = span;
      }
    }
  }

  const partialInCode = Boolean(codeSpan && (start > codeSpan.innerStart || end < codeSpan.innerEnd));
  const enabledFormats = {};
  for (const { id } of INLINE_FORMATS) {
    enabledFormats[id] = !partialInCode || id === 'code';
  }

  return {
    start,
    end,
    chars,
    activeSpans,
    enabledFormats,
    codeSpan,
  };
}

function wrapCode(content) {
  const runs = content.match(/`+/g) || [];
  const maxRun = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(maxRun + 1);
  const needsSpace = content.startsWith('`') || content.endsWith('`') || (content.startsWith(' ') && content.endsWith(' '));
  return needsSpace ? `${fence} ${content} ${fence}` : `${fence}${content}${fence}`;
}

function hasVisibleCharInRange(chars, from, to) {
  return chars.some(item => item.start >= from && item.end <= to);
}

function unwrapSpan(markdown, chars, span, start, end) {
  const hasLeftText = hasVisibleCharInRange(chars, span.innerStart, start);
  const hasRightText = hasVisibleCharInRange(chars, end, span.innerEnd);

  if (!hasLeftText && !hasRightText) {
    return markdown.slice(0, span.outerStart) + markdown.slice(span.innerStart, span.innerEnd) + markdown.slice(span.outerEnd);
  }

  const left = markdown.slice(span.innerStart, start);
  const middle = markdown.slice(start, end);
  const right = markdown.slice(end, span.innerEnd);

  const formatPiece = (piece, hasVisible, trimEnd) => {
    if (!piece) return '';
    if (!hasVisible) return piece;
    if (span.format === 'code') return wrapCode(piece);
    const trimmed = trimEnd ? piece.trimEnd() : piece.trimStart();
    const space = trimEnd ? piece.slice(trimmed.length) : piece.slice(0, piece.length - trimmed.length);
    if (!trimmed) return space;
    const wrapped = span.open + trimmed + span.close;
    return trimEnd ? wrapped + space : space + wrapped;
  };

  const rebuilt = formatPiece(left, hasLeftText, true) + middle + formatPiece(right, hasRightText, false);
  return markdown.slice(0, span.outerStart) + rebuilt + markdown.slice(span.outerEnd);
}

function toggleInlineFormat(markdown, selection, formatId) {
  const format = FORMAT_MAP[formatId];
  if (!format || !selection || !selection.enabledFormats[formatId]) return null;

  const existing = selection.activeSpans[formatId];
  let next;
  if (existing) {
    next = unwrapSpan(markdown, selection.chars, existing, selection.start, selection.end);
  } else {
    // 按嵌套层级决定包裹位置：更外层的样式（如 <u>、**）自动套在完整覆盖选区的内层样式之外，遵循 CommonMark 词内定界规则。
    let targetStart = selection.start;
    let targetEnd = selection.end;
    for (const span of Object.values(selection.activeSpans)) {
      const spanFormat = FORMAT_MAP[span.format];
      if (!spanFormat || spanFormat.layer <= format.layer) continue;
      if (hasVisibleCharInRange(selection.chars, span.innerStart, selection.start)) continue;
      if (hasVisibleCharInRange(selection.chars, selection.end, span.innerEnd)) continue;
      targetStart = Math.min(targetStart, span.outerStart);
      targetEnd = Math.max(targetEnd, span.outerEnd);
    }
    const targetText = markdown.slice(targetStart, targetEnd);
    const wrapped = formatId === 'code' ? wrapCode(targetText) : format.open + targetText + format.close;
    next = markdown.slice(0, targetStart) + wrapped + markdown.slice(targetEnd);
  }

  if (next === markdown) return null;
  return { next, change: getDifference(markdown, next) };
}

module.exports = {
  INLINE_FORMATS,
  resolveInlineSelection,
  toggleInlineFormat,
};
