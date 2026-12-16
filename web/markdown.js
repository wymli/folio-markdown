/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 展示经过清理的 Markdown HTML、公式、图表与表格。
 */
import { createContentsList } from './contents.js';
import { t } from './i18n.js';
import DOMPurify from 'dompurify';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import hljs from 'highlight.js/lib/common';
import emoji from './emoji.json';

const purifier = DOMPurify(window);
let serial = 0;
const make = (tag, text) => {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  return element;
};

purifier.addHook('uponSanitizeAttribute', (node, attribute) => {
  if (attribute.attrName !== 'style') return;
  const alignment = node.style?.textAlign;
  attribute.keepAttr = ['TD', 'TH'].includes(node.tagName) && ['left', 'right', 'center'].includes(alignment);
  attribute.attrValue = 'text-align: ' + alignment;
});

function sanitizeMarkup(html) {
  return purifier.sanitize(html, {
    RETURN_DOM_FRAGMENT: true, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
    ALLOWED_TAGS: ('a abbr b blockquote br caption code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img ' +
      'input ins kbd li ol p pre q s section small span strong sub summary sup table tbody td th thead tr u ul ' +
      'audio video source tt strike').split(' '),
    ALLOWED_ATTR: ('href src alt title width height id class style checked disabled open type controls poster start ' +
      'align colspan rowspan aria-hidden aria-label data-sourcepos data-block-sourcepos data-list-offsets data-alert-offsets data-math-style data-footnotes data-footnote-ref ' +
      'data-footnote-backref data-table-fields data-table-filter data-table-source data-escaped-char').split(' '),
  });
}

function resolveResource(value, settings) {
  if (!value) return;
  if (value.startsWith('//')) return settings.trusted ? 'https:' + value : undefined;
  if (/^[a-z][\w+.-]*:/i.test(value)) {
    return settings.trusted && /^https?:\/\//i.test(value) ? value : undefined;
  }
  if (value.startsWith('/')) {
    return new URL(value.slice(1), settings.localRoot).href;
  }
  return new URL(value, settings.localDir).href;
}

function normalizeMedia(root, settings, interactive = true) {
  for (const el of root.querySelectorAll('img,video,audio,source')) {
    if (interactive && el.matches('img[data-sourcepos]')) {
      el.dataset.originalSrc = el.getAttribute('src') || '';
      if (!el.closest('a')) {
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', [el.alt, t('image.actionsAria')].filter(Boolean).join(t('host.listSeparator')));
      }
    }
    const src = resolveResource(el.getAttribute('src'), settings);
    if (src) el.setAttribute('src', src);
    else el.removeAttribute('src');
    if (el.matches('video,audio')) el.controls = true;
    if (el.hasAttribute('poster')) {
      const poster = resolveResource(el.getAttribute('poster'), settings);
      if (poster) el.setAttribute('poster', poster);
      else el.removeAttribute('poster');
    }
  }
  for (const input of root.querySelectorAll('input')) {
    if (input.type !== 'checkbox') input.remove();
    else input.disabled = true;
  }
}

function renderTable(data, fields) {
  const table = make('table');
  table.append(make('caption', data.caption || 'Generated with JSON data'));
  const row = table.createTHead().insertRow();
  for (const field of fields) row.append(make('th', field.label ?? field.key));
  const body = table.createTBody();
  for (const item of data.items) {
    const cells = body.insertRow();
    for (const field of fields) {
      const value = item[field.key];
      const cell = cells.insertCell();
      cell.textContent = value == null ? '' : String(value);
    }
  }
  table.dataset.tableFields = JSON.stringify(fields);
  if (data.filter === true) table.dataset.tableFilter = 'true';
  return table;
}

const taskLabels = {
  '[x]': ['complete', 'task.complete'],
  '[ ]': ['open', 'task.open'],
  '[~]': ['skipped', 'task.skipped'],
};

