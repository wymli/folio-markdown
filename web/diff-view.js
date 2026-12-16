/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 在 Folio 视图内提供渲染级 Diff 与源码级 Diff 对比，支持变更跳转与基线切换。
 */
import diffTools from '../src/diff.cjs';
import { refreshDiagramTheme, renderStaticMarkdown } from './markdown.js';
import { t } from './i18n.js';

const { diffLines, diffInlineTokens, buildSourceHunks, diffBlocks } = diffTools;

const make = (tag, text, className) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
};

function stripPositionNoise(element) {
  const clone = element.cloneNode(true);
  for (const node of [clone, ...clone.querySelectorAll('*')]) {
    node.removeAttribute('data-sourcepos');
    node.removeAttribute('data-block-sourcepos');
    node.removeAttribute('data-list-offsets');
    node.removeAttribute('data-alert-offsets');
  }
  return clone.outerHTML;
}

function getBlockKind(element) {
  if (element.matches('figure.diagram')) return 'diagram';
  if (element.matches('.table-scroll')) return 'table';
  if (element.matches('.markdown-alert')) return 'alert';
  return element.tagName.toLowerCase();
}

function describeBlock(element) {
  const kind = getBlockKind(element);
  const text = element.textContent.trim();
  const key = kind === 'diagram'
    ? 'diagram:' + element.textContent
    : kind + ':' + stripPositionNoise(element);
  return { element, kind, text, key };
}

function appendInlineDiff(container, oldText, newText) {
  const tokens = diffInlineTokens(oldText, newText);
  for (const token of tokens) {
    if (token.type === 'equal') {
      container.append(token.text);
      continue;
    }
    const tag = token.type === 'insert' ? 'ins' : 'del';
    const cls = token.type === 'insert' ? 'diff-inline-add' : 'diff-inline-del';
    container.append(make(tag, token.text, cls));
  }
}

function buildCodeDiffBlock(oldText, newText) {
  const wrapper = make('div', null, 'diff-code-block');
  const hunks = buildSourceHunks(diffLines(oldText, newText), 999);
  const rows = hunks.allRows || [];
  for (const row of rows) {
    const line = make('div', null, 'diff-code-line diff-line-' + row.type);
    const sign = row.type === 'insert' ? '+' : row.type === 'delete' ? '−' : ' ';
    line.append(make('span', sign, 'diff-code-sign'));
    const code = make('span', null, 'diff-code-text');
    appendRowSegments(code, row);
    line.append(code);
    wrapper.append(line);
  }
  return wrapper;
}

function buildTableDiff(oldScroll, newScroll) {
  const oldTable = oldScroll.querySelector('table');
  const newTable = newScroll.querySelector('table');
  if (!oldTable || !newTable) return null;

  const oldRows = Array.from(oldTable.rows).map(row => ({
    element: row,
    kind: row.parentElement.tagName === 'THEAD' ? 'thead-row' : 'tbody-row',
    text: row.textContent.trim(),
    key: (row.parentElement.tagName === 'THEAD' ? 'H:' : 'B:') + stripPositionNoise(row),
  }));
  const newRows = Array.from(newTable.rows).map(row => ({
    element: row,
    kind: row.parentElement.tagName === 'THEAD' ? 'thead-row' : 'tbody-row',
    text: row.textContent.trim(),
    key: (row.parentElement.tagName === 'THEAD' ? 'H:' : 'B:') + stripPositionNoise(row),
  }));

  const rowDiffs = diffBlocks(oldRows, newRows);
  const table = make('table');
  const thead = make('thead');
  const tbody = make('tbody');

  for (const entry of rowDiffs) {
    const isHeader = (entry.newBlock || entry.oldBlock).kind === 'thead-row';
    const targetSection = isHeader ? thead : tbody;

    if (entry.type === 'equal') {
      targetSection.append(entry.newBlock.element.cloneNode(true));
      continue;
    }
    if (entry.type === 'insert') {
      const tr = entry.newBlock.element.cloneNode(true);
      tr.classList.add('diff-row-add');
      targetSection.append(tr);
      continue;
    }
    if (entry.type === 'delete') {
      const tr = entry.oldBlock.element.cloneNode(true);
      tr.classList.add('diff-row-del');
      targetSection.append(tr);
      continue;
    }

    const oldCells = Array.from(entry.oldBlock.element.cells);
    const newCells = Array.from(entry.newBlock.element.cells);
    if (oldCells.length !== newCells.length) {
      const delRow = entry.oldBlock.element.cloneNode(true);
      delRow.classList.add('diff-row-del');
      const addRow = entry.newBlock.element.cloneNode(true);
      addRow.classList.add('diff-row-add');
      targetSection.append(delRow, addRow);
      continue;
    }

    const tr = make('tr', null, 'diff-row-mod');
    for (let c = 0; c < newCells.length; c++) {
      const oldCell = oldCells[c];
      const newCell = newCells[c];
      const cell = newCell.cloneNode(true);
      if (stripPositionNoise(oldCell) !== stripPositionNoise(newCell)) {
        cell.classList.add('diff-cell-mod');
        cell.replaceChildren();
        appendInlineDiff(cell, oldCell.textContent, newCell.textContent);
      }
      tr.append(cell);
    }
    targetSection.append(tr);
  }

  if (thead.childElementCount) table.append(thead);
  if (tbody.childElementCount) table.append(tbody);
  const scroll = make('div', null, 'table-scroll diff-block-mod');
  scroll.append(table);
  return scroll;
}

