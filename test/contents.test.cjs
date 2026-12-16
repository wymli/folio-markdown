/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 验证目录层级、GitLab 锚点与文首更新范围。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderLocal } = require('../src/render.cjs');
const { collectHeadings, getContentsEdit } = require('../src/contents.cjs');
const { replaceRange } = require('../src/text.cjs');

function exportContents(source) {
  const change = getContentsEdit(source, collectHeadings(renderLocal(source)));
  return change ? replaceRange(source, change) : source;
}

test('目录取实际标题及锚点，保留层级、重复标题和内联文本', () => {
  const source = '# 指南\n\n#### 同名\n\n## 同名\n\n[**样例**](abc) 和 `x`\n---\n\n```md\n# 忽略\n```\n\n# ![示意](local.png)';
  const headings = collectHeadings(renderLocal(source));
  assert.deepEqual(headings.map(({ title, depth, href }) => [title, depth, href]), [
    ['指南', 0, '#指南'], ['同名', 1, '#同名'], ['同名', 1, '#同名-1'],
    ['样例 和 x', 1, '#样例-和-x'], ['示意', 0, '#示意'],
  ]);
  assert.match(exportContents(source), /\n  - \[同名\]\(#同名-1\)/);
});

test('重复导出保持幂等，改名后仅更新生成的目录', () => {
  const body = '# 文档\n\n## 旧章\n\n正文含 <!-- folio:toc --> 字样。\n';
  const first = exportContents(body);
  assert.ok(first.endsWith(body));
  assert.equal(exportContents(first), first);
  const edited = first.replace('## 旧章', '## 新章');
  const next = exportContents(edited);
  assert.ok(next.endsWith(body.replace('## 旧章', '## 新章')));
  assert.ok(next.includes('[新章](#新章)'));
  assert.ok(!next.includes('[旧章]'));
});

test('删除所有标题后可以清除旧目录，保留 Front Matter 与正文', () => {
  for (const front of ['', '\uFEFF', '---\ntitle: 示例\n---\n\n']) {
    const exported = exportContents(front + '# 章节\n\n正文').replace('# 章节\n\n', '');
    assert.equal(exportContents(exported), front + '正文');
  }
  assert.equal(exportContents('[TOC]\n\n正文'), '[TOC]\n\n正文');
});

test('保留 BOM 与 Front Matter，替换开头的 GitLab 目录占位符', () => {
  for (const delimiter of ['---', '+++', ';;;']) {
    const front = '\uFEFF' + delimiter + '\ntitle: 文档\n' + delimiter;
    for (const marker of ['', '[TOC]\n\n', '[[_TOC_]]\n\n']) {
      const source = front + '\n\n' + marker + '# 中文\n';
      const result = exportContents(source);
      assert.ok(result.startsWith(front + '\n\n<!-- folio:toc -->'));
      assert.ok(result.endsWith('\n\n# 中文\n'));
      assert.ok(!result.includes('[TOC]') && !result.includes('[[_TOC_]]'));
      assert.equal(exportContents(result), result);
    }
  }
});

test('标题中的 Markdown 特殊字符在导出后作为链接文本', () => {
  const source = '# `[a]*b* <foo> &amp;`';
  const result = exportContents(source);
  const html = renderLocal(result);
  assert.equal((html.match(/<a data-sourcepos=/g) || []).length, 1);
  assert.match(html, /href="#ab-foo-amp"/);
  assert.ok(!html.includes('<em') && !html.includes('<foo>'));
});

test('不完整的文首目录或标记内的正文会保留，代码围栏里的标记是普通内容', () => {
  assert.throws(() => exportContents('<!-- folio:toc -->\n\n# 正文'), /结束标记/);
  assert.throws(() => exportContents('<!-- folio:toc -->\n\n正文\n<!-- \/folio:toc -->\n\n# 章'), /含有正文/);
  const source = '```\n<!-- folio:toc -->\n```\n\n# 文档';
  assert.ok(exportContents(source).endsWith(source));
  assert.equal(exportContents('正文'), '正文');
});
