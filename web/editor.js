/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 同步编辑草稿、渲染结果与 VS Code 文档版本。
 */
import textTools from '../src/text.cjs';
import alertTools from '../src/alert.cjs';
import tableTools from '../src/table.cjs';
import blockActionTools from '../src/block-actions.cjs';
import { getSelectionRange } from '../src/disclosure.cjs';
import { refreshDiagramTheme, renderMarkdown } from './markdown.js';
import { bindActionHandle, showActionMenu } from './action-menu.js';
import { bindSplitView } from './split.js';
import { bindContentsView } from './contents.js';
import { bindSections } from './sections.js';
import { bindDisclosures } from './disclosure.js';
import { bindAlerts, createAlertDraft } from './alerts.js';
import { bindTableMenu } from './table-menu.js';
import { bindListMenu, getRemoveItemLabel } from './list-menu.js';
import { bindImageActions } from './image-actions.js';
import { bindDiffView } from './diff-view.js';
import { bindEmojiPicker } from './emoji-picker.js';
import { locatePreviewCaret } from './source-location.js';
import { applyStaticI18n, getLocale, getThemeGroupLabel, getThemeLabel, setLocale, t } from './i18n.js';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { contributes } from '../package.json';

const { getDifference, getLineRange, getSectionRange, getTaskRange, getProseRange, getCellDraft, encodeCellDraft, getPrefixedDraft, getEmptyListDraft, getListRemovalRange, encodePrefixedDraft, rebaseRange, replaceRange } = textTools;
const { getListInsertion, encodeListInsertion } = textTools;
const { formatAlert, getAlertTypeEdit } = alertTools;
const { getTableCellSlot, extendTable, removeTablePart, getBlockSpacing } = tableTools;
const { getBlockRemovalEdit, getBlockSwapEdit, getBlockDuplicateEdit } = blockActionTools;
const api = acquireVsCodeApi();
const send = message => api.postMessage(message);
const controls = new Map(Array.from(document.querySelectorAll('[id]'), element => [element.id, element]));
const get = id => controls.get(id);
const reader = get('reader');
const restoreSplit = bindSplitView(get('panes'), (key, value) => send({ type: 'splitPreference', key, value }));
const content = get('content');
const dismissTableMenu = bindTableMenu(content, withCurrentTable, editTable);
const dismissListMenu = bindListMenu(content, canInsertBlock, editList);
const gapActions = get('gap-actions');
const blockActions = get('block-actions');
const blockMenuHandle = get('block-menu-handle');
const blockButton = get('edit-block');
const wrapButton = get('wrap-block');
let blockMenu;
const listActions = get('list-actions');
const dockInput = get('input');
let input = dockInput;
let inline;
const dock = get('dock');
const optimizeButton = get('optimize');
const actionStatus = get('action-status');
let statusTimer;
let optimizeTimer;
const imagePastes = new Map();
const copyStatus = get('copy-status');
let copyTarget;
let copyTimer;
let lastCopyMessage = '';
let snapshot;
let settings;
let latestRender;
let previewState;
const skippedLabels = new WeakMap();
let displayedText;
let queuedRender;
let pending;
let queued;
let draft;
let serial = 0;
let afterEdit;
let composing = false;
let insertionOffsets = new Map();
let gapAfter;
let gapTimer;
let blockTarget;
let pendingClick;
let cellFocus;
let nextPreviewAction;
let savedScrollBeforeDiff = 0;

const diffView = bindDiffView(reader, get, {
  request: id => send({ type: 'requestDiff', id }),
  getSettings: () => settings,
  onToggle(opening) {
    if (opening) {
      finishEdit(() => {
        savedScrollBeforeDiff = reader.scrollTop;
        hidePreviewControls();
        content.hidden = true;
        get('empty').hidden = true;
        reader.scrollTop = 0;
      });
      return;
    }
    content.hidden = false;
    get('empty').hidden = !snapshot || !!snapshot.text.trim();
    reader.scrollTop = savedScrollBeforeDiff;
    reader.focus({ preventScroll: true });
  },
});

function dismissBlockMenu() {
  if (blockMenu?.matches(':popover-open')) blockMenu.hidePopover();
  blockMenu = undefined;
}

function hidePreviewControls() {
  hideGapActions();
  alerts.dismiss();
  dismissBlockMenu();
  setBlockTarget(null);
  dismissTableMenu();
  dismissListMenu();
  dismissImageActions();
}

const alerts = bindAlerts(content, get('insert-alert'), {
  canEdit: canInsertBlock,
  insert: type => insertBlock(gapAfter, 'alert', type),
  change(block, type) {
    if (!canInsertBlock() || !content.contains(block)) return;
    const change = getAlertTypeEdit(displayedText, block.dataset.sourcepos, type);
    if (!change) return showActionStatus(t('status.alertLocateFailed'), true);
    applyPreviewEdit(change, change.text);
  },
});

const sections = bindSections(content, get('fold-all'), ids => {
  hidePreviewControls();
  send({ type: 'foldedHeadings', ids });
}, canInsertBlock);
const updateContents = bindContentsView(get('workspace'), reader, get('toc-toggle'), sections.reveal);
const disclosures = bindDisclosures(content, get, {
  getText: () => snapshot.text,
  canEdit: canInsertBlock,
  canWrap: block => insertionOffsets.has(block.previousElementSibling) && !!getBlockPosition(block),
  getInlineTarget: getSelectionFormatTarget,
  position: getBlockPosition,
  start() { hidePreviewControls(); closeEditor(); },
  resume() { if (latestRender) showRender(latestRender); },
  hideControls: hidePreviewControls,
  apply: applyPreviewEdit,
  editSelection(blocks, range) {
    openSourceEditor(blocks[0], { wholeBlock: true, sourceRange: range, group: { blocks, label: t('block.selectionMarkdownLabel') } });
  },
  warn: text => showActionStatus(text, true),
  copy(text, bounds) {
    const id = ++serial;
    copyTarget = { id, x: bounds.left + bounds.width / 2, y: bounds.bottom };
    send({ type: 'copySelection', id, text });
  },
});

function getActiveEditableField() {
  const el = document.activeElement;
  if (!el || el.disabled || el.readOnly) return null;
  if (!el.matches('#content textarea, #content input, #dock textarea, #details-editor input, #details-editor textarea')) return null;
  return el;
}