function buildListDiff(oldList, newList) {
  const toItemDesc = li => ({
    element: li,
    kind: 'li',
    text: li.textContent.trim(),
    key: 'li:' + stripPositionNoise(li),
  });
  const oldItems = Array.from(oldList.children).filter(el => el.matches('li')).map(toItemDesc);
  const newItems = Array.from(newList.children).filter(el => el.matches('li')).map(toItemDesc);
  const itemDiffs = diffBlocks(oldItems, newItems);

  const list = make(newList.tagName.toLowerCase(), null, 'diff-list-mod');
  if (newList.start && newList.start !== 1) list.start = newList.start;

  for (const entry of itemDiffs) {
    if (entry.type === 'equal') {
      list.append(entry.newBlock.element.cloneNode(true));
      continue;
    }
    if (entry.type === 'insert') {
      const li = entry.newBlock.element.cloneNode(true);
      li.classList.add('diff-item-add');
      list.append(li);
      continue;
    }
    if (entry.type === 'delete') {
      const li = entry.oldBlock.element.cloneNode(true);
      li.classList.add('diff-item-del');
      list.append(li);
      continue;
    }
    const oldLi = entry.oldBlock.element;
    const newLi = entry.newBlock.element;
    const hasNestedList = oldLi.querySelector('ul,ol') || newLi.querySelector('ul,ol');
    if (hasNestedList) {
      const delLi = oldLi.cloneNode(true);
      delLi.classList.add('diff-item-del');
      const addLi = newLi.cloneNode(true);
      addLi.classList.add('diff-item-add');
      list.append(delLi, addLi);
      continue;
    }
    const li = make('li', null, newLi.className);
    li.classList.add('diff-item-mod');
    const checkbox = newLi.querySelector(':scope > input[type="checkbox"]');
    if (checkbox) li.append(checkbox.cloneNode(true));
    appendInlineDiff(li, oldLi.textContent, newLi.textContent);
    list.append(li);
  }
  return list;
}

function buildDiagramDiff(oldFigure, newFigure) {
  const pair = make('div', null, 'diff-diagram-pair');
  for (const [label, cls, figure] of [
    [t('diff.before'), 'diff-diagram-before', oldFigure],
    [t('diff.after'), 'diff-diagram-after', newFigure],
  ]) {
    const card = make('div', null, 'diff-diagram-card ' + cls);
    card.append(make('div', label, 'diff-diagram-tag'), figure);
    pair.append(card);
  }
  return pair;
}