function formatTableTasks(table) {
  for (const cell of table.querySelectorAll('td')) {
    const first = cell.firstChild;
    if (first?.nodeType !== Node.TEXT_NODE) continue;
    const match = /^\[([xX ~])\](?=\s|$)/.exec(first.data);
    if (!match) continue;
    const [state, labelKey] = taskLabels[match[0].toLowerCase()];
    const label = t(labelKey);
    const marker = make('span', match[0]);
    marker.className = 'task-marker';
    marker.dataset.state = state;
    marker.dataset.taskKey = labelKey;
    marker.title = label;
    marker.setAttribute('role', 'img');
    marker.setAttribute('aria-label', label);
    first.replaceWith(marker, first.data.slice(match[0].length));
  }
}

function enhanceTable(table, interactive = true) {
  formatTableTasks(table);
  const wrapper = make('div');
  wrapper.className = 'table-scroll';
  table.replaceWith(wrapper);
  wrapper.append(table);
  if (interactive) {
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', t('table.aria'));
    for (const link of table.querySelectorAll('td a[href],th a[href]')) {
      link.title = [link.title, t('table.linkHint')].filter(Boolean).join('\n');
    }
  }
  if (interactive && table.dataset.sourcepos) {
    const group = make('div');
    group.className = 'table-actions';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('table.actionsAria'));
    const format = table.dataset.tableFields ? 'JSON' : table.dataset.tableSource?.toUpperCase();
    const actions = format ? [['source', t('table.editFormat', { format })]] :
      [['row', t('table.addRow')], ['column', t('table.addColumn')], ['source', t('table.editWhole')]];
    group.append(make('span', format ? t('table.hintCopyOnly') : t('table.hintFull')));
    if (!format) wrapper.setAttribute('aria-description', t('table.keyboardDesc'));
    for (const [action, label] of actions) {
      const button = make('button', label);
      button.dataset.tableAction = action;
      group.append(button);
    }
    wrapper.prepend(group);
  }
  const columns = table.rows[0]?.cells.length || 0;
  if (columns) table.style.minWidth = columns * 80 + 'px';
  if (interactive && table.dataset.tableFilter === 'true') {
    const filter = make('input');
    filter.type = 'search';
    filter.placeholder = t('table.filterPlaceholder');
    filter.setAttribute('aria-label', t('table.filterPlaceholder'));
    filter.addEventListener('input', () => {
      for (const row of table.tBodies[0].rows) row.hidden = !row.textContent.toLowerCase().includes(filter.value.toLowerCase());
    });
    wrapper.prepend(filter);
  }
  if (!interactive || !table.dataset.tableFields) return;
  let fields;
  try { fields = JSON.parse(table.dataset.tableFields); } catch { return; }
  if (!Array.isArray(fields)) return;
  fields.forEach((field, index) => {
    const head = table.tHead?.rows[0]?.cells[index];
    if (!field.sortable || !head) return;
    const button = make('button', head.textContent);
    head.replaceChildren(button);
    button.onclick = () => {
      const ascending = head.getAttribute('aria-sort') !== 'ascending';
      for (const cell of table.tHead.rows[0].cells) cell.removeAttribute('aria-sort');
      head.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      const rows = Array.from(table.tBodies[0].rows);
      rows.sort((a,b) => a.cells[index].textContent.localeCompare(b.cells[index].textContent, undefined, { numeric: true }) * (ascending ? 1 : -1));
      table.tBodies[0].append(...rows);
    };
  });
}

let diagramFrame;

function getDiagramFrame() {
  if (diagramFrame) return diagramFrame;
  const frame = make('iframe');
  frame.className = 'diagram-worker';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  const assets = new URL('.', import.meta.url);
  const nonce = document.querySelector('script[nonce]').nonce;
  const policy = "default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'unsafe-inline'; img-src data:";
  diagramFrame = Promise.all(['mermaid.min.js', 'diagram.js'].map(async file => {
    const response = await fetch(new URL(file, assets));
    if (!response.ok) throw new Error(t('mermaid.loadFailed', { status: response.status }));
    return (await response.text()).replace(/<\/script/gi, '<\\/script');
  })).then(scripts => new Promise(resolve => {
    frame.addEventListener('load', () => resolve(frame), { once: true });
    frame.srcdoc = '<meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
      scripts.map(script => '<script nonce="' + nonce + '">' + script + '</script>').join('');
    document.body.append(frame);
  })).catch(error => {
    diagramFrame = undefined;
    throw error;
  });
  return diagramFrame;
}

