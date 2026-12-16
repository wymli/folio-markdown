/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 本地解析 GitLab 仓库支持的 Markdown 语法。
 */
const { markdownToHTML, parseMarkdown, renderHTML } = require('comrak');
const { SAXParser } = require('parse5-sax-parser');
const { getTaskRange } = require('./text.cjs');

const options = {
  extension: {
    alerts: true, autolink: true, cjkFriendlyEmphasis: true, descriptionLists: true,
    footnotes: true, headerIDs: 'user-content-', mathCode: true, mathDollars: true,
    multilineBlockQuotes: true, strikethrough: true, table: true,
    tasklist: true,
  },
  parse: { relaxedAutolinks: true },
  render: { escapedCharSpans: true, fullInfoString: true, sourcepos: true, tasklistClasses: true, unsafe: true },
};

function getFrontMatter(lines) {
  const first = lines.findIndex(line => line.trim());
  const open = /^(---|\+\+\+|;;;)[ \t]*([\w-]*)[ \t]*$/.exec(lines[first] || '');
  if (!open) return;
  const last = lines.findIndex((line, index) => index > first && [open[1], '...'].includes(line.trimEnd()));
  if (last < 0) return;
  const language = open[2] || { '---': 'yaml', '+++': 'toml', ';;;': 'json' }[open[1]];
  return { first, last, language };
}

