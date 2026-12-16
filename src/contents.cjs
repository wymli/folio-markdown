/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 从渲染结果提取标题，生成文首 Markdown 目录的最小编辑。
 */
const { SAXParser } = require('parse5-sax-parser');
const { getFrontMatter } = require('./render.cjs');

const startMarker = '<!-- folio:toc -->';
const endMarker = '<!-- /folio:toc -->';

function collectHeadings(html) {
  const headings = [];
  if (!html.includes('class="anchor"')) return headings;
  const levels = [];
  const parser = new SAXParser();
  let heading;
  let footnote = false;

  parser.on('startTag', ({ tagName, attrs }) => {
    const attribute = name => attrs.find(attr => attr.name === name)?.value;
    if (/^h[1-6]$/.test(tagName)) {
      heading = { level: Number(tagName[1]), title: '' };
      footnote = false;
      return;
    }
    if (!heading) return;
    if (tagName === 'sup' && attribute('class') === 'footnote-ref') footnote = true;
    if (tagName === 'img') heading.title += attribute('alt') || '';
    if (tagName === 'br') heading.title += ' ';
    if (tagName !== 'a' || attribute('class') !== 'anchor') return;
    heading.id = attribute('id');
    heading.href = attribute('href');
  });
  parser.on('text', token => { if (heading && !footnote) heading.title += token.text; });
  parser.on('endTag', ({ tagName }) => {
    if (tagName === 'sup') footnote = false;
    if (!heading || tagName !== 'h' + heading.level) return;
    const { id, href, level, title } = heading;
    heading = undefined;
    if (!id || !href?.startsWith('#') || !title.trim()) return;
    while (levels.length && levels.at(-1) >= level) levels.pop();
    headings.push({ id, href: href === '#' ? '#' + id : href, title: title.trim().replace(/\s+/g, ' '), depth: levels.length });
    levels.push(level);
  });
  parser.end(html);
  return headings;
}

function getContentsOpening(source) {
  const bom = source.startsWith('\uFEFF') ? 1 : 0;
  const lines = source.slice(bom).split('\n');
  const front = getFrontMatter(lines);
  const contentStart = bom + (front ? lines.slice(0, front.last + 1).join('\n').length : 0);
  const rest = source.slice(contentStart);
  const leading = rest.match(/^(?:[ \t]*\n)*/)[0];
  const body = rest.slice(leading.length);
  return { contentStart, front, leading, body, managed: body.split('\n', 1)[0] === startMarker };
}

function hasManagedContents(source) {
  return source.includes(startMarker) && getContentsOpening(source).managed;
}

function getContentsEdit(source, headings, locale = 'zh-CN') {
  const { contentStart, front, leading, body, managed } = getContentsOpening(source);
  let start = contentStart;
  let end = start;
  if (managed) {
    start += leading.length;
    const closing = body.indexOf('\n' + endMarker);
    const after = closing + 1 + endMarker.length;
    if (closing < 0 || (after < body.length && body[after] !== '\n')) {
      throw new Error(locale === 'en'
        ? 'Incomplete closing TOC marker; please check ' + endMarker
        : '文首目录的结束标记不完整，请检查 ' + endMarker);
    }
    // 完整目录只包含标签、空行和链接列表，避免跨过正文误替换。
    const rows = body.slice(startMarker.length, closing).split('\n');
    const isTocTitle = line => line === '**目录**' || line === '**Table of Contents**';
    if (!rows.every(line => !line.trim() || isTocTitle(line) || /^ *- \[.*\]\(#.*\)$/.test(line))) {
      throw new Error(locale === 'en'
        ? 'Body content found inside TOC markers. Move it outside before exporting.'
        : '目录标记内含有正文，请将正文移到目录标记之外。');
    }
    end = start + after;
    if (!headings.length) {
      const spacing = source.slice(end).match(/^\n{0,2}/)[0];
      return { start, end: end + spacing.length, text: '' };
    }
  } else {
    const marker = /^(?:\[toc\]|\[\[_toc_\]\])[ \t]*(?=\n|$)/i.exec(body);
    if (marker) {
      start += leading.length;
      end = start + marker[0].length;
    }
  }

  if (!headings.length) return;
  const links = headings.map(({ title, href, depth }) => {
    const label = title.replace(/[\\[\]`*_<>~$&|]/g, '\\$&');
    return '  '.repeat(depth) + '- [' + label + '](' + href + ')';
  });
  const tocHeading = locale === 'en' ? '**Table of Contents**' : '**目录**';
  const block = [startMarker, '', tocHeading, '', ...links, '', endMarker].join('\n');
  const prefix = front && start === contentStart ? '\n\n' : '';
  const following = source.slice(end);
  const suffix = !following || following.startsWith('\n\n') ? '' : following.startsWith('\n') ? '\n' : '\n\n';
  const text = prefix + block + suffix;
  if (source.slice(start, end) !== text) return { start, end, text };
}

module.exports = { collectHeadings, getContentsEdit, hasManagedContents };
