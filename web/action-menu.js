/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 管理行首操作菜单的定位、键盘导航和删除范围预览。
 */
function bindMenuKeys(group) {
  if ('focusGroup' in HTMLElement.prototype) return;
  group.setAttribute('role', 'menu');
  for (const item of group.querySelectorAll('button')) item.setAttribute('role', 'menuitem');
  const items = [...group.querySelectorAll('button:enabled')];
  group.onkeydown = event => {
    const current = items.indexOf(event.target);
    let next;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      case 'ArrowUp': next = (current + items.length - 1) % items.length; break;
      case 'ArrowDown': next = (current + 1) % items.length; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };
}

export function bindActionHandle(handle, getMenu, openMenu) {
  // Popover 会在 click 之前自动关闭，按下时记录状态，保证再次点击只收起菜单。
  let pressedOpen;
  handle.onpointerdown = () => { pressedOpen = getMenu()?.matches(':popover-open'); };
  handle.onmousedown = event => event.preventDefault();
  handle.onclick = event => {
    const menu = getMenu();
    if (menu?.matches(':popover-open')) return menu.hidePopover();
    if (event.detail && pressedOpen) return;
    openMenu(event);
  };
  handle.onkeydown = event => {
    const menu = getMenu();
    if (event.key === 'Tab' && menu?.matches(':popover-open')) menu.hidePopover();
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    if (!menu?.matches(':popover-open')) return handle.click();
    menu.querySelector('button:enabled').focus({ preventScroll: true });
  };
}

export function showActionMenu({ kind, trigger, title, actions, pointerOpen, anchor = trigger, label = title, restoreFocus }) {
  const menu = document.createElement('div');
  const group = document.createElement('div');
  const heading = document.createElement('div');
  menu.id = kind + '-menu-' + crypto.randomUUID();
  menu.className = 'action-menu ' + kind + '-menu';
  menu.popover = 'auto';
  group.setAttribute('focusgroup', 'menu nomemory');
  group.setAttribute('aria-label', label);
  heading.textContent = title;
  menu.append(heading, group);
  const separator = document.createElement('hr');
  separator.setAttribute('aria-hidden', 'true');
  const targetClass = kind + '-remove-target';
  let preview = [];
  function setPreview(targets = []) {
    for (const target of preview) target.classList.remove(targetClass);
    preview = targets;
    for (const target of preview) target.classList.add(targetClass);
  }
  for (const { label, disabled, getRemovalTargets, run } of actions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(label);
    button.disabled = !!disabled;
    if (getRemovalTargets) {
      if (!separator.parentNode) group.append(separator);
      button.dataset.remove = '';
    }
    button.onfocus = () => setPreview(getRemovalTargets?.());
    button.onclick = () => {
      menu.hidePopover();
      run();
    };
    group.append(button);
  }
  bindMenuKeys(group);
  group.onpointermove = event => {
    event.target.closest('button:enabled')?.focus({ preventScroll: true });
  };
  menu.onkeydown = event => {
    if (!['Escape', 'Tab'].includes(event.key)) return;
    event.stopPropagation();
    if (event.key === 'Escape') event.preventDefault();
    menu.hidePopover();
    if (restoreFocus) return restoreFocus();
    trigger.focus({ preventScroll: true });
  };
  menu.onbeforetoggle = event => {
    if (anchor === trigger) trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
    if (event.newState === 'closed') setPreview();
  };
  menu.ontoggle = event => {
    if (event.newState === 'open') return;
    if (anchor !== trigger) anchor.remove();
    menu.remove();
  };
  anchor.style.anchorName = '--' + menu.id;
  menu.style.positionAnchor = '--' + menu.id;
  document.body.append(menu);
  menu.showPopover({ source: anchor });
  const initial = pointerOpen ? trigger : group.querySelector('button:enabled');
  initial.focus({ preventScroll: true });
  return menu;
}