function insertTextAtCaret(field, text) {
  field.focus({ preventScroll: true });
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  if (!document.execCommand('insertText', false, text)) {
    field.setRangeText(text, start, end, 'end');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

const emojiPicker = bindEmojiPicker(get, {
  canInsert: () => !!getActiveEditableField(),
  onSelect(glyph, rect) {
    const field = getActiveEditableField();
    if (field) {
      insertTextAtCaret(field, glyph);
      showCopyBanner(rect.left + rect.width / 2, rect.top, t('emoji.inserted', { emoji: glyph }));
      return;
    }
    const id = ++serial;
    copyTarget = { id, x: rect.left + rect.width / 2, y: rect.top, label: t('emoji.copied', { emoji: glyph }) };
    send({ type: 'copySelection', id, text: glyph });
  },
});

const dismissImageActions = bindImageActions(content, get, {
  canManage: () => settings?.manageImages,
  showStatus: showActionStatus,
  remove(position, file) {
    const version = latestRender?.version;
    finishEdit(() => {
      if (!version || version !== snapshot?.version) return showActionStatus(t('status.docChangedReselectImage'), true);
      if (inline) closeEditor();
      reader.focus({ preventScroll: true });
      send({ type: 'removeImage', version, position, file });
    });
  },
  copyReference(position) {
    send({ type: 'copyImageReference', version: latestRender?.version, position });
  },
});

function getDraftMarkdown() {
  if (draft?.newItem) return encodeListInsertion(draft.newItem, input.value);
  if (draft?.spacing) {
    let value = input.value;
    switch (draft.insertion) {
      case 'list': value = value.replace(/(?:^|\n)-[ \t]*$/, ''); break;
      case 'alert': value = formatAlert(draft.alertType, value); break;
    }
    return value.trim() ? draft.spacing.prefix + value + draft.spacing.suffix : '';
  }
  if (draft?.prefixed) return encodePrefixedDraft(draft.prefixed, input.value);
  return draft?.cell ? encodeCellDraft(draft.cell, input.value) : input.value;
}

function setEditorVisibility(visible, conflict = false) {
  dock.hidden = !visible;
  const button = get('edit');
  button.textContent = visible ? t('toolbar.editDone') : t('toolbar.editFull');
  button.title = visible ? t('toolbar.editDoneTitle') : t('toolbar.editFullTitle');
  button.setAttribute('aria-expanded', String(visible));
  button.disabled = conflict;
  get('done').disabled = conflict;
}

function setConflict() {
  setEditorVisibility(!inline, true);
  draft.conflict = true;
  get('conflict').hidden = false;
  afterEdit = undefined;
  api.setState({ conflict: input.value });
}

function adoptSnapshot(next) {
  if (snapshot && next.version < snapshot.version) return;
  if (snapshot?.version !== next.version) {
    alerts.dismiss();
    dismissBlockMenu();
    dismissTableMenu();
    dismissListMenu();
  }
  hideGapActions();
  if (draft && !draft.conflict && snapshot.text !== next.text) {
    const range = rebaseRange(draft, snapshot.text, next.text);
    switch (true) {
      case Boolean(draft.fullDocument && !composing && input.value === snapshot.text): {
        const change = getDifference(snapshot.text, next.text);
        input.setRangeText(change.text, change.start, change.end, 'preserve');
        draft.end = next.text.length;
        const lines = next.text.split('\n').length;
        get('location').textContent = lines === 1 ? t('split.lineSingle') : t('split.lineRange', { lines });
        break;
      }
      case Boolean(range): Object.assign(draft, range); break;
      case getDraftMarkdown() === snapshot.text.slice(draft.start, draft.end): closeEditor(); break;
      default: setConflict();
    }
  }
  snapshot = { text: next.text, version: next.version };
  if (!draft && api.getState()?.conflict != null) {
    openDocumentEditor();
    get('edit-label').textContent = t('split.recoverDraft');
    get('location').textContent = '';
    input.value = api.getState().conflict;
    setConflict();
  }
}

function closeInline() {
  if (!inline) return;
  const previous = inline;
  inline = undefined;
  input = dockInput;
  listActions.remove();
  draft.newItem?.row.remove();
  draft.alertBlock?.remove();
  // 还原编辑前的节点，让增量渲染只替换内容发生变化的块。
  if (draft.originalNodes) previous.replaceWith(...draft.originalNodes);
  else previous.remove();
  for (const block of draft.hiddenBlocks || []) block.hidden = false;
  if (blockTarget?.block === previous) setBlockTarget(null);
  queueMicrotask(() => { if (!inline && latestRender) showRender(latestRender); });
}

function closeEditor() {
  closeInline();
  draft = undefined;
  setEditorVisibility(false);
  get('conflict').hidden = true;
  reader.focus({ preventScroll: true });
}

function syncDraft() {
  if (pending || composing || !draft || draft.conflict) return;
  if (imagePastes.size && afterEdit) return;
  const base = snapshot.text.slice(draft.start, draft.end);
  const value = getDraftMarkdown();
  if (value === base) {
    // 写入确认可能早于预览。保留输入框，等同一版本的正文就绪后再切换。
    if (inline && afterEdit === closeEditor && latestRender?.version !== snapshot.version) return;
    if (afterEdit) {
      const action = afterEdit;
      afterEdit = undefined;
      action();
    }
    return;
  }
  const change = getDifference(base, value);
  const patch = { ...change, start: draft.start + change.start, end: draft.start + change.end };
  pending = { id: ++serial, text: replaceRange(snapshot.text, patch), delta: value.length - base.length };
  send({ type: 'edit', version: snapshot.version, id: pending.id, ...patch });
}

function acknowledgeEdit(message) {
  if (typeof message.id === 'string' && message.id.startsWith('task-')) {
    if (!message.accepted) send({ type: 'retry' });
    return;
  }
  if (message.id !== pending?.id) return;
  const sent = pending;
  pending = undefined;
  if (message.accepted) {
    if (sent.focus) cellFocus = { ...sent.focus, text: sent.text };
    if (sent.delta !== undefined) draft.end += sent.delta;
    snapshot = { text: sent.text, version: snapshot.version };
  }
  const next = queued && queued.version > message.version ? queued : message;
  queued = undefined;
  if (!message.accepted && sent.delta === undefined) {
    get('error').firstElementChild.textContent = t('status.docChangedRetry');
    get('error').hidden = false;
  } else if (!message.accepted && snapshot.version === next.version) {
    setConflict();
  }
  adoptSnapshot(next);
  if (queuedRender) {
    showRender(queuedRender);
    queuedRender = undefined;
  }
  if (cellFocus && latestRender?.version === snapshot.version && !inline) showRender(latestRender);
  syncDraft();
}

function finishEdit(action = closeEditor) {
  if (disclosures.editing) return showActionStatus(t('status.finishDetailsFirst'));
  if (pending && pending.delta === undefined) return;
  if (!draft) return action();
  if (draft.conflict) return input.focus();
  afterEdit = action;
  syncDraft();
}

function openDocumentEditor() {
  if (!snapshot) return;
  hideGapActions();
  closeInline();
  draft = { start: 0, end: snapshot.text.length, fullDocument: true };
  input.value = snapshot.text;
  get('edit-label').textContent = t('toolbar.editFull');
  const lines = input.value.split('\n').length;
  get('location').textContent = lines === 1 ? t('split.lineSingle') : t('split.lineRange', { lines });
  setEditorVisibility(true);
  input.focus({ preventScroll: true });
  input.setSelectionRange(input.value.length, input.value.length);
}

function showRender(message) {
  if (!settings || message.version !== snapshot?.version) return;
  alerts.dismiss();
  dismissListMenu();
  dismissImageActions();
  hideGapActions();
  latestRender = message;
  get('error').hidden = true;
  if (disclosures.editing) return;
  if (inline) {
    if (afterEdit === closeEditor) syncDraft();
    return;
  }
  try {
    previewState = renderMarkdown(content, message.html, settings, message.headings, previewState);
    alerts.decorate();
    sections.sync(message.headings);
    disclosures.refresh();
    updateContents(message.headings, message.canExport);
    displayedText = snapshot.text;
    insertionOffsets = getInsertionOffsets();
    setBlockTarget(null);
    for (const checkbox of content.querySelectorAll('input[type="checkbox"]')) {
      const block = checkbox.closest('td,li');
      const range = getTaskRange(displayedText, block?.dataset.sourcepos, block?.matches('td'));
      if (!range) continue;
      const marker = displayedText.slice(range.start, range.end);
      checkbox.checked = marker.toLowerCase() === 'x';
      checkbox.indeterminate = checkbox.disabled = marker === '~';
      const skippedLabel = skippedLabels.get(checkbox);
      if (checkbox.indeterminate) {
        checkbox.onchange = null;
        if (skippedLabel) continue;
        const label = document.createElement('s');
        const parent = checkbox.parentElement;
        let next = checkbox.nextSibling;
        while (next && !next.matches?.('ul,ol,p,div')) {
          const sibling = next.nextSibling;
          label.append(next);
          next = sibling;
        }
        parent.insertBefore(label, next);
        skippedLabels.set(checkbox, label);
        continue;
      }
      if (skippedLabel) {
        skippedLabel.replaceWith(...skippedLabel.childNodes);
        skippedLabels.delete(checkbox);
      }
      checkbox.onchange = () => finishEdit(() => {
        const current = rebaseRange(range, displayedText, snapshot.text);
        if (!current) return send({ type: 'retry' });
        send({ type: 'edit', version: snapshot.version, id: 'task-' + ++serial, ...current, text: checkbox.checked ? 'x' : ' ' });
        checkbox.disabled = true;
      });
    }
    get('empty').hidden = diffView.active || !!snapshot.text.trim();
    if (diffView.active) diffView.refresh();
    if (nextPreviewAction) {
      const next = nextPreviewAction;
      nextPreviewAction = undefined;
      if (next.version === snapshot.version) next.run();
    }
    if (cellFocus) {
      const focus = cellFocus;
      cellFocus = undefined;
      if (snapshot.text === focus.text) {
        const table = content.querySelector('table[data-sourcepos^="' + focus.line + ':"]');
        const target = table?.rows[focus.row]?.cells[focus.column];
        if (target) openInlineEditor(target, true);
      }
    }
  } catch (error) { showError(error.message); }
}

function showError(message) {
  hideGapActions();
  dismissListMenu();
  get('error').firstElementChild.textContent = message;
  get('error').hidden = false;
  if (inline || disclosures.editing) {
    // 预览失败时保留可编辑的草稿，用户可修正内容或重试。
    afterEdit = undefined;
    return;
  }
  latestRender = undefined;
  previewState = undefined;
  setBlockTarget(null);
  content.replaceChildren();
  updateContents([]);
  get('empty').hidden = true;
}

function showActionStatus(message, error = false) {
  clearTimeout(statusTimer);
  actionStatus.toggleAttribute('data-error', error);
  actionStatus.textContent = message;
  if (message) statusTimer = setTimeout(() => { actionStatus.textContent = ''; }, error ? 6000 : 2200);
}

window.addEventListener('message', event => {
  if (event.origin !== window.origin) return;
  const message = event.data;
  switch (message.type) {
    case 'foldedHeadings': sections.restore(message.ids); break;
    case 'pasteResult': finishImagePaste(message); break;
    case 'copyResult': showCopyResult(message); break;
    case 'imageResult': showActionStatus(message.message, !!message.error); break;
    case 'optimizeResult':
      clearTimeout(optimizeTimer);
      optimizeButton.removeAttribute('aria-disabled');
      showActionStatus(message.message, !!message.error);
      break;
    case 'contentsResult':
      get('export-toc').disabled = false;
      get('toc-status').textContent = message.message;
      break;
    case 'splitPreferences': restoreSplit(message); break;
    case 'settings': {
      const themeChanged = settings && settings.theme !== message.theme;
      const nextLocale = message.locale || getLocale();
      const localeChanged = !settings || settings.locale !== nextLocale;
      settings = { ...message, locale: nextLocale };
      if (localeChanged) applyLocale(nextLocale);
      get('theme').value = settings.theme;
      document.documentElement.dataset.theme = settings.theme;
      if (themeChanged) {
        refreshDiagramTheme(content);
        diffView.refreshTheme();
      }
      break;
    }
    case 'diffData': diffView.receive(message); break;
    case 'saved': diffView.refresh(); break;
    case 'document':
      if (pending) queued = message;
      else adoptSnapshot(message);
      break;
    case 'ack': acknowledgeEdit(message); break;
    case 'render':
      if (pending && message.version > snapshot.version) queuedRender = message;
      else showRender(message);
      break;
    case 'renderError': if (message.version === snapshot?.version) showError(message.message); break;
  }
});

function getInlineDraft(target) {
  if (target.matches('li')) {
    const list = getEmptyListDraft(displayedText, target.dataset.sourcepos);
    if (list) return { range: list, value: '', prefixed: list, list: true };
    return;
  }
  const list = target.hasAttribute('data-list-offsets');
  const label = list ? target : target.querySelector(':scope > [data-alert-offsets]');
  if (label) {
    const offsets = (label.dataset.listOffsets ?? label.dataset.alertOffsets).split(',').map(Number);
    const prefixed = getPrefixedDraft(displayedText, label.dataset.sourcepos, offsets);
    if (prefixed) return { range: prefixed, value: prefixed.value, prefixed, list };
    return;
  }
  if (target.matches('td,th')) {
    const row = target.parentElement;
    if (!row.dataset.sourcepos || !target.dataset.sourcepos) return;
    const line = getLineRange(displayedText, row.dataset.sourcepos);
    const slot = getTableCellSlot(displayedText.slice(line.start, line.end), getRowOffset(row), target.cellIndex);
    const range = { ...slot, start: line.start + slot.start, end: line.start + slot.end };
    const columns = new Set(Array.from(target.querySelectorAll('br[data-sourcepos]'),
      br => Number(/:(\d+)-/.exec(br.dataset.sourcepos)?.[1])));
    const cell = getCellDraft(displayedText, target.dataset.sourcepos, columns, range);
    if (cell) return { range: cell, value: cell.value, cell };
    return;
  }
  if (target.matches('pre')) {
    const lines = getLineRange(displayedText, target.dataset.sourcepos);
    if (!lines) return;
    const raw = displayedText.slice(lines.start, lines.end);
    const firstBreak = raw.indexOf('\n');
    if (firstBreak < 0) return;
    const code = target.querySelector(':scope > code');
    const fenced = /^ {0,3}(?:`{3,}|~{3,})/.test(raw) || code?.className.includes(':frontmatter');
    if (!code || !fenced) return;
    const value = code.textContent.replace(/\n$/, '');
    if (!value || !raw.startsWith(value, firstBreak + 1)) return;
    const start = lines.start + firstBreak + 1;
    return { value, range: { start, end: start + value.length } };
  }
  const range = getProseRange(displayedText, target.dataset.sourcepos, target.matches('h1,h2,h3,h4,h5,h6'));
  if (range) return { range, value: displayedText.slice(range.start, range.end) };
}

function getSelectionFormatTarget(container) {
  if (displayedText === undefined || displayedText !== snapshot?.text) return null;
  const edit = getInlineDraft(container);
  if (!edit || !edit.value) return null;
  return {
    value: edit.value,
    buildChange(result) {
      if (edit.cell || edit.prefixed) {
        const encoded = edit.cell ? encodeCellDraft(edit.cell, result.next) : encodePrefixedDraft(edit.prefixed, result.next);
        const before = displayedText.slice(edit.range.start, edit.range.end);
        const diff = getDifference(before, encoded);
        return { start: edit.range.start + diff.start, end: edit.range.start + diff.end, text: diff.text };
      }
      return {
        start: edit.range.start + result.change.start,
        end: edit.range.start + result.change.end,
        text: result.change.text,
      };
    },
  };
}

function getRowOffset(row) {
  return Number(row.dataset.sourcepos.match(/^\d+:(\d+)-/)[1]) - 1;
}

function createInlineInput(label) {
  dismissListMenu();
  const field = document.createElement('textarea');
  field.className = 'direct-edit';
  field.setAttribute('aria-label', label);
  field.rows = 1;
  field.title = t('editor.inlineHint');
  field.setAttribute('aria-description', field.title);
  field.addEventListener('blur', event => {
    if (inline !== field || listActions.contains(event.relatedTarget)) return;
    if (blockTarget?.block === field && event.relatedTarget === blockButton) return;
    if (!draft.conflict) finishEdit();
  });
  return field;
}

function openInlineEditor(target, selectValue = false, sourceOffset) {
  const edit = getInlineDraft(target);
  if (!edit) return false;
  const before = displayedText;
  finishEdit(() => {
    const exact = rebaseRange(edit.range, before, snapshot.text);
    if (!exact || !target.isConnected) return;
    closeEditor();
    draft = { start: exact.start, end: exact.end, origin: structuredClone(edit.range),
      cell: edit.cell, list: edit.list, prefixed: edit.prefixed };
    inline = createInlineInput(t('editor.editProseAria'));
    input = inline;
    input.value = edit.value;
    if (target.matches('li')) {
      target.insertBefore(input, target.querySelector(':scope > :is(p,ul,ol,pre,blockquote,table)'));
    } else {
      draft.originalNodes = Array.from(target.childNodes);
      target.replaceChildren(input);
    }
    if (edit.list) {
      const item = input.closest('li');
      input.placeholder = getListRemovalRange(before, item.dataset.sourcepos, edit.prefixed)
        ? t('list.emptyPlaceholder')
        : t('list.itemPlaceholder');
      showListActions(item);
    }
    let caret = input.value.length;
    if (sourceOffset !== undefined) {
      const beforeCaret = before.slice(edit.range.start, Math.max(edit.range.start, sourceOffset));
      const lines = beforeCaret.split('\n').length - 1;
      const indentation = edit.prefixed?.prefixes.slice(0, lines).join('').length || 0;
      caret = Math.max(0, beforeCaret.length - indentation);
    }
    if (selectValue) input.select();
    else input.setSelectionRange(caret, caret);
    input.focus();
  });
  return true;
}

reader.addEventListener('dblclick', event => {
  if (diffView.active || disclosures.editing) return;
  if (event.target.closest('summary,input,textarea,button,video,audio')) return;
  if (displayedText === undefined || !snapshot) return;
  const blockAtClick = event.target.closest('#content > *');
  if (event.target === content || event.target === reader || isBlankBlock(blockAtClick)) {
    return insertBlock(findGapAnchor(event.clientY));
  }
  const cell = event.target.closest('td,th');
  if (cell && openInlineEditor(cell)) return;
  const offset = locatePreviewCaret(event, content, displayedText);
  const table = event.target.closest('.table-scroll');
  if (table) return openSourceEditor(table, { caret: offset });
  const listLabel = event.target.closest('[data-list-offsets]') ||
    (event.target.matches('li,p') && event.target.querySelector(':scope > [data-list-offsets], :scope > p > [data-list-offsets]')) ||
    (event.target.matches('li[data-sourcepos]') && event.target);
  if (listLabel && openInlineEditor(listLabel, false, offset)) return;
  const target = event.target.closest('p,h1,h2,h3,h4,h5,h6,pre');
  if (target && openInlineEditor(target, false, offset)) return;
  const sourceBlock = event.target.closest('pre[data-sourcepos],figure[data-sourcepos],[data-block-sourcepos]') || blockAtClick;
  if (sourceBlock) openSourceEditor(sourceBlock, { caret: offset });
});

function getImageTimestamp() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()]
    .map(value => String(value).padStart(2, '0')).join('');
}

function finishImagePaste({ id, links, error }) {
  const paste = imagePastes.get(id);
  if (!paste) return;
  imagePastes.delete(id);
  try {
    if (error) return showActionStatus(error, true);
    const range = rebaseRange(paste.range, paste.value, input.value);
    if (draft !== paste.draft || draft?.conflict || !range) {
      return showActionStatus(t('status.pasteSavedManual', { links: links.join(' ') }), true);
    }
    const text = links.join(paste.preview ? '\n\n' : ' ');
    // 使用编辑命令保留原生撤销。保存期间用户移动了光标时，保留新的选区。
    const atSelection = input.selectionStart === range.start && input.selectionEnd === range.end;
    if (atSelection && document.activeElement === input && !composing) {
      if (document.execCommand('insertText', false, text)) return;
    }
    input.setRangeText(text, range.start, range.end, atSelection ? 'end' : 'preserve');
  } finally {
    syncDraft();
  }
}

document.addEventListener('paste', async event => {
  if (disclosures.editing) return;
  if (!event.isTrusted || !event.clipboardData) return;
  const files = Array.from(event.clipboardData.files).filter(file =>
    file.type.startsWith('image/') || (!file.type && /\.(png|jpe?g)$/i.test(file.name)));
  if (!files.length) return;
  const preview = !draft;
  if (preview && event.target.matches('input, textarea, select')) return;
  if (preview && event.target !== document.body && !reader.contains(event.target)) return;
  if (!preview && event.target !== input) return;
  event.preventDefault();
  if (draft?.conflict || composing) return showActionStatus(t('status.finishCurrentEdit'), true);
  if (preview) {
    if (!canInsertBlock()) return showActionStatus(t('status.docUpdatingPasteLater'), true);
    insertBlock(gapActions.hidden ? content.lastElementChild : gapAfter);
    if (!draft) return;
    input.placeholder = t('status.savingImages');
    afterEdit = closeEditor;
  }
  const id = ++serial;
  const timestamp = getImageTimestamp();
  const range = { start: input.selectionStart, end: input.selectionEnd };
  imagePastes.set(id, { draft, range, value: input.value, preview });
  try {
    const images = await Promise.all(files.map(file => file.arrayBuffer()));
    send({ type: 'pasteImages', id, timestamp, images });
  } catch {
    finishImagePaste({ id, error: t('status.clipboardImageFailed') });
  }
});

function cancelSingleClick() {
  clearTimeout(pendingClick?.timer);
  pendingClick = undefined;
}

function finishSingleClick() {
  if (!pendingClick) return;
  const { action } = pendingClick;
  cancelSingleClick();
  action();
}

function deferSingleClick(target, action) {
  cancelSingleClick();
  pendingClick = { target, action, timer: setTimeout(finishSingleClick, 500) };
}

function clearCopyStatus() {
  copyTarget = undefined;
  clearTimeout(copyTimer);
  copyStatus.textContent = '';
  copyStatus.removeAttribute('data-error');
}

function showCopyBanner(x, y, text, error = false) {
  clearTimeout(copyTimer);
  let message = text;
  // 区分连续的相同提示，便于屏幕阅读器逐次播报。
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  copyStatus.toggleAttribute('data-error', !!error);
  copyStatus.textContent = message;
  const bounds = reader.getBoundingClientRect();
  const { width, height } = copyStatus.getBoundingClientRect();
  const left = Math.max(bounds.left + 4, Math.min(x - width / 2, bounds.right - width - 4));
  const above = y - height - 12;
  copyStatus.style.left = left + 'px';
  copyStatus.style.top = (above >= bounds.top ? above : y + 16) + 'px';
  copyTimer = setTimeout(clearCopyStatus, error ? 3000 : 1500);
}

function showCopyResult({ id, error }) {
  if (!copyTarget || id !== copyTarget.id) return;
  const { x, y, label } = copyTarget;
  showCopyBanner(x, y, error ? t('status.copyFailed') : (label || t('status.copied')), !!error);
}

function scheduleCellCopy(event, cell) {
  if (event.detail !== 1 || event.button !== 0 || !event.isTrusted) return;
  if (event.shiftKey || event.altKey || !window.getSelection().isCollapsed) return;
  if (event.target.closest('input,textarea,button,select,summary,video,audio')) return;
  if (inline && cell.contains(inline)) return;
  const text = cell.innerText;
  if (!text.trim()) return;
  const id = ++serial;
  copyTarget = { id, x: event.clientX, y: event.clientY };
  deferSingleClick(cell, () => send({ type: 'copyCell', id, text }));
}

document.addEventListener('mousedown', event => {
  clearCopyStatus();
  if (!pendingClick) return;
  if (!pendingClick.target.contains(event.target)) return finishSingleClick();
  if (event.detail > 1) cancelSingleClick();
}, true);
reader.addEventListener('scroll', clearCopyStatus, true);
document.addEventListener('copy', cancelSingleClick);
window.addEventListener('blur', finishSingleClick);

content.addEventListener('mousedown', event => {
  if (!inline || event.target === inline) return;
  if (event.target.closest('[data-table-action]')) event.preventDefault();
  if (event.button === 2 && event.target.closest('td,th')) event.preventDefault();
});

reader.addEventListener('click', event => {
  const tableAction = event.target.closest('[data-table-action]');
  if (tableAction) {
    const wrapper = tableAction.closest('.table-scroll');
    const axis = tableAction.dataset.tableAction;
    if (axis === 'source') return openSourceEditor(wrapper, { wholeBlock: true });
    return editTable(wrapper.querySelector('table'), { axis });
  }
  const link = event.target.closest('a[href]');
  const cell = event.target.closest('td,th');
  if (cell && event.detail && !event.metaKey && !event.ctrlKey) {
    if (link) event.preventDefault();
    scheduleCellCopy(event, cell);
    return;
  }
  if (!link) return;
  event.preventDefault();
  if (event.detail && !window.getSelection().isCollapsed) return;
  const href = link.getAttribute('href');
  if (!event.detail || event.ctrlKey || event.metaKey) return openPreviewLink(href);
  if (event.detail === 1) deferSingleClick(link, () => openPreviewLink(href));
});

function openPreviewLink(href) {
  if (!href.startsWith('#')) return send({ type: 'link', href });
  let id;
  try { id = decodeURIComponent(href.slice(1)); } catch { return; }
  const ids = [id, 'user-content-' + id];
  if (id.includes('%')) {
    try { ids.push('user-content-' + decodeURIComponent(id)); } catch { /* 字面百分号属于锚点内容。 */ }
  }
  const anchor = ids.map(key => content.querySelector('#' + CSS.escape(key || '_'))).find(Boolean);
  const target = anchor?.matches('a.anchor') ? anchor.parentElement : anchor;
  if (!target) return;
  sections.reveal(target);
  target.scrollIntoView({ block: 'start' });
}

function applyPreviewEdit(range, text, focus) {
  hideGapActions();
  closeEditor();
  pending = { id: ++serial, text: replaceRange(snapshot.text, { ...range, text }), focus };
  send({ type: 'edit', version: snapshot.version, id: pending.id, ...range, text });
}

function resolveBlockRange(original, before) {
  const body = inline && draft?.origin;
  if (!body || body.start < original.start || body.end > original.end) {
    return rebaseRange(original, before, snapshot.text);
  }
  // 先计入本地已同步的正文修改，再检查其他编辑器对所选范围的变更。
  const value = snapshot.text.slice(draft.start, draft.end);
  const expected = replaceRange(before, { ...body, text: value });
  const end = original.end + value.length - (body.end - body.start);
  const current = rebaseRange({ start: original.start, end }, expected, snapshot.text);
  if (current && current.start <= draft.start && draft.end <= current.end) return current;
}

function showListActions(item) {
  input.classList.add('list-edit');
  get('remove-item').textContent = draft.newItem ? t('list.cancelAdd') : getRemoveItemLabel(item);
  get('remove-list').hidden = !!draft.newItem;
  (input.closest('s') || input).after(listActions);
  listActions.hidden = false;
}

function runAfterRender(run) {
  nextPreviewAction = { version: snapshot.version, run };
  if (latestRender?.version === snapshot.version) showRender(latestRender);
  else send({ type: 'retry' });
}

function openListInsertion(item, side) {
  const rows = Array.from(item.parentElement.children).filter(row => row.matches('li[data-sourcepos]'));
  const plan = getListInsertion(snapshot.text, rows.map(row => row.dataset.sourcepos), rows.indexOf(item), side);
  if (!plan) return showActionStatus(t('status.listItemLocateFailed'), true);
  const row = document.createElement('li');
  if (plan.task) {
    row.className = 'task-list-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.disabled = true;
    row.append(checkbox);
  }
  if (side === 'above') item.before(row);
  else item.after(row);
  draft = { start: plan.start, end: plan.end, newItem: { ...plan, row } };
  inline = createInlineInput(t('list.addItemAria'));
  input = inline;
  input.placeholder = t('list.itemPlaceholder');
  row.append(input);
  showListActions(row);
  setBlockTarget(null);
  input.focus({ preventScroll: true });
  row.scrollIntoView({ block: 'nearest' });
}

function editList(item, action) {
  const version = snapshot.version;
  finishEdit(() => {
    if (version !== snapshot.version || !content.contains(item) || !canInsertBlock()) {
      return showActionStatus(t('status.listChangedReselect'), true);
    }
    switch (action) {
      case 'above': case 'below':
        closeEditor();
        return openListInsertion(item, action);
      case 'item': case 'list': {
        const block = action === 'list' ? item.parentElement : item;
        const range = getListRemovalRange(displayedText, block.dataset.sourcepos);
        if (!range) return showActionStatus(t('status.listItemLocateFailed'), true);
        return applyPreviewEdit(range, '');
      }
    }
  });
}

function addListItem(side) {
  if (!inline || (!draft.list && !draft.newItem)) return;
  const item = inline.closest('li');
  const before = displayedText;
  finishEdit(() => {
    let position;
    if (draft.newItem) {
      if (!input.value.trim()) return input.focus();
      const prefix = snapshot.text.slice(0, draft.start + draft.newItem.markerOffset).split('\n');
      position = prefix.length + ':' + (new TextEncoder().encode(prefix.at(-1)).length + 1);
    } else {
      const original = getLineRange(before, item.dataset.sourcepos);
      const current = original && resolveBlockRange(original, before);
      if (!current) return showActionStatus(t('status.listChangedReselect'), true);
      const line = snapshot.text.slice(0, current.start).split('\n').length;
      position = line + ':' + item.dataset.sourcepos.split(/[:-]/)[1];
    }
    closeEditor();
    runAfterRender(() => {
      const anchor = content.querySelector('li[data-sourcepos^="' + position + '-"]');
      if (!anchor) return showActionStatus(t('status.listChangedReselect'), true);
      openListInsertion(anchor, side);
    });
  });
}

function removeListBlock(scope) {
  if (!inline || !draft?.list) return;
  const item = inline.closest('li');
  const block = scope === 'list' ? item.parentElement : item;
  const emptyOnly = scope === 'emptyItem';
  const before = displayedText;
  const body = draft.prefixed;
  const original = getListRemovalRange(before, block.dataset.sourcepos, emptyOnly ? body : undefined);
  if (!original) return;
  if (body.start < original.start || body.end > original.end) return;
  finishEdit(() => {
    if (emptyOnly && input.value !== '') return;
    const current = resolveBlockRange(original, before);
    if (!current) {
      get('error').firstElementChild.textContent = t('status.listChangedDelete');
      closeEditor();
      queueMicrotask(() => { get('error').hidden = false; });
      return;
    }
    applyPreviewEdit(current, '');
  });
}

listActions.addEventListener('mousedown', event => event.preventDefault());
listActions.addEventListener('focusout', event => {
  if (!inline || event.relatedTarget === inline || listActions.contains(event.relatedTarget)) return;
  finishEdit();
});
get('add-above').onclick = () => addListItem('above');
get('add-below').onclick = () => addListItem('below');
get('remove-item').onclick = () => {
  if (!draft?.newItem) return removeListBlock('item');
  input.value = '';
  finishEdit();
};
get('remove-list').onclick = () => removeListBlock('list');

function withCurrentTable(table, action) {
  if (!content.contains(table)) return;
  const before = displayedText;
  const original = getLineRange(before, table.dataset.sourcepos);
  if (!original) return;
  finishEdit(() => {
    if (inline && before !== snapshot.text) {
      const anchor = rebaseRange({ start: original.start, end: original.start }, before, snapshot.text);
      closeEditor();
      if (!anchor) return send({ type: 'retry' });
      const line = snapshot.text.slice(0, anchor.start).split('\n').length;
      runAfterRender(() => {
        const current = content.querySelector('table[data-sourcepos^="' + line + ':"]');
        if (current) withCurrentTable(current, action);
      });
      return;
    }
    const range = rebaseRange(original, before, snapshot.text);
    if (!range) return send({ type: 'retry' });
    if (inline) closeEditor();
    action(table, range);
  });
}

function editTable(table, action) {
  withCurrentTable(table, (current, range) => {
    const rows = Array.from(current.rows, getRowOffset);
    const width = current.rows[0].cells.length;
    const source = snapshot.text.slice(range.start, range.end);
    if (!width || source.split('\n').length !== rows.length + 1) return send({ type: 'retry' });
    const { axis, index = axis === 'row' ? rows.length : width, remove, column = 0 } = action;
    const text = remove
      ? removeTablePart(source, rows, width, axis, index)
      : extendTable(source, rows, width, axis, index, getLocale() === 'en' ? 'Column ' : '列 ');
    if (remove) return applyPreviewEdit(range, text);
    const line = snapshot.text.slice(0, range.start).split('\n').length;
    const focus = axis === 'row' ? { line, row: index, column } : { line, row: 0, column: index };
    applyPreviewEdit(range, text, focus);
  });
}

function getBlockPosition(block) {
  return block.dataset.sourcepos || block.dataset.blockSourcepos || block.querySelector(':scope > table[data-sourcepos]')?.dataset.sourcepos;
}

function getTargetRange({ block, section }) {
  const position = getBlockPosition(block);
  if (!section) return getSelectionRange(displayedText, position, position);
  const { next } = section;
  if (next && !next.dataset.sourcepos) return;
  return getSectionRange(displayedText, position, next?.dataset.sourcepos);
}

function getInsertionOffsets() {
  const text = displayedText;
  const end = text.match(/\n*$/).index;
  const blocks = Array.from(content.children);
  const lineEnds = [...text.matchAll(/\n/g)].map(match => match.index).concat(text.length);
  const points = new Map();
  const first = blocks[0];
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  const front = first?.matches('pre[data-sourcepos]') && first.querySelector('code[class*=":frontmatter"]');
  const start = front ? lineEnds[Number(first.dataset.sourcepos.match(/-(\d+):/)[1]) - 1] : bom;
  const marker = /^(?:[ \t]*\n)*<!-- folio:toc -->[ \t]*\n[\s\S]*?\n<!-- \/folio:toc -->[ \t]*(?=\n|$)/.exec(text.slice(start));
  const tocEnd = marker ? start + marker[0].length : 0;
  if (first && !front && !marker) points.set(bom, null);
  for (const block of blocks) {
    const position = getBlockPosition(block);
    const lastLine = position?.match(/-(\d+):/);
    if (!lastLine) continue;
    const offset = lineEnds[Number(lastLine[1]) - 1];
    if (offset >= end) continue;
    points.set(Math.max(tocEnd, offset), block);
  }
  points.set(end, blocks.at(-1) || null);
  return new Map(Array.from(points, ([offset, block]) => [block, offset]));
}

function isBlankBlock(block) {
  if (!block?.matches('br,p')) return false;
  return !block.textContent.trim() && Array.from(block.children).every(child => child.matches('br'));
}

// null 表示文首，undefined 表示鼠标位于正文内部。
function findGapAnchor(y) {
  const blocks = Array.from(content.children).filter(block => !block.hidden);
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (blocks[middle].getBoundingClientRect().bottom <= y) low = middle + 1;
    else high = middle;
  }
  const block = blocks[low];
  if (!block) return content.lastElementChild;
  const { top, bottom } = block.getBoundingClientRect();
  if (y < top) return block.previousElementSibling;
  if (!isBlankBlock(block)) return;
  return y < (top + bottom) / 2 ? block.previousElementSibling : block;
}

function hideGapActions() {
  if (gapAfter === undefined) return;
  if (alerts.inserting) alerts.dismiss();
  clearTimeout(gapTimer);
  gapAfter = undefined;
  gapActions.hidden = true;
}

function getGapCenter(after) {
  const next = after ? after.nextElementSibling : content.firstElementChild;
  while (after?.hasAttribute('data-folded')) after = after.previousElementSibling;
  const top = after ? after.getBoundingClientRect().bottom : content.getBoundingClientRect().top;
  const bottom = next ? next.getBoundingClientRect().top : top + 40;
  return (top + bottom) / 2;
}

function showGapActions() {
  const bounds = reader.getBoundingClientRect();
  const center = getGapCenter(gapAfter);
  if (center < bounds.top || center > bounds.bottom) return hideGapActions();
  const y = Math.max(bounds.top + 13, Math.min(center, bounds.bottom - 13));
  if (blockTarget && blockTarget.block.previousElementSibling !== gapAfter) setBlockTarget(null);
  gapActions.style.top = (y - bounds.top + reader.scrollTop) + 'px';
  gapActions.hidden = false;
}

function canInsertBlock() {
  if (diffView.active || disclosures.editing) return false;
  if (inline || draft?.conflict || imagePastes.size) return false;
  if (pending || composing) return false;
  return snapshot && displayedText === snapshot.text;
}

function trackInsertionGap(event) {
  if (alerts.inserting) return;
  if (disclosures.selecting) return hideGapActions();
  if (event.target.closest('img[data-sourcepos],#image-actions')) return hideGapActions();
  if (gapActions.contains(event.target) || gapActions.matches(':focus-within')) return;
  if (event.buttons || !canInsertBlock()) return hideGapActions();
  const block = event.target.closest('#content > *');
  if (!block && event.target !== content) return hideGapActions();
  const overBlock = block && !isBlankBlock(block);
  if (overBlock && event.pointerType === 'touch') return hideGapActions();
  const after = overBlock ? block.previousElementSibling : findGapAnchor(event.clientY);
  if (after === gapAfter) return;
  hideGapActions();
  if (!insertionOffsets.has(after)) return;
  gapAfter = after;
  if (event.pointerType === 'touch') return showGapActions();
  gapTimer = setTimeout(showGapActions, 160);
}

reader.addEventListener('pointermove', event => {
  if (event.pointerType !== 'touch') trackInsertionGap(event);
});
reader.addEventListener('pointerup', event => {
  if (event.pointerType === 'touch') trackInsertionGap(event);
});
reader.addEventListener('keydown', event => {
  if (event.target !== reader || event.key !== 'Enter' || !canInsertBlock()) return;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  if (gapAfter === undefined) {
    const { top, bottom } = reader.getBoundingClientRect();
    gapAfter = insertionOffsets.keys().find(block => {
      const y = getGapCenter(block);
      return y >= top && y <= bottom;
    });
  }
  if (gapAfter === undefined) return;
  event.preventDefault();
  clearTimeout(gapTimer);
  showGapActions();
  get('insert-raw').focus({ preventScroll: true });
});
reader.addEventListener('pointerdown', event => {
  if (!gapActions.contains(event.target)) hideGapActions();
});
reader.addEventListener('scroll', hideGapActions);
gapActions.addEventListener('focusout', event => {
  if (alerts.inserting) return;
  if (!gapActions.contains(event.relatedTarget)) hideGapActions();
});
const gapObserver = new ResizeObserver(() => {
  if (!gapActions.hidden) showGapActions();
});
gapObserver.observe(content);
gapObserver.observe(reader);

function insertBlock(after, type = 'raw', alertType) {
  hideGapActions();
  const offset = insertionOffsets.get(after);
  if (offset === undefined) return;
  const before = displayedText;
  // 在首块前插入时，当前块新增的前缀也属于原段落。
  const editingAtStart = !after && inline && draft.start === offset;
  finishEdit(() => {
    const point = { start: offset, end: offset };
    const range = editingAtStart ? { start: draft.start, end: draft.start } : rebaseRange(point, before, snapshot.text);
    if (!range || (after && after.parentElement !== content)) return send({ type: 'retry' });
    if (after?.hasAttribute('data-folded')) sections.reveal(after);
    if (type === 'details') return disclosures.insert(after, range);
    const spacing = getBlockSpacing(snapshot.text, range.start);
    if (type === 'table') {
      const template = t('table.newTemplate');
      const line = (snapshot.text.slice(0, range.start) + spacing.prefix).split('\n').length;
      return applyPreviewEdit(range, spacing.prefix + template + spacing.suffix, { line, row: 0, column: 0 });
    }
    closeEditor();
    setBlockTarget(null);
    draft = { ...range, spacing, insertion: type, alertType };
    inline = createInlineInput(get('insert-' + type).textContent);
    inline.placeholder = t('editor.markdownPlaceholder');
    input = inline;
    if (type === 'alert') draft.alertBlock = createAlertDraft(alertType, input);
    const block = draft.alertBlock || input;
    if (after) after.after(block);
    else content.prepend(block);
    get('empty').hidden = true;
    if (type === 'list') {
      input.value = '- ';
      input.classList.add('block-edit');
      enableBlockEditing();
    }
    input.focus();
  });
}

function updateBlockPosition() {
  if (blockTarget) blockActions.style.setProperty('--visible-top', reader.scrollTop + 4 + 'px');
}

function setBlockTarget(block, row = null) {
  blockTarget?.block.classList.remove('edit-target');
  blockTarget?.row?.classList.remove('edit-row');
  const section = sections.preview(block);
  blockTarget = block && { block, row, section };
  blockActions.hidden = !block;
  if (!block) return;
  block.classList.add('edit-target');
  row?.classList.add('edit-row');
  const editing = block === inline && !!draft?.wholeBlock;
  const label = section ? t('block.editSection') : t('block.editBlock');
  blockButton.toggleAttribute('data-editing', editing);
  blockButton.title = editing ? t('block.finishEdit') : label;
  blockButton.setAttribute('aria-label', blockButton.title);
  wrapButton.hidden = !canInsertBlock() || isBlankBlock(block) || block.matches('details,hr,br');
  wrapButton.title = section ? t('block.wrapSectionTitle') : t('block.wrapBlockTitle');
  blockMenuHandle.hidden = !canInsertBlock() || isBlankBlock(block);
  blockMenuHandle.title = section ? t('block.moreSection') : t('block.moreBlock');
  blockMenuHandle.setAttribute('aria-label', blockMenuHandle.title);
  updateBlockPosition();
}

function trackBlockTarget(event) {
  if (diffView.active || blockMenu?.matches(':popover-open')) return;
  if (disclosures.editing || disclosures.selecting) return;
  if (event.buttons) return;
  if (draft?.spacing || draft?.block || draft?.newItem) return;
  const block = event.target.closest('#content > *');
  if (!block) return;
  if (!insertionOffsets.has(block.previousElementSibling) || !getBlockPosition(block)) return setBlockTarget(null);
  const overListText = block.matches('ul,ol') && !event.target.matches('ul,ol');
  let row = overListText ? event.target.closest('li[data-sourcepos]') : null;
  if (!row && block === blockTarget?.block) row = blockTarget.row;
  if (block !== blockTarget?.block || row !== blockTarget.row) setBlockTarget(block, row);
}

function enableBlockEditing() {
  draft.wholeBlock = true;
  if (draft.block) input.setAttribute('aria-label', draft.groupLabel || t('block.markdownLabel'));
  draft.listBlock = draft.insertion === 'list' || (!draft.groupLabel && draft.block?.matches('ul,ol'));
  input.title = draft.listBlock ? t('editor.blockListHint') : t('editor.blockHint');
  input.setAttribute('aria-description', input.title);
  setBlockTarget(input);
}

function openSourceEditor(block, { row, caret, wholeBlock, group, sourceRange }) {
  const before = displayedText;
  const original = sourceRange ?? getLineRange(before, getBlockPosition(block));
  if (!original) return;
  if (original.start === 0 && before.startsWith('\uFEFF')) original.start++;
  const first = row?.dataset.sourcepos.split('-')[0];
  const sourceOffset = caret ?? (first ? getLineRange(before, first + '-' + first).end : original.start);
  finishEdit(() => {
    const range = resolveBlockRange(original, before);
    if (!range || !content.contains(block)) {
      closeEditor();
      return send({ type: 'retry' });
    }
    const point = rebaseRange({ start: sourceOffset, end: sourceOffset }, before, snapshot.text);
    let offset = point?.start ?? range.start;
    if (inline && (row || block).contains(inline)) offset = draft.end;
    closeEditor();
    const hiddenBlocks = (group?.blocks || [block]).filter(node => !node.hidden);
    draft = { ...range, block, hiddenBlocks, groupLabel: group?.label };
    inline = createInlineInput(t('editor.editProseAria'));
    input = inline;
    input.classList.add('block-edit');
    input.spellcheck = false;
    input.value = snapshot.text.slice(range.start, range.end);
    if (group) input.style.marginBlockStart = getComputedStyle(block).marginBlockStart;
    if (!group && block.matches('h1,h2,h3,h4,h5,h6,p')) {
      const style = getComputedStyle(block);
      input.classList.add('prose-edit');
      input.style.marginBlock = style.marginBlock;
      input.style.lineHeight = style.lineHeight;
    }
    block.before(input);
    for (const node of hiddenBlocks) node.hidden = true;
    if (wholeBlock) enableBlockEditing();
    else setBlockTarget(input);
    if (group) {
      // 尽量让章节首行停在原位置，长内容在编辑框内滚动。
      const available = reader.getBoundingClientRect().bottom - input.getBoundingClientRect().top;
      input.style.maxBlockSize = `min(65vh, max(6lh, ${Math.floor(available)}px))`;
    }
    const position = Math.max(0, Math.min(input.value.length, offset - range.start));
    input.setSelectionRange(position, position);
    input.focus({ preventScroll: !!group });
    if (group) input.scrollIntoView({ block: 'nearest' });
  });
}

function isMovableBlock(node) {
  return Boolean(node && !node.hidden && !isBlankBlock(node)
    && insertionOffsets.has(node.previousElementSibling) && getBlockPosition(node));
}

function getNeighborRange(node) {
  if (!isMovableBlock(node)) return null;
  const headingFolded = node.querySelector(':scope > .fold-heading[aria-expanded="false"]');
  const section = headingFolded ? sections.get(node) : undefined;
  return getTargetRange({ block: node, section });
}

function findAdjacentRange(target, direction) {
  const { block, section } = target;
  if (section) {
    if (direction < 0) {
      let cursor = block.previousElementSibling;
      while (cursor) {
        const candidate = sections.get(cursor);
        if (candidate) {
          if (candidate.level < section.level) return null;
          if (candidate.level === section.level && isMovableBlock(cursor)) {
            return getTargetRange({ block: cursor, section: candidate });
          }
        }
        cursor = cursor.previousElementSibling;
      }
      return null;
    }
    const next = section.next;
    const candidate = next && sections.get(next);
    if (!candidate || candidate.level !== section.level || !isMovableBlock(next)) return null;
    return getTargetRange({ block: next, section: candidate });
  }

  let cursor = direction < 0 ? block.previousElementSibling : block.nextElementSibling;
  while (cursor && (cursor.hasAttribute('data-folded') || isBlankBlock(cursor))) {
    cursor = direction < 0 ? cursor.previousElementSibling : cursor.nextElementSibling;
  }
  return getNeighborRange(cursor);
}

function runBlockAction(target, range, action) {
  if (!canInsertBlock() || displayedText !== snapshot?.text || target.block.parentElement !== content) {
    return showActionStatus(t('status.contentChangedReselect'), true);
  }
  if (action === 'copy') {
    const id = ++serial;
    const bounds = blockMenuHandle.getBoundingClientRect();
    copyTarget = { id, x: bounds.left + bounds.width / 2, y: bounds.bottom };
    return send({ type: 'copySelection', id, text: displayedText.slice(range.start, range.end) });
  }
  let change;
  switch (action) {
    case 'up': {
      const prev = findAdjacentRange(target, -1);
      change = prev && getBlockSwapEdit(displayedText, prev, range);
      break;
    }
    case 'down': {
      const next = findAdjacentRange(target, 1);
      change = next && getBlockSwapEdit(displayedText, range, next);
      break;
    }
    case 'duplicate':
      change = getBlockDuplicateEdit(displayedText, range);
      break;
    case 'delete':
      change = getBlockRemovalEdit(displayedText, range);
      break;
    default: return;
  }
  if (!change) return showActionStatus(t('status.rangeLocateFailed'), true);
  applyPreviewEdit(change, change.text);
}

bindActionHandle(blockMenuHandle, () => blockMenu, event => {
  const target = blockTarget;
  if (!target || !canInsertBlock() || target.block.parentElement !== content) return dismissBlockMenu();
  const range = getTargetRange(target);
  if (!range) return showActionStatus(t('status.rangeLocateFailed'), true);
  const unit = target.section ? t('block.unitSection') : t('block.unitBlock');
  const prevRange = findAdjacentRange(target, -1);
  const nextRange = findAdjacentRange(target, 1);
  const removalTargets = target.section ? target.section.blocks : [target.block];
  blockMenu = showActionMenu({
    kind: 'block',
    trigger: blockMenuHandle,
    title: t('block.menuTitle', { unit }),
    pointerOpen: event.detail > 0,
    actions: [
      { label: t('block.moveUp', { unit }), disabled: !prevRange, run: () => runBlockAction(target, range, 'up') },
      { label: t('block.moveDown', { unit }), disabled: !nextRange, run: () => runBlockAction(target, range, 'down') },
      { label: t('block.duplicate'), run: () => runBlockAction(target, range, 'duplicate') },
      { label: t('block.copyMarkdown'), run: () => runBlockAction(target, range, 'copy') },
      { label: t('block.delete', { unit }), getRemovalTargets: () => removalTargets, run: () => runBlockAction(target, range, 'delete') },
    ],
  });
  blockMenu.addEventListener('toggle', toggleEvent => {
    if (toggleEvent.newState !== 'closed' || blockMenu !== toggleEvent.target) return;
    blockMenu = undefined;
    if (!blockActions.matches(':hover,:focus-within') && !target.block.matches(':hover')) setBlockTarget(null);
  });
});

content.addEventListener('pointerover', trackBlockTarget);
content.addEventListener('focusin', trackBlockTarget);
reader.addEventListener('scroll', () => {
  dismissBlockMenu();
  updateBlockPosition();
});
window.addEventListener('blur', dismissBlockMenu);
reader.addEventListener('pointerleave', () => {
  if (!alerts.inserting && !gapActions.matches(':focus-within')) hideGapActions();
  if (blockMenu?.matches(':popover-open')) return;
  if (!draft?.block && !inline && !blockActions.contains(document.activeElement)) setBlockTarget(null);
});
blockButton.addEventListener('mousedown', event => event.preventDefault());
blockButton.onblur = event => {
  if (inline && blockTarget?.block === inline && event.relatedTarget !== inline) finishEdit();
};
blockActions.onclick = event => {
  const button = event.target.closest('button');
  if (!button || button === blockMenuHandle || blockTarget?.block.parentElement !== content) return;
  if (draft?.wholeBlock) return finishEdit();
  if (draft?.block) { enableBlockEditing(); return input.focus(); }
  const { block, row, section } = blockTarget;
  const range = getTargetRange(blockTarget);
  if (!range) return showActionStatus(t('status.rangeLocateFailed'), true);
  if (button === wrapButton) return disclosures.wrapBlocks(section?.blocks || [block], range, section?.title);
  const group = section && { blocks: section.blocks, label: t('block.sectionMarkdownLabel') };
  openSourceEditor(block, { row, wholeBlock: true, group, sourceRange: range });
};

get('insert-raw').onclick = () => insertBlock(gapAfter);
get('insert-table').onclick = () => insertBlock(gapAfter, 'table');
get('insert-list').onclick = () => insertBlock(gapAfter, 'list');
get('insert-details').onclick = () => insertBlock(gapAfter, 'details');

get('source').onclick = () => finishEdit(() => { closeEditor(); send({ type: 'source' }); });
get('render-tab').onclick = () => {
  if (diffView.active) diffView.close();
  finishEdit();
};
get('edit').onclick = () => finishEdit(dock.hidden ? openDocumentEditor : closeEditor);
get('empty').onclick = () => insertBlock(null);
get('done').onclick = () => finishEdit();
get('reload').onclick = () => {
  const reopen = !dock.hidden;
  api.setState({});
  closeEditor();
  if (reopen) openDocumentEditor();
};
get('retry').onclick = () => send({ type: 'retry' });
get('optimize-settings').onclick = () => send({ type: 'optimizeSettings' });
optimizeButton.onclick = () => finishEdit(() => {
  if (!snapshot || optimizeButton.hasAttribute('aria-disabled')) return;
  if (inline) closeEditor();
  hideGapActions();
  showActionStatus('');
  optimizeButton.setAttribute('aria-disabled', 'true');
  optimizeTimer = setTimeout(() => { actionStatus.textContent = t('status.checkingImages'); }, 450);
  send({ type: 'optimize', version: snapshot.version });
});
get('export-toc').onclick = () => finishEdit(() => {
  if (inline) closeEditor();
  get('export-toc').disabled = true;
  get('toc-status').textContent = '';
  send({ type: 'exportContents', version: snapshot.version });
});
const themeValues = contributes.configuration.properties['folio.theme'].enum;

function rebuildThemePicker(select) {
  const showSamples = CSS.supports('appearance', 'base-select');
  const current = settings?.theme || select.value || 'auto';
  const button = select.querySelector(':scope > button');
  select.replaceChildren(...(button ? [button] : []));
  const groups = new Map();
  for (const value of themeValues) {
    const option = new Option(getThemeLabel(value), value);
    if (showSamples) {
      const sample = document.createElement('span');
      sample.className = 'theme-sample';
      sample.dataset.theme = value;
      sample.setAttribute('aria-hidden', 'true');
      option.prepend(sample);
    }
    if (value === 'auto') {
      select.append(option);
      continue;
    }
    const label = getThemeGroupLabel(value);
    if (!groups.has(label)) {
      const group = document.createElement('optgroup');
      group.label = label;
      groups.set(label, group);
      select.append(group);
    }
    groups.get(label).append(option);
  }
  select.value = current;
}

function refreshRenderedLocale() {
  for (const wrapper of content.querySelectorAll('.table-scroll')) {
    wrapper.setAttribute('aria-label', t('table.aria'));
    const table = wrapper.querySelector(':scope > table');
    const format = table?.dataset.tableFields ? 'JSON' : table?.dataset.tableSource?.toUpperCase();
    if (table?.dataset.sourcepos && !format) wrapper.setAttribute('aria-description', t('table.keyboardDesc'));
    const group = wrapper.querySelector(':scope > .table-actions');
    if (group) {
      group.setAttribute('aria-label', t('table.actionsAria'));
      const hint = group.querySelector(':scope > span');
      if (hint) hint.textContent = format ? t('table.hintCopyOnly') : t('table.hintFull');
      for (const button of group.querySelectorAll('button[data-table-action]')) {
        switch (button.dataset.tableAction) {
          case 'row': button.textContent = t('table.addRow'); break;
          case 'column': button.textContent = t('table.addColumn'); break;
          case 'source': button.textContent = format ? t('table.editFormat', { format }) : t('table.editWhole'); break;
        }
      }
    }
    const filter = wrapper.querySelector(':scope > input[type="search"]');
    if (filter) {
      filter.placeholder = t('table.filterPlaceholder');
      filter.setAttribute('aria-label', t('table.filterPlaceholder'));
    }
  }
  for (const marker of content.querySelectorAll('.task-marker[data-task-key]')) {
    const label = t(marker.dataset.taskKey);
    marker.title = label;
    marker.setAttribute('aria-label', label);
  }
}

function applyLocale(nextLocale) {
  setLocale(nextLocale);
  const activeLocale = getLocale();
  for (const btn of get('lang-switch').querySelectorAll('button[data-lang]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.lang === activeLocale));
  }
  applyStaticI18n();
  rebuildThemePicker(get('theme'));
  setEditorVisibility(!dock.hidden, !!draft?.conflict);
  if (latestRender) updateContents(latestRender.headings, latestRender.canExport);
  sections.refreshLocale();
  alerts.refreshLocale();
  disclosures.refreshLocale();
  emojiPicker.refreshLocale();
  refreshRenderedLocale();
  diffView.refreshLocale();
}

get('theme').onchange = () => send({ type: 'theme', value: get('theme').value });
for (const btn of get('lang-switch').querySelectorAll('button[data-lang]')) {
  btn.onclick = () => {
    const value = btn.dataset.lang;
    if (settings) settings.locale = value;
    applyLocale(value);
    send({ type: 'language', value });
  };
}
applyLocale(getLocale());
dockInput.addEventListener('beforeinput', event => {
  // Chromium 的编辑历史由同一页面内的文本框共享。
  if (inline && ['historyUndo', 'historyRedo'].includes(event.inputType)) event.preventDefault();
});
document.addEventListener('input', event => {
  if (event.target !== input) return;
  // 还原初始文字时一并还原 Markdown 换行标签和列表续行缩进。
  if (event.inputType === 'historyUndo' && input.value === draft?.origin?.value) {
    if (draft.cell) draft.cell = structuredClone(draft.origin);
    if (draft.prefixed) draft.prefixed = structuredClone(draft.origin);
  }
  hideGapActions();
  if (draft?.conflict) api.setState({ conflict: input.value });
  syncDraft();
});
document.addEventListener('compositionstart', e => { if (e.target === input) composing = true; });
document.addEventListener('compositionend', e => { if (e.target === input) { composing = false; syncDraft(); } });

function continueListItem(field) {
  const caret = field.selectionStart;
  if (!caret || caret !== field.selectionEnd) return false;
  const text = field.value;
  const start = text.lastIndexOf('\n', caret - 1) + 1;
  const left = text.slice(start, caret);
  const marker = /^([ \t]*)([-+*]|(\d{1,9})([.)]))([ \t]+)(?:\[[ xX~]\]([ \t]+))?/.exec(left);
  if (!marker) return false;
  const [prefix, indent, bullet, digits, delimiter, gap, taskGap] = marker;

  // 用 Markdown 语法树区分列表项和代码示例里的标记。
  const markerOffset = start + indent.length;
  const newline = text.indexOf('\n', caret);
  let node = fromMarkdown(newline < 0 ? text : text.slice(0, newline));
  while (node && !(node.type === 'listItem' && node.position.start.offset === markerOffset)) {
    node = node.children?.find(child => child.position.start.offset <= markerOffset && child.position.end.offset > markerOffset);
  }
  if (!node) return false;
  // 通过 Chromium 的编辑命令写入列表标记，使自动续行和普通输入共享撤销记录。
  if (left === prefix && (caret === text.length || text[caret] === '\n')) {
    field.setSelectionRange(start, caret);
    return document.execCommand('delete');
  }
  const next = digits ? String(Math.min(999999999, Number(digits) + 1)).padStart(digits.length, '0') + delimiter : bullet;
  const task = taskGap ? '[ ]' + taskGap : '';
  return document.execCommand('insertText', false, '\n' + indent + next + gap + task);
}

document.addEventListener('keydown', event => {
  if (event.isComposing || composing) return;
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  // 让输入框直接接收粘贴，保证紧随其后的保存可以等待图片写入。
  if (mod && key === 'v' && event.target === input) {
    event.stopPropagation();
    return;
  }
  if (key === 'escape' && diffView.active && event.target !== input) {
    event.preventDefault();
    diffView.close();
    return;
  }
  if (key === 'escape' && !gapActions.hidden) {
    if (gapActions.contains(event.target)) reader.focus({ preventScroll: true });
    hideGapActions();
    return;
  }
  if (event.target !== input) {
    if (event.target !== reader && event.target !== optimizeButton) return;
    if (!mod || !['z','y'].includes(key)) return;
    event.preventDefault();
    event.stopPropagation();
    send({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
    return;
  }
  if ((draft?.list || draft?.newItem) && key === 'backspace' && input.value === '') {
    if (mod || event.altKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (draft.newItem) return finishEdit();
    removeListBlock('emptyItem');
    return;
  }
  if (draft?.wholeBlock && key === 'enter' && !mod) {
    if (draft.listBlock && !event.shiftKey && continueListItem(input)) event.preventDefault();
    return;
  }
  if (inline && mod && event.shiftKey && key === 'enter' && !draft.spacing && !draft.block) {
    const block = inline.closest('#content > *');
    if (block && insertionOffsets.has(block.previousElementSibling)) {
      event.preventDefault();
      event.stopPropagation();
      insertBlock(block.previousElementSibling);
      return;
    }
  }
  if (inline instanceof HTMLTextAreaElement && event.shiftKey && !mod && key === 'enter') return;
  if (key === 'escape' || ((mod || inline) && key === 'enter')) {
    event.preventDefault();
    finishEdit();
    return;
  }
  if (!mod || !['s','z','y'].includes(key)) return;
  event.stopPropagation();
  // 在 Webview 转发快捷键之前保留 textarea 的原生撤销和重做。
  if (inline && key !== 's') return;
  if (draft.conflict) return;
  event.preventDefault();
  const type = key === 's' ? 'save' : key === 'y' || event.shiftKey ? 'redo' : 'undo';
  finishEdit(() => send({ type }));
});
new MutationObserver(() => {
  if (settings?.theme === 'auto') {
    refreshDiagramTheme(content);
    diffView.refreshTheme();
  }
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

send({ type: 'ready' });
