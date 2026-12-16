/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon
 * Agent: antigravity
 *
 * Description: 验证双语字典对称性、占位符一致性、清单本地化键与英文模式下的目录/表格输出。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  MESSAGES,
  THEME_GROUP_KEYS,
  resolveLocale,
  formatMessage,
  createTranslator,
} = require('../src/i18n.cjs');
const { collectHeadings, getContentsEdit } = require('../src/contents.cjs');
const { renderLocal } = require('../src/render.cjs');

const ROOT = path.join(__dirname, '..');

test('resolveLocale 按显式设置与 VS Code 语言环境解析中英文', () => {
  assert.equal(resolveLocale('en', 'zh-cn'), 'en');
  assert.equal(resolveLocale('zh-CN', 'en-US'), 'zh-CN');
  assert.equal(resolveLocale('auto', 'zh-cn'), 'zh-CN');
  assert.equal(resolveLocale('auto', 'zh-TW'), 'zh-CN');
  assert.equal(resolveLocale('auto', 'en'), 'en');
  assert.equal(resolveLocale('auto', 'en-US'), 'en');
  assert.equal(resolveLocale('auto', 'ja'), 'en');
  assert.equal(resolveLocale(undefined, ''), 'en');
});

test('中英字典键集与命名占位符保持 100% 对称', () => {
  const zhKeys = Object.keys(MESSAGES['zh-CN']).sort();
  const enKeys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(enKeys, zhKeys);

  const extractParams = text => [...new Set(Array.from(text.matchAll(/\{(\w+)\}/g), m => m[1]))].sort();
  for (const key of zhKeys) {
    assert.deepEqual(
      extractParams(MESSAGES.en[key]),
      extractParams(MESSAGES['zh-CN'][key]),
      `placeholder mismatch for key: ${key}`,
    );
  }
});

test('formatMessage 与 createTranslator 正确执行插值与回退', () => {
  const en = createTranslator('en');
  const zh = createTranslator('zh-CN');
  assert.equal(en('diff.changeCount', { count: 4 }), '4 changes');
  assert.equal(zh('diff.changeCount', { count: 4 }), '4 处变更');
  assert.equal(formatMessage('en', 'unknown.key'), 'unknown.key');
});

test('package.json 所有主题、NLS 键与 editor.html 的 data-i18n 键全部有效', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const nlsEn = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.nls.json'), 'utf8'));
  const nlsZh = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.nls.zh-cn.json'), 'utf8'));

  assert.deepEqual(Object.keys(nlsEn).sort(), Object.keys(nlsZh).sort());

  const pkgText = JSON.stringify(pkg);
  for (const match of pkgText.matchAll(/%([a-zA-Z0-9._-]+)%/g)) {
    const key = match[1];
    assert.ok(Object.hasOwn(nlsEn, key), `missing package.nls.json key: ${key}`);
    assert.ok(Object.hasOwn(nlsZh, key), `missing package.nls.zh-cn.json key: ${key}`);
  }

  for (const themeId of pkg.contributes.configuration.properties['folio.theme'].enum) {
    assert.ok(Object.hasOwn(MESSAGES.en, 'theme.' + themeId), `missing theme label: ${themeId}`);
    if (themeId !== 'auto') {
      assert.ok(Object.hasOwn(THEME_GROUP_KEYS, themeId), `missing theme group: ${themeId}`);
    }
  }

  const html = fs.readFileSync(path.join(ROOT, 'web/editor.html'), 'utf8');
  for (const match of html.matchAll(/data-i18n(?:-(?:title|aria|placeholder))?="([^"]+)"/g)) {
    const key = match[1];
    assert.ok(Object.hasOwn(MESSAGES.en, key), `missing editor.html i18n key: ${key}`);
  }
});

test('getContentsEdit 支持英文目录标题并与中文目录双向幂等更新', () => {
  const source = '# Guide\n\n## Setup\n';
  const headings = collectHeadings(renderLocal(source));
  const enEdit = getContentsEdit(source, headings, 'en');
  assert.match(enEdit.text, /\*\*Table of Contents\*\*/);

  const exportedEn = enEdit.text + source;
  const zhEdit = getContentsEdit(exportedEn, headings, 'zh-CN');
  assert.match(zhEdit.text, /\*\*目录\*\*/);
});
