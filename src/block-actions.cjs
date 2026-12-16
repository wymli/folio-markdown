/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 计算 Markdown 内容块与章节的删除、上下移动与复制副本源码变更。
 */

function getBomOffset(text) {
  return text.startsWith('\uFEFF') ? 1 : 0;
}

function getBlockRemovalEdit(text, range) {
  if (!range || range.start < 0 || range.end <= range.start || range.end > text.length) return null;
  const bom = getBomOffset(text);
  const before = text.slice(bom, range.start);
  const after = text.slice(range.end);
  const hasBefore = /\S/.test(before);
  const hasAfter = /\S/.test(after);

  if (!hasBefore && !hasAfter) {
    return { start: bom, end: text.length, text: '' };
  }

  if (!hasBefore) {
    const trailing = after.match(/^[ \t]*(?:\n[ \t]*)+/)?.[0].length || 0;
    return { start: bom, end: range.end + trailing, text: '' };
  }

  if (!hasAfter) {
    const leading = before.match(/(?:[ \t]*\n)+[ \t]*$/)?.[0].length || 0;
    const preserveNewline = after.endsWith('\n') ? '\n' : '';
    return { start: range.start - leading, end: text.length, text: preserveNewline };
  }

  const trailing = after.match(/^[ \t]*(?:\n[ \t]*)+/)?.[0].length || 0;
  return { start: range.start, end: range.end + trailing, text: '' };
}

function getBlockSwapEdit(text, firstRange, secondRange) {
  if (!firstRange || !secondRange) return null;
  if (firstRange.start < 0 || firstRange.end <= firstRange.start) return null;
  if (secondRange.start < firstRange.end || secondRange.end <= secondRange.start || secondRange.end > text.length) return null;
  const first = text.slice(firstRange.start, firstRange.end);
  const second = text.slice(secondRange.start, secondRange.end);
  const rawGap = text.slice(firstRange.end, secondRange.start);
  const gap = rawGap.includes('\n') ? rawGap : '\n\n';
  return {
    start: firstRange.start,
    end: secondRange.end,
    text: second + gap + first,
  };
}

function getBlockDuplicateEdit(text, range) {
  if (!range || range.start < 0 || range.end <= range.start || range.end > text.length) return null;
  const block = text.slice(range.start, range.end);
  return {
    start: range.end,
    end: range.end,
    text: '\n\n' + block,
  };
}

module.exports = {
  getBlockRemovalEdit,
  getBlockSwapEdit,
  getBlockDuplicateEdit,
};