function formatFrontMatter(lines) {
  const front = getFrontMatter(lines);
  if (!front) return;
  const { first, last, language } = front;
  const runs = lines.slice(first + 1, last).join('\n').match(/`+/g) || [];
  const fence = '`'.repeat(runs.reduce((size, run) => Math.max(size, run.length + 1), 3));
  lines[first] = fence + language + ':frontmatter';
  lines[last] = fence;
}

function escapeAttribute(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// 源码中的 HTML 只保留文档属性。编辑坐标和语法标记由 Markdown 解析器生成。
const rawAttributes = {
  abbr: ['title'], a: ['href', 'title'], img: ['src', 'alt', 'title', 'width', 'height'],
  td: ['style', 'rowspan', 'colspan'], th: ['style', 'rowspan', 'colspan'],
  ol: ['start'], details: ['open'], video: ['src', 'poster', 'controls', 'width', 'height'],
  audio: ['src', 'controls'], source: ['src', 'type'],
};

function cleanRawTags(html) {
  if (!/<[a-z][^>]*\s/i.test(html)) return html;
  const parser = new SAXParser({ sourceCodeLocationInfo: true });
  const parts = [];
  let offset = 0;
  parser.on('startTag', ({ tagName, attrs, sourceCodeLocation, selfClosing }) => {
    const allowed = Object.hasOwn(rawAttributes, tagName) ? rawAttributes[tagName] : [];
    const attributes = attrs.filter(attr => allowed.includes(attr.name))
      .map(attr => ' ' + attr.name + '="' + escapeAttribute(attr.value) + '"').join('');
    parts.push(html.slice(offset, sourceCodeLocation.startOffset), '<' + tagName + attributes + (selfClosing ? '/>' : '>'));
    offset = sourceCodeLocation.endOffset;
  });
  parser.end(html);
  return parts.join('') + html.slice(offset);
}

function renderJsonTable(code, position) {
  let data;
  try { data = JSON.parse(code.literal); } catch { return; }
  if (data?.markdown !== true || !Array.isArray(data.items) || !data.items.length) return;
  const fields = data.fields || Object.keys(data.items[0] || {}).map(key => ({ key, label: key }));
  if (!Array.isArray(fields) || !fields.every(field => typeof field?.key === 'string')) return;
  if (!data.items.every(item => item && typeof item === 'object')) return;
  const rows = [
    fields.map(field => field.label ?? field.key),
    fields.map(() => '---'),
    ...data.items.map(item => fields.map(field => item[field.key] ?? '')),
  ];
  const markdown = rows.map(row => '| ' + row.join(' | ') + ' |').join('\n');
  const table = renderDocument(markdown, false);
  if (!table.startsWith('<table>')) return;
  const caption = data.caption ? renderDocument(String(data.caption), false) : 'Generated with JSON data';
  const source = position.start.line + ':' + position.start.column + '-' + position.end.line + ':' + position.end.column;
  return table.replace('<table>', () => '<table data-sourcepos="' + source + '" data-table-fields="' +
    escapeAttribute(JSON.stringify(fields)) + '" data-table-filter="' + (data.filter === true) + '"><caption>' + caption + '</caption>');
}

// 记录每行正文前的标记和缩进长度，供列表与提示块原地编辑使用。
function markParagraph(ast, paragraph, index, kind) {
  const { first_child: first, last_child: last, data } = paragraph;
  if (first == null) return;
  const { start, end } = data.sourcepos;
  const pos = start.line + ':' + start.column + '-' + end.line + ':' + end.column;
  const opening = '<span data-sourcepos="' + pos + '" data-' + kind + '-offsets="' + data.line_offsets.join(',') + '">';
  const open = ast.nodes.length;
  ast.nodes.push(
    { parent: index, next_sibling: first, data: { ...data, value: { HtmlInline: opening } } },
    { parent: index, previous_sibling: last, data: { ...data, value: { HtmlInline: '</span>' } } },
  );
  paragraph.first_child = ast.nodes[first].previous_sibling = open;
  paragraph.last_child = ast.nodes[last].next_sibling = open + 1;
}

// Comrak 把包含 Markdown 的折叠区拆成多个 HTML 块。只配对实际标签，跳过代码中的示例。
function getDetailsEnds(nodes) {
  const ends = new Map();
  const stack = [];
  for (const { data } of nodes) {
    const html = data.value.HtmlBlock?.literal;
    if (!html || !/<\/?details\b/i.test(html)) continue;
    const parser = new SAXParser({ sourceCodeLocationInfo: true });
    parser.on('startTag', ({ tagName, sourceCodeLocation }) => {
      if (tagName !== 'details') return;
      stack.push(html.slice(0, sourceCodeLocation.startOffset).trim() ? undefined : data);
    });
    parser.on('endTag', ({ tagName, sourceCodeLocation }) => {
      if (tagName !== 'details') return;
      const opening = stack.pop();
      if (!opening) return;
      const { endOffset, endLine } = sourceCodeLocation;
      const lineEnd = html.indexOf('\n', endOffset);
      const limit = lineEnd < 0 ? html.length : lineEnd;
      if (html.slice(endOffset, limit).trim()) return;
      const lineStart = html.lastIndexOf('\n', endOffset - 1) + 1;
      const line = data.sourcepos.start.line + endLine - 1;
      const column = Buffer.byteLength(html.slice(lineStart, limit));
      ends.set(opening, { line, column });
    });
    parser.end(html);
  }
  return ends;
}

function renderDocument(text, documentBlocks) {
  const settings = documentBlocks ? options : { ...options, render: { ...options.render, sourcepos: false } };
  const hasLists = documentBlocks && /(?:^|[\t >])(?:[-+*]|\d{1,9}[.)])(?=[\t ]|$)/m.test(text);
  const hasAlerts = documentBlocks && text.includes('[!');
  if (!hasLists && !hasAlerts && !text.includes('<') && !text.includes('json:table')) return markdownToHTML(text, settings);
  const ast = parseMarkdown(text, settings);
  const detailsEnds = documentBlocks && /<details\b/i.test(text) ? getDetailsEnds(ast.nodes) : undefined;
  const count = ast.nodes.length;
  for (let index = 0; index < count; index++) {
    const node = ast.nodes[index];
    const { data } = node;
    const value = data.value;
    if (documentBlocks && value === 'Paragraph') {
      const parent = ast.nodes[node.parent]?.data.value;
      if (typeof parent !== 'object') continue;
      if ('Item' in parent || 'TaskItem' in parent) markParagraph(ast, node, index, 'list');
      if ('Alert' in parent) markParagraph(ast, node, index, 'alert');
    }
    if (typeof value !== 'object') continue;
    if (value.HtmlInline) {
      const { start, end } = data.sourcepos;
      value.HtmlInline = documentBlocks && /^<br[ \t]*\/?>$/i.test(value.HtmlInline)
        ? `<br data-sourcepos="${start.line}:${start.column}-${end.line}:${end.column}">`
        : cleanRawTags(value.HtmlInline);
    }
    if (value.HtmlBlock) {
      const html = cleanRawTags(value.HtmlBlock.literal);
      const { start } = data.sourcepos;
      const end = detailsEnds?.get(data) || data.sourcepos.end;
      const position = start.line + ':' + start.column + '-' + end.line + ':' + end.column;
      value.HtmlBlock.literal = documentBlocks ? html.replace(/^\s*<([a-z][\w-]*)\b/i, (match, tag) => {
        if (tag.toLowerCase() === 'details' && !detailsEnds?.has(data)) return match;
        const attr = tag.toLowerCase() === 'table' ? 'data-table-source="html" data-sourcepos' : 'data-block-sourcepos';
        return match + ' ' + attr + '="' + position + '"';
      }) : html;
    }
    if (documentBlocks && value.CodeBlock?.info === 'json:table') {
      const html = renderJsonTable(value.CodeBlock, data.sourcepos);
      if (html) data.value = { HtmlBlock: { block_type: 6, literal: html } };
    }
  }
  return renderHTML(ast, settings);
}

function normalizeInapplicableTasks(lines) {
  const text = lines.join('\n');
  if (!text.includes('[~]')) return text;
  const ast = parseMarkdown(text, { ...options, parse: { ...options.parse, relaxedTasklistMatching: true } });
  for (const { data } of ast.nodes) {
    if (data.value.TaskItem !== '~') continue;
    const { line, column } = data.sourcepos.start;
    const source = lines[line - 1];
    const range = getTaskRange(source, '1:' + column + '-1:' + column, false);
    if (range) lines[line - 1] = source.slice(0, range.start) + ' ' + source.slice(range.end);
  }
  return lines.join('\n');
}

function prepareMarkdown(text) {
  const lines = text.split('\n');
  formatFrontMatter(lines);
  return normalizeInapplicableTasks(lines);
}

function parseLocal(text) {
  return parseMarkdown(prepareMarkdown(text), options);
}

function renderLocal(text) {
  return renderDocument(prepareMarkdown(text), true);
}

module.exports = { parseLocal, renderLocal, getFrontMatter };
