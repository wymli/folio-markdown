/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 按 Markdown 标题层级管理章节范围、折叠状态和目录跳转。
 */
import { t } from './i18n.js';

export function bindSections(content, allButton, save, canToggle) {
  let folded = new Set();
  let preview;
  const owners = new Map();
  const controls = new Map();
  const sections = new Map();

  function updateVisibility() {
    for (const [node, ancestors] of owners) {
      const hide = ancestors.some(id => folded.has(id));
      if (hide === node.hasAttribute('data-folded')) continue;
      node.toggleAttribute('data-folded', hide);
      if (hide) node.setAttribute('hidden', 'until-found');
      else node.removeAttribute('hidden');
    }
    for (const [id, button] of controls) {
      const closed = folded.has(id);
      const label = closed ? t('section.expand') : t('section.fold');
      button.title = label;
      button.setAttribute('aria-label', t('section.aria', { action: label, title: button.parentElement.getAttribute('aria-label') || '' }));
      button.setAttribute('aria-expanded', String(!closed));
    }
    allButton.hidden = controls.size === 0;
    allButton.textContent = folded.size ? t('toc.expandAll') : t('toc.foldAll');
    content.classList.toggle('has-sections', controls.size > 0);
  }

  function saveVisibility() {
    updateVisibility();
    save([...folded]);
  }

  function getSection(heading) {
    const section = sections.get(heading);
    if (!section?.id) return;
    const blocks = [heading];
    let next = heading.nextElementSibling;
    while (owners.get(next)?.includes(section.id)) {
      blocks.push(next);
      next = next.nextElementSibling;
    }
    return { blocks, next, title: section.title, level: section.level };
  }

  function clearPreview() {
    if (!preview) return;
    preview.start.classList.remove('section-start');
    preview.end.classList.remove('section-end');
    preview = undefined;
  }

  function previewSection(heading) {
    clearPreview();
    const section = getSection(heading);
    if (!section) return;
    const end = section.blocks.findLast(block => !block.hidden);
    if (!end) return;
    preview = { start: heading, end };
    heading.classList.add('section-start');
    end.classList.add('section-end');
    return section;
  }

  function addControl(heading, id, title) {
    let button = heading.querySelector(':scope > .fold-heading');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'fold-heading';
      heading.append(button);
    }
    heading.setAttribute('aria-label', title);
    controls.set(id, button);
    button.onclick = () => {
      if (!canToggle()) return;
      if (!folded.delete(id)) folded.add(id);
      saveVisibility();
    };
  }

  function syncSections(headings) {
    clearPreview();
    owners.clear();
    controls.clear();
    sections.clear();
    const parents = new Set();
    for (const { id, title } of headings) {
      const heading = document.getElementById(id)?.parentElement;
      if (!heading || !content.contains(heading) || heading.closest('summary')) continue;
      parents.add(heading.parentElement);
      sections.set(heading, { id, title, level: Number(heading.tagName[1]) });
    }
    // 空标题也划分章节，在目录中没有对应条目。
    for (const heading of content.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6)[data-sourcepos]')) {
      if (!sections.has(heading)) sections.set(heading, { level: Number(heading.tagName[1]) });
    }
    // 每个容器独立维护标题层级，引用和折叠块内的标题只控制本容器的内容。
    for (const parent of parents) {
      const stack = [];
      for (const node of parent.children) {
        const section = sections.get(node);
        if (section) {
          while (stack.length && stack.at(-1).level >= section.level) stack.pop();
          const next = node.nextElementSibling;
          const nextSection = sections.get(next);
          if (section.id && next && (!nextSection || nextSection.level > section.level)) {
            addControl(node, section.id, section.title);
          } else {
            node.querySelector(':scope > .fold-heading')?.remove();
            node.removeAttribute('aria-label');
          }
        }
        owners.set(node, stack.map(entry => entry.id));
        if (section?.id) stack.push(section);
      }
    }
    for (const node of content.querySelectorAll('[data-folded]')) {
      if (!owners.has(node)) owners.set(node, []);
    }
    folded = new Set([...folded].filter(id => controls.has(id)));
    updateVisibility();
  }

  function revealSection(target) {
    let changed = false;
    const anchor = target.querySelector(':scope > a.anchor');
    if (anchor && folded.delete(anchor.id)) changed = true;
    for (let node = target; node && node !== content; node = node.parentElement) {
      if (node.matches('details')) node.open = true;
      for (const id of owners.get(node) || []) {
        if (folded.delete(id)) changed = true;
      }
    }
    if (changed) saveVisibility();
  }

  allButton.onclick = () => {
    if (!canToggle()) return;
    folded = folded.size ? new Set() : new Set(controls.keys());
    saveVisibility();
  };
  content.addEventListener('beforematch', event => revealSection(event.target));

  return {
    restore(ids) { folded = new Set(ids); },
    sync: syncSections,
    reveal: revealSection,
    preview: previewSection,
    get: getSection,
    refreshLocale: updateVisibility,
  };
}
