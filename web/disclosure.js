/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 处理预览选区工具栏（行内格式化、复制、多块编辑）以及折叠块的原位创建、编辑与解除。
 */
import disclosure from '../src/disclosure.cjs';
import inlineFormat from '../src/inline-format.cjs';
import textTools from '../src/text.cjs';
import tableTools from '../src/table.cjs';
import { t } from './i18n.js';

const { parseDetails, formatDetails, getSelectionRange } = disclosure;
const { resolveInlineSelection, toggleInlineFormat } = inlineFormat;
const { rebaseRange } = textTools;
const { getBlockSpacing } = tableTools;

const INLINE_CONTAINER_SELECTOR = 'td[data-sourcepos], th[data-sourcepos], [data-list-offsets][data-sourcepos], [data-alert-offsets][data-sourcepos], p[data-sourcepos], h1[data-sourcepos], h2[data-sourcepos], h3[data-sourcepos], h4[data-sourcepos], h5[data-sourcepos], h6[data-sourcepos]';
const NON_FORMATTABLE_SELECTOR = 'pre, .katex, figure.diagram, .table-actions, .details-actions, .task-marker, table[data-table-fields], table[data-table-source], summary';
const IGNORED_TEXT_SELECTOR = 'a.anchor, .fold-heading, .alert-switch, .details-actions, .table-actions, button, input, svg';

function findInlineContainer(range, content) {
  const ancestor = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
    ? range.commonAncestorContainer
    : range.commonAncestorContainer.parentElement;
  if (!ancestor || !content.contains(ancestor)) return null;
  if (ancestor.closest(NON_FORMATTABLE_SELECTOR)) return null;
  const container = ancestor.closest(INLINE_CONTAINER_SELECTOR);
  if (!container || !content.contains(container)) return null;
  if (container.closest(NON_FORMATTABLE_SELECTOR)) return null;
  return container;
}

function measureVisibleRange(container, range) {
  let text = '';
  let start = -1;
  let end = -1;

  function checkPoint(node, offset) {
    if (node === range.startContainer && offset === range.startOffset) start = text.length;
    if (node === range.endContainer && offset === range.endOffset) end = text.length;
  }

  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node === range.startContainer) start = text.length + range.startOffset;
      if (node === range.endContainer) end = text.length + range.endOffset;
      text += node.data;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node !== container && node.matches(IGNORED_TEXT_SELECTOR)) return;
    if (node.tagName === 'BR') {
      text += '\n';
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) {
      checkPoint(node, i);
      walk(children[i]);
    }
    checkPoint(node, children.length);
  }

  walk(container);
  if (start < 0 || end < 0 || end <= start) return null;
  return { text, start, end };
}

