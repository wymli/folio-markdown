/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 将预览中的双击位置映射到 Markdown 源码偏移。
 */
import textTools from '../src/text.cjs';

const { getLineRange, getSourceRange } = textTools;
const mapped = '[data-sourcepos],[data-block-sourcepos]';

function readPosition(element) {
  return element.dataset.sourcepos || element.dataset.blockSourcepos;
}

function locateMargin(root, text, y) {
  let anchor;
  let nearest = Infinity;
  for (const block of root.children) {
    const element = block.matches(mapped) ? block : block.querySelector(mapped);
    if (!element) continue;
    const { top, bottom } = block.getBoundingClientRect();
    const fromTop = Math.abs(top - y);
    const fromBottom = Math.abs(bottom - y);
    const distance = Math.min(fromTop, fromBottom);
    if (distance >= nearest) continue;
    nearest = distance;
    anchor = { position: readPosition(element), edge: fromTop <= fromBottom ? 'start' : 'end' };
  }
  return anchor && getLineRange(text, anchor.position)?.[anchor.edge];
}

export function locatePreviewCaret(event, root, text) {
  const element = event.target.closest(mapped);
  if (!element) return locateMargin(root, text, event.clientY) ?? 0;
  const position = readPosition(element);
  const range = getSourceRange(text, position) || getLineRange(text, position);
  if (!range) return locateMargin(root, text, event.clientY) ?? 0;

  const selection = window.getSelection();
  const selected = selection?.rangeCount && selection.getRangeAt(0);
  let node = selected?.startContainer;
  let offset = selected?.startOffset;
  if (node?.nodeType !== Node.TEXT_NODE || !event.target.contains(node)) {
    const caret = document.caretPositionFromPoint(event.clientX, event.clientY);
    node = caret?.offsetNode;
    offset = caret?.offset;
  }
  if (node?.nodeType !== Node.TEXT_NODE || !element.contains(node)) return range.start;

  const prefix = document.createRange();
  prefix.selectNodeContents(element);
  prefix.setEnd(node, offset);
  const before = prefix.toString();
  const lines = before.split('\n');
  const column = lines.at(-1).length;
  const visibleLine = lines.at(-1) + element.textContent.slice(before.length).split('\n', 1)[0];
  const raw = text.slice(range.start, range.end);
  const sourceLines = raw.split('\n');
  const fenced = /^[\s>]*(?:(?:[-+*]|\d+[.)])\s+)?(?:`{3,}|~{3,})/.test(sourceLines[0]);
  const hasDelimiter = element.matches('pre') && (fenced || element.querySelector('code[class*=":frontmatter"]'));
  const index = lines.length - 1 + Number(Boolean(hasDelimiter));
  if (index >= sourceLines.length) return range.start;
  const sourceLine = sourceLines[index];
  const lineStart = range.start + sourceLines.slice(0, index).reduce((sum, line) => sum + line.length + 1, 0);
  const match = visibleLine ? sourceLine.indexOf(visibleLine) : -1;
  if (match >= 0) return lineStart + match + column;

  // 同行的 Markdown 标记可能把可见文字隔开，继续定位到点击的文本节点。
  const left = node.data.slice(0, offset).split('\n').at(-1);
  const fragment = left + node.data.slice(offset).split('\n', 1)[0];
  if (!fragment) return lineStart;
  let part = sourceLine.indexOf(fragment);
  let visible = visibleLine.indexOf(fragment);
  while (part >= 0 && visible >= 0 && visible < column - left.length) {
    part = sourceLine.indexOf(fragment, part + fragment.length);
    visible = visibleLine.indexOf(fragment, visible + fragment.length);
  }
  return part >= 0 ? lineStart + part + left.length : lineStart;
}
