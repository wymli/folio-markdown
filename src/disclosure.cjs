/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 计算折叠块的源码范围，保留标题与正文之间的 Markdown 分隔。
 */
const { getLineRange } = require('./text.cjs');

function getSelectionRange(text, first, last) {
  const startBlock = getLineRange(text, first);
  const endBlock = getLineRange(text, last);
  if (!startBlock || !endBlock || startBlock.start > endBlock.start) return;
  const start = Math.max(startBlock.start, text.startsWith('\uFEFF') ? 1 : 0);
  const end = endBlock.end - text.slice(endBlock.start, endBlock.end).match(/(?:\n[ \t]*)*$/)[0].length;
  if (end > start) return { start, end };
}

function parseDetails(source) {
  const match = /^([ \t]*<details\b[^>]*>\s*<summary\b[^>]*>)([\s\S]*?)(<\/summary\s*>)([\s\S]*)(<\/details\s*>[ \t]*)$/i.exec(source);
  if (!match) return;
  const [, opening, title, summaryEnd, contents, closing] = match;
  const leading = contents.match(/^\n{0,2}/)[0];
  const rest = contents.slice(leading.length);
  const trailing = rest.match(/\n{0,2}$/)[0];
  return { opening, title, summaryEnd, leading, body: rest.slice(0, rest.length - trailing.length), trailing, closing };
}

function formatDetails(title, body, existing) {
  const label = title === null ? existing.title : title.trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  if (!existing) return '<details>\n<summary>' + label + '</summary>\n\n' + body + '\n\n</details>';
  const { opening, summaryEnd, leading, trailing, closing } = existing;
  const contents = existing.body === body ? leading + body + trailing : '\n\n' + body + '\n\n';
  return opening + label + summaryEnd + contents + closing;
}

module.exports = { getSelectionRange, parseDetails, formatDetails };