export function bindDisclosures(content, get, editor) {
  const reader = content.parentElement;
  const actions = get('selection-actions');
  const formatGroup = get('format-actions');
  const separator = get('selection-separator');
  const formatButtons = Array.from(formatGroup.querySelectorAll('button[data-format]'));
  const copy = get('copy-selection');
  const edit = get('edit-selection');
  const tools = [...formatButtons, copy, edit];
  const nativeFocus = 'focusGroup' in HTMLElement.prototype;
  const form = get('details-editor');
  const title = get('details-title');
  const body = get('details-body');
  let selected;
  let draft;
  let dragging = false;
  let frame;

  function hideSelection() {
    actions.hidden = true;
    selected = undefined;
  }

  function setActiveTool(active) {
    for (const tool of tools) tool.tabIndex = tool === active ? 0 : -1;
  }

  function getSelectionBlocks(range) {
    const blocks = [];
    for (const block of content.children) {
      if (!range.intersectsNode(block)) continue;
      if (block.hidden || !editor.canWrap(block)) return [];
      blocks.push(block);
    }
    return blocks;
  }

  function resolveInlineFormatState(range) {
    const container = findInlineContainer(range, content);
    if (!container) return null;
    const inlineTarget = editor.getInlineTarget(container);
    if (!inlineTarget) return null;
    const visible = measureVisibleRange(container, range);
    if (!visible) return null;
    const selection = resolveInlineSelection(inlineTarget.value, visible.text, visible.start, visible.end);
    if (!selection) return null;
    return { target: inlineTarget, selection };
  }

  function syncFormatButtons(inline) {
    formatGroup.hidden = !inline;
    separator.hidden = !inline;
    if (!inline) return;
    for (const button of formatButtons) {
      const id = button.dataset.format;
      const pressed = Boolean(inline.selection.activeSpans[id]);
      const enabled = Boolean(inline.selection.enabledFormats[id]);
      button.setAttribute('aria-pressed', String(pressed));
      if (enabled) button.removeAttribute('aria-disabled');
      else button.setAttribute('aria-disabled', 'true');
    }
  }

  function showSelection() {
    frame = undefined;
    const selection = window.getSelection();
    if (dragging || selection.isCollapsed || draft || !editor.canEdit()) return hideSelection();
    if (!content.contains(selection.anchorNode) || !content.contains(selection.focusNode)) return hideSelection();
    const range = selection.getRangeAt(0);
    const text = selection.toString();
    if (!text.trim()) return hideSelection();
    const blocks = getSelectionBlocks(range);
    const source = editor.getText();
    const span = blocks.length && getSelectionRange(source, editor.position(blocks[0]), editor.position(blocks.at(-1)));
    const inline = resolveInlineFormatState(range);
    selected = { blocks, range: span, text, source, inline };
    syncFormatButtons(inline);
    edit.hidden = !span || blocks.length < 2;
    const visibleTools = tools.filter(tool => !tool.hidden && !tool.closest('[hidden]'));
    if (!nativeFocus && actions.hidden && visibleTools.length) setActiveTool(visibleTools[0]);
    editor.hideControls();
    actions.hidden = false;
    const rect = range.getBoundingClientRect();
    const bounds = reader.getBoundingClientRect();
    const { width, height } = actions.getBoundingClientRect();
    const left = Math.min(rect.left + (rect.width - width) / 2, bounds.right - width - 8);
    const above = rect.top - height - 6;
    const below = Math.min(rect.bottom + 6, bounds.bottom - height - 6);
    actions.style.left = Math.max(bounds.left + 6, left) + 'px';
    actions.style.top = (above >= bounds.top ? above : below) + 'px';
  }

  function scheduleSelection() {
    if (!frame) frame = requestAnimationFrame(showSelection);
  }

  function applyInlineFormat(formatId) {
    if (!selected?.inline || !editor.canEdit() || selected.source !== editor.getText()) return hideSelection();
    const { target, selection } = selected.inline;
    const result = toggleInlineFormat(target.value, selection, formatId);
    if (!result) return;
    const editChange = target.buildChange(result);
    if (!editChange) return;
    hideSelection();
    window.getSelection().removeAllRanges();
    editor.apply(editChange, editChange.text);
  }

  function openForm(change, before) {
    if (!editor.canEdit() || change.source !== editor.getText()) return;
    editor.start();
    hideSelection();
    window.getSelection().removeAllRanges();
    draft = change;
    title.value = change.label || '';
    body.hidden = !!change.blocks;
    body.value = change.parts?.body || '';
    for (const block of change.blocks || []) block.classList.add('wrap-preview');
    if (change.target) change.target.hidden = true;
    content.insertBefore(form, before);
    form.hidden = false;
    title.focus({ preventScroll: true });
    if (change.blocks && change.label) title.select();
    form.scrollIntoView({ block: 'nearest' });
  }

  function closeForm() {
    if (!draft) return;
    for (const block of draft.blocks || []) block.classList.remove('wrap-preview');
    if (draft.target) draft.target.hidden = false;
    draft = undefined;
    form.hidden = true;
    reader.append(form);
    reader.focus({ preventScroll: true });
  }

  function cancelForm() {
    closeForm();
    editor.resume();
  }

  function submitForm(event) {
    event.preventDefault();
    if (!draft || !title.value.trim()) return title.focus();
    const { source, range, parts, label, blocks } = draft;
    const current = editor.getText();
    const rebased = rebaseRange(range, source, current);
    if (!rebased) return editor.warn(t('details.changedWarn'));
    const value = blocks ? source.slice(range.start, range.end) : body.value;
    const summary = parts && title.value === label ? null : title.value;
    let text = formatDetails(summary, value, parts);
    if (!parts) {
      const context = current.slice(0, rebased.start) + current.slice(rebased.end);
      const spacing = getBlockSpacing(context, rebased.start);
      text = spacing.prefix + text + spacing.suffix;
    }
    closeForm();
    editor.apply(rebased, text);
  }

  function manageDetails(target, remove) {
    if (!editor.canEdit()) return;
    const source = editor.getText();
    const position = editor.position(target);
    const range = getSelectionRange(source, position, position);
    const parts = range && parseDetails(source.slice(range.start, range.end));
    if (!parts) return editor.warn(t('details.locateWarn'));
    if (remove) return editor.apply(range, parts.body);
    const summary = target.querySelector(':scope > summary').cloneNode(true);
    summary.querySelector('.details-actions')?.remove();
    openForm({ target, source, range, parts, label: summary.textContent.trim() }, target);
  }

  function decorateDetails() {
    for (const target of content.querySelectorAll(':scope > details[data-block-sourcepos]')) {
      const summary = target.querySelector(':scope > summary');
      if (!summary || summary.querySelector('.details-actions')) continue;
      const buttons = document.createElement('span');
      buttons.className = 'details-actions';
      for (const [key, remove] of [['details.edit', false], ['details.unwrap', true]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.detailsAction = remove ? 'unwrap' : 'edit';
        button.textContent = t(key);
        button.setAttribute('aria-label', remove ? t(key) : t('details.editAria'));
        button.onclick = event => {
          event.preventDefault();
          manageDetails(target, remove);
        };
        buttons.append(button);
      }
      summary.prepend(buttons);
    }
  }

  content.addEventListener('pointerdown', event => {
    if (event.button === 0) dragging = true;
  });
  document.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false;
    scheduleSelection();
  });
  document.addEventListener('pointercancel', () => { dragging = false; });
  document.addEventListener('selectionchange', () => {
    if (!dragging && !actions.matches(':focus-within')) scheduleSelection();
  });
  reader.addEventListener('scroll', hideSelection, true);
  window.addEventListener('resize', hideSelection);
  actions.onmousedown = event => event.preventDefault();
  if (!nativeFocus) {
    actions.addEventListener('focusin', event => {
      if (tools.includes(event.target)) setActiveTool(event.target);
    });
    actions.onkeydown = event => {
      const visible = tools.filter(tool => !tool.hidden && !tool.closest('[hidden]'));
      let index = visible.indexOf(event.target);
      if (index < 0 || !visible.length) return;
      const rtl = getComputedStyle(actions).direction === 'rtl';
      switch (event.key) {
        case 'Home': index = 0; break;
        case 'End': index = visible.length - 1; break;
        case 'ArrowLeft': index += rtl ? 1 : -1; break;
        case 'ArrowRight': index += rtl ? -1 : 1; break;
        default: return;
      }
      event.preventDefault();
      visible[(index + visible.length) % visible.length].focus();
    };
  }
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.key !== 'Escape') return;
    if (!draft && actions.hidden) return;
    event.preventDefault();
    if (draft) return cancelForm();
    hideSelection();
    window.getSelection().removeAllRanges();
    reader.focus({ preventScroll: true });
  });
  for (const button of formatButtons) {
    button.onclick = () => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      applyInlineFormat(button.dataset.format);
    };
  }
  copy.onclick = () => {
    if (!selected) return;
    editor.copy(selected.text, actions.getBoundingClientRect());
    hideSelection();
    window.getSelection().removeAllRanges();
    reader.focus({ preventScroll: true });
  };
  edit.onclick = () => {
    if (!selected?.range || !editor.canEdit() || selected.source !== editor.getText()) return hideSelection();
    const { blocks, range } = selected;
    hideSelection();
    window.getSelection().removeAllRanges();
    editor.editSelection(blocks, range);
  };
  form.onsubmit = submitForm;
  title.onkeydown = event => {
    if (event.isComposing || event.key !== 'Enter') return;
    event.preventDefault();
    form.requestSubmit();
  };
  body.onkeydown = event => {
    if (event.isComposing || event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    form.requestSubmit();
  };
  get('cancel-details').onclick = cancelForm;

  return {
    wrapBlocks(blocks, range, label) {
      openForm({ source: editor.getText(), blocks, range, label }, blocks[0]);
    },
    get editing() { return !!draft; },
    get selecting() { return !!selected; },
    refresh() { hideSelection(); decorateDetails(); },
    refreshLocale() {
      for (const button of content.querySelectorAll('.details-actions button')) {
        const unwrap = button.dataset.detailsAction === 'unwrap';
        const key = unwrap ? 'details.unwrap' : 'details.edit';
        button.textContent = t(key);
        button.setAttribute('aria-label', unwrap ? t(key) : t('details.editAria'));
      }
    },
    insert(after, range) {
      openForm({ source: editor.getText(), range }, after ? after.nextElementSibling : content.firstElementChild);
    },
  };
}
