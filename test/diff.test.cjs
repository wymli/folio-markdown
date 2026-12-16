/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 验证行级、词级、Hunk 分组与块级 Diff 算法。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { diffLines, diffInlineTokens, buildSourceHunks, diffBlocks } = require('../src/diff.cjs');

test('行级 Diff 保留精确的旧行号与新行号', () => {
  const before = '第一行\n第二行\n第三行\n';
  const after = '第一行\n修改后的第二行\n第三行\n新增第四行\n';
  const ops = diffLines(before, after);
  assert.deepEqual(ops, [
    { type: 'equal', oldLine: 1, newLine: 1, text: '第一行' },
    { type: 'delete', oldLine: 2, newLine: null, text: '第二行' },
    { type: 'insert', oldLine: null, newLine: 2, text: '修改后的第二行' },
    { type: 'equal', oldLine: 3, newLine: 3, text: '第三行' },
    { type: 'insert', oldLine: null, newLine: 4, text: '新增第四行' },
  ]);
});

test('行内词级 Diff 精确拆分中文单字与英文单词变更', () => {
  const tokens = diffInlineTokens('使用 SOCKS5 代理转发', '使用 HTTP 与 SOCKS5 代理出口');
  assert.deepEqual(tokens, [
    { type: 'equal', text: '使用 ' },
    { type: 'insert', text: 'HTTP 与 ' },
    { type: 'equal', text: 'SOCKS5 代理' },
    { type: 'delete', text: '转发' },
    { type: 'insert', text: '出口' },
  ]);
});

test('Hunk 分组按上下文窗口折叠未变更行并标注配对行内细粒度差异', () => {
  const lines = Array.from({ length: 16 }, (_, i) => `第 ${i + 1} 行内容`);
  const next = [...lines];
  next[2] = '第 3 行已更新';
  next[13] = '第 14 行已修改';
  const result = buildSourceHunks(diffLines(lines.join('\n'), next.join('\n')), 2);
  assert.equal(result.additions, 2);
  assert.equal(result.deletions, 2);
  assert.equal(result.hunks, 2);
  assert.deepEqual(result.items.map(item => item.kind), ['hunk', 'collapsed', 'hunk']);
  const modifiedDelete = result.items[0].rows.find(row => row.type === 'delete');
  const modifiedInsert = result.items[0].rows.find(row => row.type === 'insert');
  assert.ok(Array.isArray(modifiedDelete.segments));
  assert.ok(Array.isArray(modifiedInsert.segments));
});

test('块级 Diff 自动将同类型高相似相邻删增块配对为 modify，不同类型保留为 delete 与 insert', () => {
  const oldBlocks = [
    { key: 'h1:标题', kind: 'h1', text: '标题' },
    { key: 'p:旧段落说明文字', kind: 'p', text: '旧段落说明文字' },
    { key: 'pre:code1', kind: 'pre', text: 'code1' },
  ];
  const newBlocks = [
    { key: 'h1:标题', kind: 'h1', text: '标题' },
    { key: 'p:新段落说明文字', kind: 'p', text: '新段落说明文字' },
    { key: 'ul:列表项', kind: 'ul', text: '列表项' },
  ];
  const result = diffBlocks(oldBlocks, newBlocks);
  assert.deepEqual(result.map(item => item.type), ['equal', 'modify', 'delete', 'insert']);
  assert.equal(result[1].oldBlock.text, '旧段落说明文字');
  assert.equal(result[1].newBlock.text, '新段落说明文字');
});