const diagramStates = new WeakMap();
const diagramColorKeys = ['bg', 'fg', 'muted', 'line', 'soft', 'selected', 'link', 'accent', 'heading', 'highlight', 'error'];
let colorProbeCtx;

function resolveHexColor(value, fallback) {
  if (!value) return fallback;
  const rgb = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/.exec(value);
  if (rgb) {
    return '#' + rgb.slice(1, 4).map(channel => Math.round(Number(channel)).toString(16).padStart(2, '0')).join('');
  }
  if (!colorProbeCtx) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    colorProbeCtx = canvas.getContext('2d', { willReadFrequently: true });
  }
  colorProbeCtx.clearRect(0, 0, 1, 1);
  colorProbeCtx.fillStyle = value;
  colorProbeCtx.fillRect(0, 0, 1, 1);
  const [r, g, b] = colorProbeCtx.getImageData(0, 0, 1, 1).data;
  return '#' + [r, g, b].map(channel => channel.toString(16).padStart(2, '0')).join('');
}

function getDiagramTheme(root) {
  const docStyle = getComputedStyle(document.documentElement);
  const dark = docStyle.colorScheme === 'dark';
  const name = document.documentElement.dataset.theme || 'auto';
  const contentEl = root?.isConnected ? root : document.documentElement;
  const fontFamily = getComputedStyle(contentEl).fontFamily || docStyle.fontFamily;
  const probe = make('span');
  probe.hidden = true;
  document.body.append(probe);
  const colors = {};
  for (const key of diagramColorKeys) {
    probe.style.color = 'var(--' + key + ')';
    colors[key] = resolveHexColor(getComputedStyle(probe).color, dark ? '#1c1e22' : '#ffffff');
  }
  probe.remove();
  const payload = { dark, name, fontFamily, colors };
  return { payload, key: JSON.stringify(payload) };
}

async function createDiagramImage(text, theme, isCurrent) {
  const frame = await getDiagramFrame();
  if (!isCurrent()) return;
  const channel = new MessageChannel();
  const data = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      channel.port1.close();
      reject(new Error(t('mermaid.timeout')));
    }, 15000);
    channel.port1.onmessage = event => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(event.data);
    };
    frame.contentWindow.postMessage({ text, dark: theme.payload.dark, theme: theme.payload, id: ++serial }, '*', [channel.port2]);
  });
  if (!isCurrent()) return;
  if (typeof data.svg !== 'string') throw new Error('Mermaid · ' + data.error);
  const image = make('img');
  image.alt = t('mermaid.alt');
  if (data.width > 0) image.width = Math.ceil(data.width);
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg);
  await image.decode();
  return image;
}

async function renderDiagram(figure, pre, theme) {
  const state = { pre, themeKey: theme.key };
  diagramStates.set(figure, state);
  // 快速切换主题时，只显示最后一次请求解码完成的图表。
  const isCurrent = () => figure.isConnected && diagramStates.get(figure) === state;
  try {
    const text = (pre.querySelector('code') || pre).textContent;
    const image = await createDiagramImage(text, theme, isCurrent);
    if (image && isCurrent()) figure.replaceChildren(image);
  } catch (error) {
    if (!isCurrent()) return;
    if (figure.dataset.sourcepos) pre.dataset.sourcepos = figure.dataset.sourcepos;
    figure.replaceChildren(make('p', error.message), pre);
  }
}

export function refreshDiagramTheme(root) {
  const theme = getDiagramTheme(root);
  for (const figure of root.querySelectorAll('figure.diagram')) {
    const state = diagramStates.get(figure);
    if (state && state.themeKey !== theme.key) renderDiagram(figure, state.pre, theme);
  }
}

function replaceBlock(block, element) {
  const position = block.dataset.sourcepos || block.querySelector('[data-sourcepos]')?.dataset.sourcepos || block.closest('[data-sourcepos]')?.dataset.sourcepos;
  if (position) element.dataset.sourcepos = position;
  block.replaceWith(element);
}

