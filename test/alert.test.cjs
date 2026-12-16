/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 验证提示块的多行输入、类型切换和 Markdown 原文保护。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderLocal } = require('../src/render.cjs');
const { replaceRange, getPrefixedDraft, encodePrefixedDraft } = require('../src/text.cjs');
const { formatAlert, getAlertTypeEdit } = require('../src/alert.cjs');

test('五种提示块使用 GitLab 引用语法，空白草稿保留原文', () => {
  for (const type of ['note', 'tip', 'important', 'caution', 'warning']) {
    const source = formatAlert(type, '第一行\n**第二行**\n\n- 清单');
    assert.equal(source, '> [!' + type + ']\n> 第一行\n> **第二行**\n>\n> - 清单');
    const html = renderLocal(source);
    assert.ok(html.includes('markdown-alert-' + type));
    assert.match(html, /<strong .*第二行<\/strong>[^]*<ul /);
  }
  assert.equal(formatAlert('tip', ' \n '), '');
});

test('切换提示块仅修改类型，保留大小写风格、标题、引用层级与相邻内容', () => {
  for (const [prefix, from, to] of [
    ['> ', 'note', 'warning'], ['\uFEFF> ', 'NOTE', 'WARNING'], ['> > ', 'Note', 'Warning'],
    ['- > ', 'NOTE', 'WARNING'], ['>>> ', 'note', 'warning'],
  ]) {
    const source = prefix + '[!' + from + '] 📄 说明 [!note]\n' + (prefix === '>>> ' ? '内容\n>>>' : '> 内容') + '\n\n下文';
    const position = renderLocal(source).match(/markdown-alert-note" data-sourcepos="([^"]+)"/)[1];
    const change = getAlertTypeEdit(source, position, 'warning');
    assert.equal(source.slice(change.start, change.end), from);
    assert.equal(replaceRange(source, change), source.replace('[!' + from + ']', '[!' + to + ']'));
  }
  assert.equal(getAlertTypeEdit('普通文字 [!tip]', '1:1-1:19', 'note'), undefined);
  assert.equal(getAlertTypeEdit('> [!note]', '1:1-1:9', 'unknown'), undefined);
});

test('原地编辑隐藏引用前缀，续行自动沿用引用层级', () => {
  const source = '> > [!tip] 提醒\n> > 一\n> > 二\n\n后文';
  const [, position, offsets] = renderLocal(source).match(/<span data-sourcepos="([^"]+)" data-alert-offsets="([^"]+)"/);
  const draft = getPrefixedDraft(source, position, offsets.split(',').map(Number));
  assert.equal(draft.value, '一\n二');
  const text = encodePrefixedDraft(draft, draft.value + '\n三');
  assert.equal(replaceRange(source, { ...draft, text }), source.replace('二', '二\n> > 三'));
});