function buildModifiedBlock(oldBlock, newBlock) {
  const { kind } = newBlock;
  if (kind === 'table') {
    const tableDiff = buildTableDiff(oldBlock.element, newBlock.element);
    if (tableDiff) return wrapChangeBlock(tableDiff, 'mod');
  }
  if (kind === 'ul' || kind === 'ol') {
    return wrapChangeBlock(buildListDiff(oldBlock.element, newBlock.element), 'mod');
  }
  if (kind === 'pre') {
    return wrapChangeBlock(buildCodeDiffBlock(oldBlock.element.textContent, newBlock.element.textContent), 'mod');
  }
  if (kind === 'diagram') {
    return wrapChangeBlock(buildDiagramDiff(oldBlock.element, newBlock.element), 'mod');
  }

  const isSimpleTextBlock = /^h[1-6]$|^p$/.test(kind);
  const hasRichChildren = oldBlock.element.querySelector('.katex,img,svg,table,ul,ol,pre')
    || newBlock.element.querySelector('.katex,img,svg,table,ul,ol,pre');

  if (isSimpleTextBlock && !hasRichChildren) {
    const merged = make(kind);
    appendInlineDiff(merged, oldBlock.element.textContent, newBlock.element.textContent);
    return wrapChangeBlock(merged, 'mod');
  }

  // 引用块/提示块内包含段落或列表时，对其内部子块做递归对比。
  if ((kind === 'blockquote' || kind === 'alert') && oldBlock.element.className === newBlock.element.className) {
    const container = make(newBlock.element.tagName.toLowerCase(), null, newBlock.element.className);
    const oldChildren = Array.from(oldBlock.element.children).map(describeBlock);
    const newChildren = Array.from(newBlock.element.children).map(describeBlock);
    const childDiffs = diffBlocks(oldChildren, newChildren);
    for (const entry of childDiffs) {
      switch (entry.type) {
        case 'equal': container.append(entry.newBlock.element); break;
        case 'insert': container.append(wrapChangeBlock(entry.newBlock.element, 'add')); break;
        case 'delete': container.append(wrapChangeBlock(entry.oldBlock.element, 'del')); break;
        default: container.append(buildModifiedBlock(entry.oldBlock, entry.newBlock));
      }
    }
    return wrapChangeBlock(container, 'mod');
  }

  const pair = make('div', null, 'diff-block-pair');
  pair.append(wrapChangeBlock(oldBlock.element, 'del'), wrapChangeBlock(newBlock.element, 'add'));
  return pair;
}

function wrapChangeBlock(node, kind) {
  const box = make('div', null, 'diff-block diff-block-' + kind);
  box.dataset.diffHunk = 'true';
  box.append(node);
  return box;
}

function buildCollapsedPlaceholder(label, nodes) {
  const bar = make('button', label, 'diff-expand');
  bar.type = 'button';
  bar.onclick = () => {
    bar.replaceWith(...nodes);
  };
  return bar;
}

function appendRowSegments(target, row) {
  if (!row.segments) {
    target.textContent = row.text;
    return;
  }
  for (const seg of row.segments) {
    if (seg.type === 'equal') {
      target.append(seg.text);
      continue;
    }
    const cls = seg.type === 'insert' ? 'diff-char-add' : 'diff-char-del';
    target.append(make('span', seg.text, cls));
  }
}

function buildSourceRow(row) {
  const tr = make('tr', null, 'diff-src-row diff-line-' + row.type);
  tr.append(
    make('td', row.oldLine == null ? '' : String(row.oldLine), 'diff-src-num'),
    make('td', row.newLine == null ? '' : String(row.newLine), 'diff-src-num'),
    make('td', row.type === 'insert' ? '+' : row.type === 'delete' ? '−' : '', 'diff-src-sign'),
  );
  const code = make('td', null, 'diff-src-code');
  appendRowSegments(code, row);
  tr.append(code);
  return tr;
}