function renderRichContent(root, theme, previousFigure, interactive = true) {
  for (const math of root.querySelectorAll('[data-math-style], pre > code.language-math')) {
    if (!root.contains(math)) continue;
    const target = math.closest('pre') || math;
    const displayMode = target.matches('pre') || math.dataset.mathStyle === 'display';
    const element = make(displayMode ? 'div' : 'span');
    katex.render(math.textContent, element, { displayMode, throwOnError: false, trust: false, maxExpand: 1000, maxSize: 20 });
    replaceBlock(target, element);
  }
  for (const pre of root.querySelectorAll('pre')) {
    const code = pre.querySelector('code') || pre;
    const language = [...code.classList].find(c => c.startsWith('language-'))?.slice(9) || '';
    const source = code.textContent;
    switch (language) {
      case 'mermaid': {
        const figure = make('figure');
        figure.className = 'diagram';
        const previousImage = previousFigure?.firstElementChild;
        const sameStart = previousFigure?.dataset.sourcepos?.split('-')[0] === pre.dataset.sourcepos?.split('-')[0];
        replaceBlock(pre, figure);
        figure.append(sameStart && previousImage?.matches('img') ? previousImage : pre);
        renderDiagram(figure, pre, theme);
        break;
      }
      case 'json:table': {
        try {
          const data = JSON.parse(source);
          const fields = (data.fields || Object.keys(data.items[0] || {})).map(f => typeof f === 'string' ? { key: f } : f);
          replaceBlock(pre, renderTable(data, fields));
        } catch { pre.before(make('p', t('table.invalidJson'))); }
        break;
      }
      default:
        const highlightLanguage = language.replace(/:frontmatter$/, '');
        if (code !== pre && !code.children.length && hljs.getLanguage(highlightLanguage)) {
          code.innerHTML = hljs.highlight(source, { language: highlightLanguage }).value;
        }
    }
  }
  for (const list of root.querySelectorAll('ol[data-sourcepos]')) {
    const digits = String(list.start + list.childElementCount - 1).length;
    if (digits > 2) list.style.setProperty('--marker-space', 'calc(' + digits + 'ch + 1em)');
  }
  for (const table of root.querySelectorAll('table')) enhanceTable(table, interactive);
}

export function renderStaticMarkdown(container, html, settings, headings) {
  const fragment = sanitizeMarkup(html);
  normalizeMedia(fragment, settings, false);
  renderInlineMarkup(fragment);
  renderContents(fragment, headings);
  const theme = getDiagramTheme(container);
  renderRichContent(fragment, theme, undefined, false);
  return Array.from(fragment.childNodes).filter(node => node.nodeType === Node.ELEMENT_NODE);
}

function renderContents(root, headings) {
  for (const p of root.querySelectorAll('p')) {
    const label = p.querySelector(':scope > :is([data-list-offsets], [data-alert-offsets]):only-child') || p;
    const marker = label.childNodes.length === 1 && label.firstChild.nodeType === Node.TEXT_NODE && /^\[toc\]$/i.test(label.textContent);
    const wikiMarker = label.childNodes.length === 3 && label.firstChild.nodeValue === '[[' &&
      label.children.length === 1 && label.firstElementChild.matches('em') && label.firstElementChild.textContent === 'TOC' &&
      label.lastChild.nodeValue === ']]';
    if (!marker && !wikiMarker) continue;
    replaceBlock(p, createContentsList(headings));
  }
}

function renderInlineMarkup(fragment) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const syntax = /\[\+(.*?)\+\]|\{\+(.*?)\+\}|\[-(.*?)-\]|\{-(.*?)-\}|:([\w+-]+):/g;
  for (const node of nodes) {
    if (node.parentElement?.closest('code,pre,tt,[data-escaped-char],[data-math-style]')) continue;
    const parts = [];
    let offset = 0;
    for (const match of node.data.matchAll(syntax)) {
      let replacement;
      if (match[5]) {
        if (!Object.hasOwn(emoji.names, match[5])) continue;
        replacement = emoji.names[match[5]];
      } else {
        const addition = match[1] ?? match[2];
        replacement = make('span', addition ?? match[3] ?? match[4]);
        replacement.className = 'idiff ' + (addition === undefined ? 'deletion' : 'addition');
      }
      parts.push(node.data.slice(offset, match.index), replacement);
      offset = match.index + match[0].length;
    }
    if (parts.length) node.replaceWith(...parts, node.data.slice(offset));
  }
}

const positionSelector = '[data-sourcepos],[data-block-sourcepos]';

