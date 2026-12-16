/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 控制预览与编辑面板的方向和分隔线位置。
 */
import { t } from './i18n.js';

const layouts = {
  stacked: { axis: 'clientY', size: 'height', orientation: 'horizontal', previous: 'ArrowUp', next: 'ArrowDown', minPreview: 90, minEditor: 110, initial: 68 },
  sideBySide: { axis: 'clientX', size: 'width', orientation: 'vertical', previous: 'ArrowLeft', next: 'ArrowRight', minPreview: 160, minEditor: 210, initial: 50 },
};

export function bindSplitView(panes, savePreference) {
  const divider = panes.querySelector('#divider');
  const select = panes.querySelector('#split-layout');
  const header = panes.querySelector('.dock-head');
  const shares = {};
  let drag;

  function measureSplit() {
    const layout = layouts[select.value];
    const size = panes.getBoundingClientRect()[layout.size] - divider.getBoundingClientRect()[layout.size];
    const min = Math.min(45, Math.ceil(100 * layout.minPreview / Math.max(1, size)));
    const max = 100 - Math.min(45, Math.ceil(100 * layout.minEditor / Math.max(1, size)));
    return { size, min, max };
  }

  function applyShare(requested = shares[select.value] ?? layouts[select.value].initial) {
    const { min, max } = measureSplit();
    const value = Math.max(min, Math.min(max, requested));
    panes.style.setProperty('--preview-share', value);
    divider.setAttribute('aria-valuemin', min);
    divider.setAttribute('aria-valuemax', max);
    divider.setAttribute('aria-valuenow', Math.round(value));
    divider.setAttribute('aria-valuetext', t('split.previewShare', { percent: Math.round(value) }));
    return value;
  }

  function applyLayout() {
    panes.dataset.layout = select.value;
    divider.setAttribute('aria-orientation', layouts[select.value].orientation);
    applyShare();
  }

  function saveShare(value) {
    shares[select.value] = value;
    savePreference(select.value, value);
  }

  select.addEventListener('change', () => {
    applyLayout();
    savePreference('layout', select.value);
  });

  function startDrag(event) {
    if (drag || !event.isPrimary || event.button !== 0) return;
    if (event.target.closest('button,select')) return;
    if (event.currentTarget === header && select.value !== 'stacked') return;
    event.preventDefault();
    const axis = layouts[select.value].axis;
    drag = { id: event.pointerId, axis, start: event[axis], share: applyShare(), size: measureSplit().size };
    panes.dataset.dragging = '';
    divider.setPointerCapture(event.pointerId);
  }

  function moveDivider(event) {
    if (event.pointerId !== drag?.id) return;
    const delta = event[drag.axis] - drag.start;
    return applyShare(drag.share + 100 * delta / Math.max(1, drag.size));
  }

  function endDrag(event) {
    if (event.pointerId !== drag?.id) return;
    if (event.type === 'pointerup') saveShare(moveDivider(event));
    else applyShare();
    delete panes.dataset.dragging;
    drag = undefined;
  }

  divider.addEventListener('pointerdown', startDrag);
  header.addEventListener('pointerdown', startDrag);
  divider.addEventListener('pointermove', moveDivider);
  divider.addEventListener('pointerup', endDrag);
  divider.addEventListener('pointercancel', endDrag);
  divider.addEventListener('lostpointercapture', endDrag);
  divider.addEventListener('keydown', event => {
    const layout = layouts[select.value];
    const value = applyShare();
    let target;
    switch (event.key) {
      case layout.previous: target = value - 2; break;
      case layout.next: target = value + 2; break;
      case 'Home': target = 0; break;
      case 'End': target = 100; break;
      default: return;
    }
    event.preventDefault();
    saveShare(applyShare(target));
  });

  const observer = new ResizeObserver(() => { if (!drag) applyShare(); });
  observer.observe(panes);
  observer.observe(divider);

  return function restorePreferences(preferences) {
    for (const key of Object.keys(layouts)) {
      if (Number.isFinite(preferences[key])) shares[key] = preferences[key];
    }
    if (Object.hasOwn(layouts, preferences.layout)) select.value = preferences.layout;
    applyLayout();
  };
}
