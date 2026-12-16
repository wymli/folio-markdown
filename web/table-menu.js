/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 管理 Markdown 表格的行列菜单和键盘导航。
 */
import { bindActionHandle, showActionMenu } from './action-menu.js';
import { t } from './i18n.js';

const handleOffset = 28;
const commands = [
  { key: 'table.insertRowAbove', axis: 'row', offset: 0 },
  { key: 'table.insertRowBelow', axis: 'row', offset: 1 },
  { key: 'table.insertColLeft', axis: 'column', offset: 0 },
  { key: 'table.insertColRight', axis: 'column', offset: 1 },
  { key: 'table.deleteRow', axis: 'row', offset: 0, remove: true },
  { key: 'table.deleteCol', axis: 'column', offset: 0, remove: true },
];

function getTableCell(target) {
  if (target.closest('textarea,input,button,select')) return;
  const cell = target.closest('td,th');
  const table = cell?.closest('table');
  if (!table?.dataset.sourcepos || table.dataset.tableFields || table.dataset.tableSource) return;
  return cell;
}

function focusTableCell(cell) {
  if (!cell || cell === document.activeElement) return;
  cell.tabIndex = -1;
  cell.addEventListener('blur', () => cell.removeAttribute('tabindex'), { once: true });
  cell.focus();
}

function createCellAnchor(cell, event) {
  const anchor = document.createElement('span');
  const rect = cell.getBoundingClientRect();
  anchor.className = 'table-menu-anchor';
  anchor.style.left = (event?.clientX ?? rect.left) + 'px';
  anchor.style.top = (event?.clientY ?? rect.bottom) + 'px';
  document.body.append(anchor);
  return anchor;
}

function showTableMenu(cell, trigger, event, editTable) {
  const table = cell.closest('table');
  const row = cell.parentElement.rowIndex;
  const column = cell.cellIndex;
  const scope = trigger.dataset.axis;
  const rowLabel = row ? t('table.rowIndex', { index: row }) : t('table.header');
  const title = scope ? trigger.title : rowLabel + ' · ' + t('table.colIndex', { index: column + 1 });
  const anchor = scope ? trigger : createCellAnchor(cell, event);
  const removalTargets = {
    row: () => [...table.rows[row].cells],
    column: () => Array.from(table.rows, line => line.cells[column]),
  };
  const actions = [];
  for (const { key, axis, offset, remove } of commands) {
    if (scope && scope !== axis) continue;
    const index = (axis === 'row' ? row : column) + offset;
    const disabled = axis === 'row' ? index === 0 : remove && table.rows[0].cells.length === 1;
    actions.push({
      label: t(key), disabled, getRemovalTargets: remove ? removalTargets[axis] : undefined,
      run: () => editTable(table, { axis, index, remove, column }),
    });
  }
  const menu = showActionMenu({
    kind: 'table', trigger, title, actions, anchor, label: scope ? title : t('table.cellMenuAria', { title }),
    pointerOpen: scope && event.detail > 0,
    restoreFocus: !event && cell.matches(':focus') ? () => focusTableCell(cell) : undefined,
  });
  if (!scope) {
    cell.classList.add('table-menu-target');
    menu.addEventListener('beforetoggle', () => cell.classList.remove('table-menu-target'), { once: true });
  }
  return menu;
}

export function bindTableMenu(content, withCurrentTable, editTable) {
  const reader = content.parentElement;
  const handle = document.getElementById('table-handle');
  let handleTarget;
  let menu;

  function setHandle(cell) {
    const target = cell?.closest('th,tr');
    if (target === handleTarget) return;
    handleTarget?.classList.remove('table-handle-target');
    handleTarget = target;
    handle.hidden = !target;
    if (!target) return;
    const isRow = target.matches('tr');
    handle.dataset.axis = isRow ? 'row' : 'column';
    handle.title = isRow
      ? t('table.rowMenuTitle', { index: target.rowIndex })
      : t('table.colMenuTitle', { index: target.cellIndex + 1 });
    handle.setAttribute('aria-label', handle.title);
    target.classList.add('table-handle-target');
  }

  function dismissMenu() {
    setHandle();
    if (menu?.matches(':popover-open')) menu.hidePopover();
    menu = undefined;
  }

  function openMenu(cell, event) {
    const fromHandle = event?.currentTarget === handle;
    const row = cell.parentElement.rowIndex;
    const column = cell.cellIndex;
    if (!fromHandle) dismissMenu();
    // 单元格提交后表格可能重新渲染，按行列坐标定位到当前节点。
    withCurrentTable(cell.closest('table'), table => {
      const target = table.rows[row]?.cells[column];
      if (!target) return;
      if (fromHandle) setHandle(target);
      const trigger = fromHandle ? handle : table.closest('.table-scroll');
      menu = showTableMenu(target, trigger, event, editTable);
      menu.addEventListener('toggle', event => {
        if (event.newState !== 'closed' || menu !== event.target) return;
        menu = undefined;
        if (fromHandle && !handle.matches(':hover,:focus') && !target.parentElement?.matches(':hover')) setHandle();
      });
    });
  }

  reader.addEventListener('pointermove', event => {
    if (menu?.matches(':popover-open') || handle.contains(event.target)) return;
    if (event.buttons || event.pointerType === 'touch') return setHandle();
    if (event.target !== content) return setHandle(getTableCell(event.target));
    // 左侧留白与相邻数据行共享悬停区域，方便沿表格边缘上下移动。
    const edge = document.elementFromPoint(event.clientX + handleOffset, event.clientY);
    setHandle(edge?.closest('td') ? getTableCell(edge) : undefined);
  });
  reader.addEventListener('pointerleave', () => {
    if (!menu?.matches(':popover-open') && !handle.matches(':focus-visible')) setHandle();
  });
  bindActionHandle(handle, () => menu, event => {
    if (!handleTarget) return;
    const cell = handleTarget.cells?.[0] || handleTarget;
    openMenu(cell, event);
  });

  content.addEventListener('contextmenu', event => {
    const cell = getTableCell(event.target);
    if (!cell) return;
    event.preventDefault();
    if (event.button !== 2) openMenu(cell);
  });
  // 在右键释放后展示菜单，避免同一次点击触发 Popover 的外部点击关闭。
  content.addEventListener('pointerup', event => {
    if (event.button !== 2) return;
    const cell = getTableCell(event.target);
    if (cell) openMenu(cell, event);
  });
  content.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    if (event.target.matches('.table-scroll') && event.key === 'Enter') {
      const first = event.target.querySelector(':scope > table > thead > tr > th');
      if (!first || !getTableCell(first)) return;
      event.preventDefault();
      setHandle();
      return focusTableCell(first);
    }
    const cell = getTableCell(event.target);
    if (cell !== event.target) return;
    const table = cell.closest('table');
    let row = cell.parentElement.rowIndex;
    let column = cell.cellIndex;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        return table.closest('.table-scroll').focus({ preventScroll: true });
      case 'Enter': case ' ':
        event.preventDefault();
        return openMenu(cell);
      case 'ArrowUp': row--; break;
      case 'ArrowDown': row++; break;
      case 'ArrowLeft': column--; break;
      case 'ArrowRight': column++; break;
      default: return;
    }
    const next = table.rows[row]?.cells[column];
    if (!next) return;
    event.preventDefault();
    focusTableCell(next);
  });
  reader.addEventListener('scroll', event => {
    if (menu && event.target !== menu) dismissMenu();
  }, true);
  window.addEventListener('blur', dismissMenu);
  return dismissMenu;
}