function shiftSourceLines(root, delta) {
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  for (const element of [root, ...root.querySelectorAll(positionSelector)]) {
    for (const key of ['sourcepos', 'blockSourcepos']) {
      const position = element.dataset[key];
      if (position) element.dataset[key] = position.replace(/\d+(?=:)/g, line => Number(line) + delta);
    }
  }
}

function getStartLine(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const first = node.matches(positionSelector) ? node : node.querySelector(positionSelector);
  return first && parseInt(first.dataset.sourcepos || first.dataset.blockSourcepos, 10);
}

function retainBlock(block, template) {
  if (block.template.isEqualNode(template)) return true;
  if (block.template.nodeName !== template.nodeName) return false;
  const previousLine = getStartLine(block.template);
  const nextLine = getStartLine(template);
  if (!previousLine || !nextLine || previousLine === nextLine) return false;
  const delta = nextLine - previousLine;
  const shifted = block.template.cloneNode(true);
  shiftSourceLines(shifted, delta);
  if (!shifted.isEqualNode(template)) return false;
  for (const node of block.nodes) shiftSourceLines(node, delta);
  template.remove();
  block.template = template;
  return true;
}

function buildBlock(template, theme, previous) {
  // 模板记录解析结果，显示节点保存表格筛选、折叠区和图表的交互状态。
  template.remove();
  const fragment = document.createDocumentFragment();
  fragment.append(template.cloneNode(true));
  if (template.nodeType === Node.ELEMENT_NODE) {
    const figure = previous?.nodes.find(node => node.matches?.('figure.diagram'));
    renderRichContent(fragment, theme, figure);
  }
  return { template, nodes: Array.from(fragment.childNodes) };
}

function indexBlockText(blocks, start, end) {
  const matches = new Map();
  for (let index = end - 1; index >= start; index--) {
    const { template } = blocks[index];
    if (template.nodeType !== Node.ELEMENT_NODE) continue;
    const text = template.textContent;
    if (!matches.has(text)) matches.set(text, []);
    matches.get(text).push(index);
  }
  return matches;
}

export function renderMarkdown(root, html, settings, headings, previous) {
  const fragment = sanitizeMarkup(html);
  normalizeMedia(fragment, settings);
  renderInlineMarkup(fragment);
  renderContents(fragment, headings);
  const theme = getDiagramTheme(root);
  const templates = Array.from(fragment.childNodes);
  const old = previous || [];
  const blocks = new Array(templates.length);
  let start = 0;
  let oldEnd = old.length;
  let end = templates.length;
  while (start < oldEnd && start < end && retainBlock(old[start], templates[start])) {
    blocks[start] = old[start];
    start++;
  }
  while (oldEnd > start && end > start && retainBlock(old[oldEnd - 1], templates[end - 1])) {
    blocks[--end] = old[--oldEnd];
  }
  const aligned = oldEnd === end;
  // 增删标题可能同时更新文首目录和文末标题，二者之间的正文仍可复用。
  const candidates = aligned ? undefined : indexBlockText(old, start, oldEnd);
  const replacement = document.createDocumentFragment();
  let cursor = start;
  for (let index = start; index < end; index++) {
    const before = aligned ? old[index] : undefined;
    const template = templates[index];
    let retained;
    if (before && retainBlock(before, template)) retained = before;
    const matches = candidates?.get(template.textContent);
    while (matches?.length) {
      const candidate = matches.pop();
      if (candidate < cursor || !retainBlock(old[candidate], template)) continue;
      retained = old[candidate];
      cursor = candidate + 1;
      break;
    }
    if (retained) {
      root.insertBefore(replacement, retained.nodes[0]);
      blocks[index] = retained;
      continue;
    }
    blocks[index] = buildBlock(template, theme, before);
    replacement.append(...blocks[index].nodes);
  }
  if (!previous) {
    root.replaceChildren(replacement);
  } else {
    root.insertBefore(replacement, old[oldEnd]?.nodes[0] || null);
    const kept = new Set(blocks.slice(start, end));
    for (let index = start; index < oldEnd; index++) {
      if (kept.has(old[index])) continue;
      for (const node of old[index].nodes) node.remove();
    }
  }
  return blocks;
}
