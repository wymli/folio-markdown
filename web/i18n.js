/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon
 * Agent: antigravity
 *
 * Description: Webview 侧多语言状态管理与基于 data-i18n 属性的声明式界面更新。
 */
import i18nTools from '../src/i18n.cjs';

const { THEME_GROUP_KEYS, resolveLocale, formatMessage } = i18nTools;

let currentLocale = resolveLocale(document.documentElement.lang);

export function getLocale() {
  return currentLocale;
}

export function setLocale(nextLocale) {
  const resolved = resolveLocale(nextLocale);
  const changed = resolved !== currentLocale;
  currentLocale = resolved;
  document.documentElement.lang = resolved;
  return changed;
}

export function t(key, params) {
  return formatMessage(currentLocale, key, params);
}

export function getThemeLabel(themeId) {
  return t('theme.' + themeId);
}

export function getThemeGroupLabel(themeId) {
  const key = THEME_GROUP_KEYS[themeId];
  return key ? t(key) : '';
}

export function applyStaticI18n(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.title = t(el.dataset.i18nTitle);
  }
  for (const el of root.querySelectorAll('[data-i18n-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  }
}
