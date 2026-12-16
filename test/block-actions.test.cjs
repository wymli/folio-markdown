/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 验证 Markdown 内容块与章节的删除、上下移动与复制副本逻辑。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { replaceRange } = require('../src/text.cjs');
const { getBlockRemovalEdit, getBlockSwapEdit, getBlockDuplicateEdit } = require('../src/block-actions.cjs');

function findRange(text, snippet) {
  const start = text.indexOf(snippet);
  assert.ok(start >= 0);
  return { start, end: start + snippet.length };
}

test('删除首块、中间块、末块与唯一块时自动整理空行并保留 BOM', () => {
  const doc = '\uFEFF第一段\n\n第二段\n\n第三段\n';
  assert.equal(
    replaceRange(doc, getBlockRemovalEdit(doc, findRange(doc, '第一段'))),
    '\uFEFF第二段\n\n第三段\n',
  );
  assert.equal(
    replaceRange(doc, getBlockRemovalEdit(doc, findRange(doc, '第二段'))),
    '\uFEFF第一段\n\n第三段\n',
  );
  assert.equal(
    replaceRange(doc, getBlockRemovalEdit(doc, findRange(doc, '第三段'))),
    '\uFEFF第一段\n\n第二段\n',
  );

  const single = '\uFEFF唯一内容\n';
  assert.equal(
    replaceRange(single, getBlockRemovalEdit(single, findRange(single, '唯一内容'))),
    '\uFEFF',
  );
});

test('交换相邻块与完整章节时保留原有空行分隔与周边内容', () => {
  const doc = [
    '# 文档',
    '',
    '## 章节 A',
    '',
    '内容 A',
    '',
    '### 子节 A1',
    '',
    '明细',
    '',
    '## 章节 B',
    '',
    '内容 B',
    '',
    '## 章节 C',
  ].join('\n');

  const sectionA = findRange(doc, '## 章节 A\n\n内容 A\n\n### 子节 A1\n\n明细');
  const sectionB = findRange(doc, '## 章节 B\n\n内容 B');
  const moved = replaceRange(doc, getBlockSwapEdit(doc, sectionA, sectionB));
  assert.equal(moved, [
    '# 文档',
    '',
    '## 章节 B',
    '',
    '内容 B',
    '',
    '## 章节 A',
    '',
    '内容 A',
    '',
    '### 子节 A1',
    '',
    '明细',
    '',
    '## 章节 C',
  ].join('\n'));
});

test('复制块或章节在下方插入完整副本且不影响后续内容', () => {
  const doc = '段落一\n\n> 引用块\n\n段落二\n';
  const quote = findRange(doc, '> 引用块');
  assert.equal(
    replaceRange(doc, getBlockDuplicateEdit(doc, quote)),
    '段落一\n\n> 引用块\n\n> 引用块\n\n段落二\n',
  );
});
