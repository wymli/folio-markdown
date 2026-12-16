/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 验证 GitLab 仓库 Markdown 的本地渲染与源码坐标。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderLocal } = require('../src/render.cjs');

test('本地渲染保留表格对齐、Task List、脚注和数学语法', () => {
  const html = renderLocal('| A | B |\n|---|---:|\n| 1 | 2 |\n\n- [x] Done\n\n$y$ [^n]\n\n[^n]: note');
  for (const marker of ['<table ', 'align="right"', 'type="checkbox"', 'checked', 'data-math-style="inline"', 'footnote', 'data-sourcepos']) assert.ok(html.includes(marker), marker);
});

test('表格中的任务标记保留为文本，列表中的任务生成复选框', () => {
  const html = renderLocal('| Status |\n| --- |\n| [x] |\n\n- [ ] Open\n- [x] Done');
  assert.match(html, /<td[^>]*>\[x\]<\/td>/);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
});

test('GitLab Front Matter 支持三种分隔符，保留正文行号与字面内容', () => {
  for (const [delimiter, language] of [['---','yaml'], ['+++','toml'], [';;;','json']]) {
    const html = renderLocal([delimiter, 'test = "```"', delimiter, '', '# 正文'].join('\n'));
    assert.match(html, new RegExp('language-' + language + ':frontmatter'));
    assert.match(html, /<h1 data-sourcepos="5:1-/);
  }
  assert.doesNotMatch(renderLocal('---\n正文'), /frontmatter/);
});

test('代码围栏内和文档中间的分隔符不构成 Front Matter', () => {
  const html = renderLocal('```md\n---\nname: example\n---\n```\n\n正文\n\n+++\nx=1\n+++');
  assert.doesNotMatch(html, /frontmatter/);
  assert.match(html, /language-md/);
});

test('HTML 保留原生标签，预览属性和源码坐标由解析器生成', () => {
  const html = renderLocal('<details open><summary>明细</summary>内容</details>\n\n<span class="direct-edit" data-sourcepos="9:1-9:4" style="color:red">正文</span>');
  assert.match(html, /<details data-block-sourcepos="1:1-1:\d+" open=""><summary>明细<\/summary>/);
  assert.match(html, /<span>正文<\/span>/);
  assert.doesNotMatch(html, /direct-edit|9:1-9:4|color:red/);
});

test('JSON 表格的 Markdown 单元格和标题绑定到原始代码块', () => {
  const html = renderLocal('```json:table\n{"markdown":true,"items":[{"条目":"**完成**"}],"caption":"*状态*"}\n```');
  assert.match(html, /<table data-sourcepos="1:1-3:3"/);
  assert.match(html, /<td><strong>完成<\/strong><\/td>/);
  assert.match(html, /<caption><p><em>状态<\/em>/);
});

test('额外的 Markdown 方言和项目引用保留原文', () => {
  const html = renderLocal('==高亮== 和 [[wiki]]\n\n::: tip\n#123\n:::\n\n```glql\nquery: state = opened\n```');
  assert.match(html, /==高亮== 和 \[\[wiki\]\]/);
  assert.match(html, /::: tip\n#123/);
  assert.match(html, /<code class="language-glql">/);
  assert.doesNotMatch(html, /<mark|data-wikilink|<aside/);
});

test('只有标准任务状态生成复选框，代码中的状态标记按原文展示', () => {
  const html = renderLocal('- [a] Foo\n- [!] Bar\n- [~] Skip\n> - [~] Nested\n\n```md\n- [~] Literal\n```');
  assert.equal((html.match(/type="checkbox"/g) || []).length, 2);
  assert.match(html, /\[a\] Foo/);
  assert.match(html, /\[!\] Bar/);
  assert.match(html, /- \[~\] Literal/);
});
