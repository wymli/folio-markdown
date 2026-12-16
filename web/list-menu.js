/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 定位 Markdown 列表项并展示同级新增与删除菜单。
 */
import { bindActionHandle, showActionMenu } from './action-menu.js';

export function getRemoveItemLabel(item) {
  return item.querySelector('ul,ol') ? '删除此项及子项' : '删除此项';
}

function findListItem(event) {
  let target = event.target;
  if (target.closest('table,button,textarea')) return;
  // 鼠标经过缩进和列表标记时，按同一高度的正文确定目标项。
  if (target.matches('ul,ol') && target.firstElementChild) {
    const left = target.firstElementChild.getBoundingClientRect().left;
    target = document.elementFromPoint(left + 1, event.clientY);
  }
  const item = target?.closest('li');
  if (!item?.dataset.sourcepos || !item.parentElement.matches(':is(ul,ol)[data-sourcepos]')) return;
  return item;
}

export function bindListMenu(content, canEdit, editList) {
  const reader = content.parentElement;
  const handle = document.getElementById('list-handle');
  let current;
  let menu;

  function setItem(item) {
    if (current === item) return;
    current?.classList.remove('list-handle-target');
    current = item;
    handle.hidden = !item;
    if (!item) return;
    item.classList.add('list-handle-target');
    const list = item.parentElement;
    handle.style.setProperty('--marker-space', list.style.getPropertyValue('--marker-space'));
    const index = Array.prototype.indexOf.call(list.children, item);
    handle.title = '第 ' + (index + 1) + ' 项操作';
    handle.setAttribute('aria-label', handle.title);
  }

  function dismissMenu() {
    if (menu?.matches(':popover-open')) menu.hidePopover();
    menu = undefined;
    setItem();
  }

  bindActionHandle(handle, () => menu, event => {
    const item = current;
    if (!item || !canEdit()) return dismissMenu();
    const list = item.parentElement;
    menu = showActionMenu({
      kind: 'list', trigger: handle, title: handle.title, pointerOpen: event.detail > 0,
      actions: [
        { label: '上方新增', run: () => editList(item, 'above') },
        { label: '下方新增', run: () => editList(item, 'below') },
        { label: getRemoveItemLabel(item), getRemovalTargets: () => [item], run: () => editList(item, 'item') },
        { label: '删除本级列表', getRemovalTargets: () => [list], run: () => editList(item, 'list') },
      ],
    });
    menu.addEventListener('toggle', event => {
      if (event.newState !== 'closed' || menu !== event.target) return;
      menu = undefined;
      if (!handle.matches(':hover,:focus') && !item.matches(':hover')) setItem();
    });
  });
  reader.addEventListener('pointermove', event => {
    if (menu?.matches(':popover-open') || handle.contains(event.target)) return;
    if (event.buttons || event.pointerType === 'touch' || !canEdit()) return setItem();
    setItem(findListItem(event));
  });
  reader.addEventListener('pointerleave', () => {
    if (!menu?.matches(':popover-open') && !handle.matches(':focus-visible')) setItem();
  });
  reader.addEventListener('scroll', dismissMenu);
  window.addEventListener('blur', dismissMenu);
  return dismissMenu;
}
