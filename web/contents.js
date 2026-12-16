/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 展示分级目录，并同步预览的当前章节。
 */
import { t } from './i18n.js';

export function createContentsList(headings, sidebar = false) {
  const root = document.createElement('ul');
  const lists = [root];
  for (const { depth, id, href, title } of headings) {
    lists.length = Math.min(lists.length, depth + 1);
    if (lists.length <= depth) {
      const list = document.createElement('ul');
      lists.at(-1).lastElementChild.append(list);
      lists.push(list);
    }
    const link = document.createElement('a');
    link.textContent = title;
    link.setAttribute('href', sidebar ? '#' + id : href);
    const item = document.createElement('li');
    item.append(link);
    lists.at(-1).append(item);
  }
  return root;
}

export function bindContentsView(workspace, reader, toggle, revealSection) {
  const outline = workspace.querySelector('#outline');
  const navigation = outline.querySelector('#toc-links');
  const compact = matchMedia('(max-width: 760px)');
  let signature;
  let targets = [];
  let visible;
  let active;
  let frame;

  function toggleContents(open) {
    workspace.toggleAttribute('data-toc-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  }

  function markCurrent(link) {
    if (active === link) return;
    active?.removeAttribute('aria-current');
    link?.setAttribute('aria-current', 'location');
    active = link;
  }

  function trackSection() {
    frame = undefined;
    visible ??= targets.filter(({ target }) => target.getBoundingClientRect().height > 0);
    const top = reader.getBoundingClientRect().top + 24;
    let low = 0;
    let high = visible.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (visible[middle].target.getBoundingClientRect().top <= top) low = middle + 1;
      else high = middle;
    }
    const atEnd = reader.scrollTop > 0 && reader.scrollTop + reader.clientHeight >= reader.scrollHeight - 1;
    markCurrent(visible[atEnd ? visible.length - 1 : Math.max(0, low - 1)]?.link);
  }

  function scheduleTracking() {
    if (!frame) frame = requestAnimationFrame(trackSection);
  }

  function refreshTargets() {
    visible = undefined;
    scheduleTracking();
  }

  toggle.onclick = () => toggleContents(!workspace.hasAttribute('data-toc-open'));
  compact.addEventListener('change', () => toggleContents(false));
  workspace.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !workspace.hasAttribute('data-toc-open')) return;
    toggleContents(false);
    toggle.focus();
  });
  workspace.addEventListener('pointerdown', event => {
    if (!outline.contains(event.target)) toggleContents(false);
  });
  navigation.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link) return;
    event.preventDefault();
    const target = document.getElementById(link.getAttribute('href').slice(1))?.parentElement;
    if (!target || !reader.contains(target)) return;
    revealSection(target);
    toggleContents(false);
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
    markCurrent(link);
  });
  reader.addEventListener('scroll', scheduleTracking, { passive: true });
  reader.addEventListener('toggle', refreshTargets, true);
  const observer = new ResizeObserver(refreshTargets);
  observer.observe(reader);
  observer.observe(reader.querySelector('article'));

  return function updateContents(headings, canExport) {
    outline.hidden = toggle.hidden = !canExport;
    if (!canExport) toggleContents(false);
    outline.querySelector('#export-toc').textContent = headings.length ? t('toc.export') : t('toc.clear');
    const next = JSON.stringify(headings);
    if (next !== signature) {
      navigation.replaceChildren(createContentsList(headings, true));
      signature = next;
    }
    outline.querySelector('#toc-status').textContent = headings.length ? '' : t('toc.empty');
    targets = [];
    for (const link of navigation.querySelectorAll('a')) {
      const target = document.getElementById(link.getAttribute('href').slice(1))?.parentElement;
      if (!target || !reader.contains(target)) continue;
      targets.push({ link, target });
    }
    refreshTargets();
  };
}
