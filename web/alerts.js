/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 为提示块和类型菜单绘制图标，共用插入与切换操作。
 */
import alertTools from '../src/alert.cjs';
import { bindActionHandle, showActionMenu } from './action-menu.js';
import { t } from './i18n.js';

const { alertTypes } = alertTools;
const icons = {
  note: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6 M12 7.2v.2',
  tip: 'M9 16c0-3-4-3.4-4-8a7 7 0 0 1 14 0c0 4.6-4 5-4 8H9Z M9 19h6 M11 22h2',
  important: 'M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3Z M12 7v4 M12 14v.2',
  caution: 'M8 2h8l6 6v8l-6 6H8l-6-6V8Z M12 7v6 M12 16.5v.2',
  warning: 'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z M12 9v4.5 M12 17v.2',
};

function createAlertIcon(type) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('alert-icon');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', icons[type]);
  svg.append(path);
  return svg;
}

function createMenuLabel(type) {
  const { title } = alertTypes[type];
  const label = t('alert.' + type);
  const option = document.createElement('span');
  option.className = 'alert-option markdown-alert-' + type;
  if (label && label.toLowerCase() !== title.toLowerCase()) {
    const detail = document.createElement('span');
    detail.textContent = label;
    option.append(createAlertIcon(type), title, detail);
  } else {
    option.append(createAlertIcon(type), title);
  }
  return option;
}

export function createAlertDraft(type, input) {
  const block = document.createElement('div');
  block.className = 'markdown-alert markdown-alert-' + type;
  const title = document.createElement('p');
  title.className = 'markdown-alert-title';
  title.append(createAlertIcon(type), alertTypes[type].title);
  input.placeholder = t('alert.placeholder');
  block.append(title, input);
  return block;
}

export function bindAlerts(content, insertButton, editor) {
  let menu;

  function dismissMenu() {
    if (menu?.matches(':popover-open')) menu.hidePopover();
    menu = undefined;
  }

  function bindPicker(trigger, choose, current) {
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    bindActionHandle(trigger, () => menu, () => {
      if (!editor.canEdit()) return;
      const actions = Object.keys(alertTypes).map(type => ({
        label: createMenuLabel(type),
        disabled: type === current,
        run: () => choose(type),
      }));
      menu = showActionMenu({
        kind: 'alert', trigger, actions,
        title: current ? t('alert.switchTitle') : t('alert.insertTitle'),
      });
    });
  }

  function decorateAlerts() {
    const titles = content.querySelectorAll('.markdown-alert[data-sourcepos] > .markdown-alert-title');
    for (const title of titles) {
      if (title.querySelector('.alert-icon')) continue;
      const block = title.parentElement;
      const type = Object.keys(alertTypes).find(key => block.classList.contains('markdown-alert-' + key));
      if (!type) continue;
      title.prepend(createAlertIcon(type));
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'alert-switch';
      trigger.dataset.alertType = type;
      trigger.textContent = t('alert.switchButton');
      trigger.title = t('alert.currentType', { type: alertTypes[type].title });
      bindPicker(trigger, next => editor.change(block, next), type);
      title.before(trigger);
    }
  }

  function refreshLocale() {
    for (const trigger of content.querySelectorAll('.alert-switch')) {
      const type = trigger.dataset.alertType;
      trigger.textContent = t('alert.switchButton');
      if (type && alertTypes[type]) trigger.title = t('alert.currentType', { type: alertTypes[type].title });
    }
  }

  bindPicker(insertButton, editor.insert);
  content.parentElement.addEventListener('scroll', dismissMenu);
  window.addEventListener('blur', dismissMenu);
  return {
    decorate: decorateAlerts,
    dismiss: dismissMenu,
    refreshLocale,
    get inserting() { return insertButton.getAttribute('aria-expanded') === 'true'; },
  };
}