export function bindDiffView(reader, get, callbacks) {
  const toggleButton = get('diff-toggle');
  const view = get('diff-view');
  const modeButtons = Array.from(view.querySelectorAll('[data-diff-mode]'));
  const baselineGroup = get('diff-baseline-group');
  const baselineButtons = Array.from(baselineGroup.querySelectorAll('[data-diff-base]'));
  const baselineLabel = get('diff-baseline-label');
  const stats = get('diff-stats');
  const scopeButton = get('diff-scope');
  const prevButton = get('diff-prev');
  const nextButton = get('diff-next');
  const hunkCounter = get('diff-hunk-counter');
  const closeButton = get('diff-close');
  const body = get('diff-body');

  let active = false;
  let mode = 'rendered';
  let baseline = 'head';
  let onlyChanges = true;
  let requestId = 0;
  let latestData;
  let hunks = [];
  let activeHunk = -1;

  function resolveBaseline(data) {
    const canHead = data.inGit && data.headText != null;
    const canDisk = data.diskText != null && data.hasUnsaved;
    if (baseline === 'head' && canHead) return 'head';
    if (baseline === 'disk' && canDisk) return 'disk';
    if (canHead) return 'head';
    if (data.diskText != null) return 'disk';
    return null;
  }

  function getSelectedTexts(data, baseKey) {
    if (baseKey === 'head') {
      return {
        baseText: data.headText ?? '',
        baseHtml: data.headHtml ?? '',
        baseHeadings: data.headHeadings || [],
        label: data.untracked ? t('diff.compareUntracked') : t('diff.compareHead'),
      };
    }
    if (baseKey === 'disk') {
      return {
        baseText: data.diskText ?? '',
        baseHtml: data.diskHtml ?? '',
        baseHeadings: data.diskHeadings || [],
        label: t('diff.compareSaved'),
      };
    }
    return null;
  }

  function updateHunkNav() {
    const count = hunks.length;
    prevButton.disabled = count === 0;
    nextButton.disabled = count === 0;
    hunkCounter.hidden = count === 0;
    if (count > 0) {
      const current = activeHunk >= 0 ? activeHunk + 1 : 0;
      hunkCounter.textContent = current ? `${current} / ${count}` : t('diff.changeCount', { count });
    }
  }

  function jumpHunk(step) {
    if (!hunks.length) return;
    if (activeHunk >= 0 && hunks[activeHunk]) hunks[activeHunk].classList.remove('diff-hunk-active');
    if (activeHunk < 0) activeHunk = step > 0 ? 0 : hunks.length - 1;
    else activeHunk = (activeHunk + step + hunks.length) % hunks.length;
    const target = hunks[activeHunk];
    target.classList.add('diff-hunk-active');
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    updateHunkNav();
  }

  function renderRenderedDiff(baseHtml, baseHeadings, currentHtml, currentHeadings, settings) {
    const article = make('article', null, 'markdown diff-rendered');
    const oldNodes = baseHtml ? renderStaticMarkdown(body, baseHtml, settings, baseHeadings) : [];
    const newNodes = currentHtml ? renderStaticMarkdown(body, currentHtml, settings, currentHeadings) : [];
    const oldBlocks = oldNodes.map(describeBlock);
    const newBlocks = newNodes.map(describeBlock);
    const diffs = diffBlocks(oldBlocks, newBlocks);

    const rendered = [];
    for (const entry of diffs) {
      switch (entry.type) {
        case 'equal': rendered.push({ changed: false, node: entry.newBlock.element }); break;
        case 'insert': rendered.push({ changed: true, node: wrapChangeBlock(entry.newBlock.element, 'add') }); break;
        case 'delete': rendered.push({ changed: true, node: wrapChangeBlock(entry.oldBlock.element, 'del') }); break;
        default: rendered.push({ changed: true, node: buildModifiedBlock(entry.oldBlock, entry.newBlock) });
      }
    }

    if (!onlyChanges) {
      article.append(...rendered.map(item => item.node));
    } else {
      // 保留每个变更块前后各 1 个上下文块，折叠中间较长的未变更区间。
      const keep = new Array(rendered.length).fill(false);
      for (let i = 0; i < rendered.length; i++) {
        if (!rendered[i].changed) continue;
        keep[i] = true;
        if (i > 0) keep[i - 1] = true;
        if (i + 1 < rendered.length) keep[i + 1] = true;
      }
      let i = 0;
      while (i < rendered.length) {
        if (keep[i]) {
          article.append(rendered[i].node);
          i++;
          continue;
        }
        const hiddenNodes = [];
        while (i < rendered.length && !keep[i]) {
          hiddenNodes.push(rendered[i].node);
          i++;
        }
        if (hiddenNodes.length === 1) {
          article.append(hiddenNodes[0]);
        } else {
          article.append(buildCollapsedPlaceholder(t('diff.expandBlocks', { count: hiddenNodes.length }), hiddenNodes));
        }
      }
    }

    body.replaceChildren(article);
    hunks = Array.from(article.querySelectorAll('[data-diff-hunk]'));
  }

  function renderSourceDiff(baseText, currentText) {
    const result = buildSourceHunks(diffLines(baseText, currentText), 3);
    const table = make('table', null, 'diff-source-table');
    const colgroup = make('colgroup');
    colgroup.append(
      make('col', null, 'diff-col-num'),
      make('col', null, 'diff-col-num'),
      make('col', null, 'diff-col-sign'),
      make('col', null, 'diff-col-code'),
    );
    table.append(colgroup);
    const tbody = make('tbody');

    if (!onlyChanges) {
      for (const row of result.allRows || []) {
        const tr = buildSourceRow(row);
        if (row.type !== 'equal') tr.dataset.diffHunk = 'true';
        tbody.append(tr);
      }
      // 按连续变更段聚合跳转锚点
      const allChangeRows = Array.from(tbody.querySelectorAll('[data-diff-hunk]'));
      hunks = allChangeRows.filter((row, idx) => idx === 0 || row.previousElementSibling !== allChangeRows[idx - 1]);
    } else {
      hunks = [];
      for (const item of result.items) {
        if (item.kind === 'hunk') {
          let inChange = false;
          for (const row of item.rows) {
            const tr = buildSourceRow(row);
            const changed = row.type !== 'equal';
            if (changed && !inChange) {
              tr.dataset.diffHunk = 'true';
              hunks.push(tr);
            }
            inChange = changed;
            tbody.append(tr);
          }
          continue;
        }
        const tr = make('tr', null, 'diff-src-collapsed');
        const td = make('td');
        td.colSpan = 4;
        const btn = make('button', t('diff.expandLines', { count: item.rows.length }), 'diff-expand');
        btn.type = 'button';
        btn.onclick = () => {
          tr.replaceWith(...item.rows.map(buildSourceRow));
        };
        td.append(btn);
        tr.append(td);
        tbody.append(tr);
      }
    }

    table.append(tbody);
    body.replaceChildren(table);
  }

  function renderView() {
    if (!active || !latestData) return;
    const data = latestData;
    const baseKey = resolveBaseline(data);
    const bothBaselines = data.inGit && data.headText != null && data.diskText != null && data.hasUnsaved;

    baselineGroup.hidden = !bothBaselines;
    baselineLabel.hidden = bothBaselines;
    for (const btn of baselineButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.diffBase === baseKey));
    }
    for (const btn of modeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.diffMode === mode));
    }
    scopeButton.textContent = onlyChanges ? t('diff.onlyChanges') : t('diff.fullView');
    scopeButton.setAttribute('aria-pressed', String(onlyChanges));

    const selected = getSelectedTexts(data, baseKey);
    activeHunk = -1;
    hunks = [];

    if (!selected) {
      baselineLabel.textContent = t('diff.noBaseline');
      stats.replaceChildren();
      body.replaceChildren(make('div', t('diff.noBaselineDesc'), 'diff-empty'));
      updateHunkNav();
      return;
    }

    if (!bothBaselines) baselineLabel.textContent = selected.label;
    const lineResult = buildSourceHunks(diffLines(selected.baseText, data.currentText), 3);
    stats.replaceChildren();
    if (lineResult.additions || lineResult.deletions) {
      stats.append(
        make('span', '+' + lineResult.additions, 'diff-stat-add'),
        make('span', '−' + lineResult.deletions, 'diff-stat-del'),
      );
    }

    if (selected.baseText === data.currentText) {
      const msg = baseKey === 'head'
        ? (data.untracked ? t('diff.emptyUntracked') : t('diff.sameHead'))
        : t('diff.sameSaved');
      body.replaceChildren(make('div', msg, 'diff-empty'));
      updateHunkNav();
      return;
    }

    if (mode === 'rendered') {
      renderRenderedDiff(selected.baseHtml, selected.baseHeadings, data.currentHtml, data.currentHeadings, callbacks.getSettings());
    } else {
      renderSourceDiff(selected.baseText, data.currentText);
    }
    updateHunkNav();
  }

  function requestRefresh() {
    if (!active) return;
    callbacks.request(++requestId);
  }

  function open() {
    if (active) return;
    active = true;
    toggleButton.setAttribute('aria-pressed', 'true');
    callbacks.onToggle(true);
    view.hidden = false;
    body.replaceChildren(make('div', t('diff.loading'), 'diff-empty'));
    requestRefresh();
  }

  function close() {
    if (!active) return;
    active = false;
    toggleButton.setAttribute('aria-pressed', 'false');
    view.hidden = true;
    body.replaceChildren();
    callbacks.onToggle(false);
  }

  toggleButton.onclick = () => (active ? close() : open());
  closeButton.onclick = close;
  for (const btn of modeButtons) {
    btn.onclick = () => {
      if (mode === btn.dataset.diffMode) return;
      mode = btn.dataset.diffMode;
      renderView();
    };
  }
  for (const btn of baselineButtons) {
    btn.onclick = () => {
      if (baseline === btn.dataset.diffBase) return;
      baseline = btn.dataset.diffBase;
      renderView();
    };
  }
  scopeButton.onclick = () => {
    onlyChanges = !onlyChanges;
    renderView();
  };
  prevButton.onclick = () => jumpHunk(-1);
  nextButton.onclick = () => jumpHunk(1);

  return {
    get active() { return active; },
    close,
    refresh() {
      if (active) requestRefresh();
    },
    refreshTheme() {
      if (active) refreshDiagramTheme(body);
    },
    refreshLocale() {
      if (active) renderView();
    },
    receive(data) {
      if (!active || data.id !== requestId) return;
      latestData = data;
      renderView();
    },
  };
}
