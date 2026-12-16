/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 在 Markdown 图片附近显示复制与删除选项。
 */
import { t } from './i18n.js';

async function getImagePng(src) {
  const response = await fetch(src);
  if (!response.ok) throw new Error(t('image.readFailed'));
  const blob = await response.blob();
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    return await canvas.convertToBlob({ type: 'image/png' });
  } finally {
    bitmap.close();
  }
}

export function bindImageActions(content, get, { canManage, showStatus, remove, copyReference }) {
  const reader = get('reader');
  const actions = get('image-actions');
  const options = get('image-options');
  const copy = get('copy-image');
  const trigger = get('delete-image');
  const reference = get('remove-reference');
  const file = get('remove-image');
  let image;
  let copyPixels;

  function hideActions() {
    if (options.matches(':popover-open')) options.hidePopover();
    actions.hidden = true;
    image = undefined;
  }

  function showActions(target) {
    if (image === target || options.matches(':popover-open')) return;
    image = target;
    const src = image.dataset.originalSrc;
    const local = src && !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(src);
    const asset = local && /(?:^|\/)assets\//.test(src);
    file.disabled = !canManage() || !asset;
    file.title = file.disabled ? t('image.removeFileDisabled') : t('image.removeFileHint');
    copyPixels = local && image.naturalWidth && navigator.clipboard?.write && window.ClipboardItem;
    copy.textContent = copyPixels ? t('image.copy') : t('image.copyRef');
    copy.setAttribute('aria-label', copyPixels ? t('image.copyAria') : t('image.copyRefAria'));
    actions.hidden = false;
    const box = image.getBoundingClientRect();
    const bounds = reader.getBoundingClientRect();
    const inset = box.height >= 60 && box.width > actions.offsetWidth + 12 ? 6 : 0;
    const x = Math.min(box.right - inset, bounds.right - 14) - actions.offsetWidth;
    const y = inset ? box.top + inset : box.top - actions.offsetHeight + 1;
    actions.style.left = Math.max(bounds.left + 2, x) + 'px';
    actions.style.top = Math.max(bounds.top + 2, y) + 'px';
  }

  content.addEventListener('pointerover', event => {
    if (event.target.matches('img[data-sourcepos]')) showActions(event.target);
  });
  content.addEventListener('focusin', event => {
    if (event.target.matches('img[data-sourcepos]')) showActions(event.target);
  });
  content.addEventListener('keydown', event => {
    if (!event.target.matches('img[data-sourcepos]') || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    showActions(event.target);
    copy.focus({ preventScroll: true });
  });
  document.addEventListener('pointermove', event => {
    if (!image || image === event.target || actions.contains(event.target)) return;
    if (options.matches(':popover-open') || actions.matches(':has(:focus-visible)')) return;
    hideActions();
  });
  document.addEventListener('focusin', event => {
    if (image && image !== event.target && !actions.contains(event.target)) hideActions();
  });
  reader.addEventListener('scroll', hideActions, true);
  window.addEventListener('resize', hideActions);
  actions.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !options.matches(':popover-open')) {
      image?.focus({ preventScroll: true });
      hideActions();
    }
    if (event.key === 'ArrowDown' && event.target === trigger) {
      event.preventDefault();
      options.showPopover();
      reference.focus({ preventScroll: true });
    }
  });
  options.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = ['ArrowDown', 'End'].includes(event.key) && !file.disabled ? file : reference;
    next.focus({ preventScroll: true });
  });

  copy.onclick = async () => {
    const position = image?.dataset.sourcepos;
    if (!position) return;
    if (!copyPixels) return copyReference(position);
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': getImagePng(image.src) })]);
      showStatus(t('image.copied'));
    } catch {
      copyReference(position);
    }
  };
  for (const button of [reference, file]) {
    button.onclick = () => {
      const position = image?.dataset.sourcepos;
      hideActions();
      if (position) remove(position, button === file);
    };
  }
  return hideActions;
}
