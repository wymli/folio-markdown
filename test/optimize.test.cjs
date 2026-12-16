/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 验证 Markdown 正文排版、替换顺序和受保护的源码范围。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { optimizeMarkdown } = require('../src/optimize.cjs');
const { renderLocal } = require('../src/render.cjs');
const { collectHeadings, getContentsEdit } = require('../src/contents.cjs');
const { replaceRange } = require('../src/text.cjs');

test('默认规则调整中文括号和中英文边界，重复执行保持结果', () => {
  const cases = [
    ['【示例】使用API获取GitLab数据。', '「示例」使用 API 获取 GitLab 数据。'],
    ['中文  API 获取，VS Code插件与Node.js服务', '中文 API 获取，VS Code 插件与 Node.js 服务'],
    ['支持C++开发和HTTP2协议，版本v2.0已发布。', '支持 C++ 开发和 HTTP2 协议，版本 v2.0 已发布。'],
    ['中文，API。共3项，2026年。', '中文，API。共3项，2026年。'],
    ['🚀使用**API**开发，参考[GitLab](./指南.md)说明和[中文](./zh)示例。', '🚀使用 **API** 开发，参考 [GitLab](./指南.md) 说明和[中文](./zh)示例。'],
    ['调用`函数API【原文】`示例及**中文Git文档**。', '调用 `函数API【原文】` 示例及**中文 Git 文档**。'],
  ];
  for (const [source, expected] of cases) {
    assert.equal(optimizeMarkdown(source), expected);
    assert.equal(optimizeMarkdown(expected), expected);
  }
});

test('清理首尾空行，段间保留一行，保留原有行尾换行和 Markdown 硬换行', () => {
  const cases = [
    ['\n \t\n# 标题\n\n\n\t \n正文  \n换行\n \n\n', '# 标题\n\n正文  \n换行\n'],
    ['\uFEFF\n\n甲\n  \n乙\n\n\n丙', '\uFEFF甲\n\n乙\n\n丙'],
    ['\r\n甲\r\n \r\n\r\n乙\r\n\r\n', '甲\r\n\r\n乙\r\n'],
    ['\t\n\n  ', ''],
    ['\n\n首行\n第二行', '首行\n第二行'],
    ['正文\n\n\n<br />\n\n\n段落', '正文\n\n<br />\n\n段落'],
    ['- 第一项\n\n\n- 第二项\n\n\n> 引用\n>\n> 续行', '- 第一项\n\n- 第二项\n\n> 引用\n>\n> 续行'],
  ];
  for (const [source, expected] of cases) {
    assert.equal(optimizeMarkdown(source), expected);
    assert.equal(optimizeMarkdown(expected), expected);
  }
});

test('空行规则可单独开关，也能清理自定义替换产生的空行', () => {
  const source = '\n\n【使用API】\n\n\n正文\n\n';
  assert.equal(optimizeMarkdown(source, { blankLines: false }), '\n\n「使用 API」\n\n\n正文\n\n');
  assert.equal(optimizeMarkdown(source, { spacing: false, brackets: false }), '【使用API】\n\n正文\n');
  assert.equal(optimizeMarkdown('甲\n\n删除\n\n乙', { replacements: [{ find: '删除', replace: '' }] }), '甲\n\n乙');
});

test('保留 Front Matter、代码、公式和 HTML 内的原始空行', () => {
  const blocks = [
    '---\ntitle: 文档\n\n\nsummary: 摘要\n---',
    '```js\nconst a = 1;\n \n\nconst b = 2;\n\n\n```',
    '    first\n\n    \n\n    last',
    '- 列表\n\n  ~~~math\n  x\n\n\n  y\n  ~~~',
    '<pre>\n甲\n \n\n乙\n</pre>',
    '<!-- 注释\n\n\n保留 -->',
    '$$\nx\n\n\ny\n$$',
    '$$x\n y\n$$',
    '正文',
    '```\n未闭合的代码块\n\n\n',
  ];
  const source = '\n\n' + blocks.join('\n\n\n\n');
  const expected = blocks.join('\n\n');
  assert.equal(optimizeMarkdown(source), expected);
  assert.equal(optimizeMarkdown(expected), expected);
});

test('带 BOM 的 CRLF 文档保持 Front Matter 和换行格式', () => {
  const front = '\uFEFF---\r\ntitle: 中文Git标题\r\n\r\n\r\n---';
  const source = front + '\r\n\r\n\r\n# 中文Git标题\r\n\r\n';
  assert.equal(optimizeMarkdown(source), front + '\r\n\r\n# 中文 Git 标题\r\n');
});

test('保留各级列表、引用、表格转义和 Markdown 硬换行', () => {
  const source = [
    '# 【Git】说明', '', '> 使用API说明  ', '> 访问GitLab网站', '',
    '- [x] 使用Git操作', '  - [~] 【可选】说明', '',
    '| 项目API | 名称 |', '| :--- | ---: |', '| 测试\\|用**API**文档 | 【原文】<br>中文Git示例 |', '',
  ].join('\n');
  assert.equal(optimizeMarkdown(source), [
    '# 「Git」说明', '', '> 使用 API 说明  ', '> 访问 GitLab 网站', '',
    '- [x] 使用 Git 操作', '  - [~] 「可选」说明', '',
    '| 项目 API | 名称 |', '| :--- | ---: |', '| 测试\\|用 **API** 文档 | 「原文」<br>中文 Git 示例 |', '',
  ].join('\n'));
});

test('内置与自定义规则保留元数据、代码、数学公式、HTML 和链接目标', () => {
  const source = [
    '\uFEFF---', 'title: 【使用Git说明】', '---', '',
    '运行 `【使用Git说明】`，$【使用Git说明】$，<code>【使用Git说明】</code>。',
    '请看[【使用Git说明】](docs/【使用Git说明】.md "【使用Git说明】")。',
    '[【使用Git说明】][]，<https://example.org/【使用Git说明】> https://example.org/【使用Git说明】', '',
    '[【使用Git说明】]: /docs/【使用Git说明】', '',
    '    【使用Git说明】', '', '```mermaid', 'A[【使用Git说明】]', '```', '',
    '<pre>【使用Git说明】</pre>', '', '<!-- 【使用Git说明】 -->', '',
    '【使用Git说明】', '',
  ].join('\n');
  const expected = source.replace('请看[【使用Git说明】]', '请看[「使用 GitLab 说明」]').replace('\n【使用Git说明】\n', '\n「使用 GitLab 说明」\n');
  assert.equal(optimizeMarkdown(source, { replacements: [{ find: 'Git', replace: 'GitLab' }] }), expected);
});

test('按配置顺序执行字面替换，然后执行启用的内置规则', () => {
  const replacements = [
    { find: 'A.B', replace: '旧词' }, { find: '旧词', replace: 'API' },
    { find: '删去', replace: '' }, { find: '符号', replace: '$&' },
  ];
  const source = '【使用A.B方法】AxB 删去符号';
  assert.equal(optimizeMarkdown(source, { replacements }), '「使用 API 方法」AxB $&');
  assert.equal(optimizeMarkdown(source, { replacements, spacing: false, brackets: false }), '【使用API方法】AxB $&');
  assert.equal(optimizeMarkdown(source, { brackets: false }), '【使用 A.B 方法】AxB 删去符号');
  assert.equal(optimizeMarkdown(source, { spacing: false }), '「使用A.B方法」AxB 删去符号');
});

test('无效规则报告具体位置', () => {
  for (const rule of [{ find: '', replace: 'x' }, { find: 'x' }, null, { find: 'x', replace: 1 }, { find: 'x', replace: 'y\nz' }]) {
    assert.throws(() => optimizeMarkdown('【原文】', { replacements: [rule] }), /第 1 条/);
  }
  assert.throws(() => optimizeMarkdown('【原文】', { replacements: {} }), /replacements/);
});

test('路径、占位符和 GitLab 标记保留原文，自定义替换只作用于说明文字', () => {
  const literals = [
    '/api/【文档Git】', './docs/【文档Git】.md', 'C:\\docs\\【文档Git】.md',
    'www.example.com/文档Git', '$' + '{文档Git}', '{{文档Git}}', ':Git:', '@Git', '&copy;', '[x]', '[[_TOC_]]',
  ];
  const source = literals.join('，') + '，使用Git工具';
  const replacements = ['Git', 'copy', 'x', 'TOC'].map(find => ({ find, replace: '新版' }));
  assert.equal(optimizeMarkdown(source, { replacements }), literals.join('，') + '，使用新版工具');
});

test('在表格中替换为带竖线的文字时，保留原来的列数', () => {
  const source = '| 选项 | 示例 |\n| --- | --- |\n| 旧值 | 已有\\|转义 |\n';
  const replacements = [{ find: '旧值', replace: '可选A|B' }];
  assert.equal(optimizeMarkdown(source, { replacements }), source.replace('旧值', '可选 A\\|B'));
  assert.equal(optimizeMarkdown('旧值', { replacements }), '可选 A|B');
});

test('文首目录随标题同步更新，正文以外的目录标签保持原样', () => {
  const source = '# 【使用API示例】\n\n## 目录\n';
  const exportContents = text => replaceRange(text, getContentsEdit(text, collectHeadings(renderLocal(text))));
  const result = optimizeMarkdown(exportContents(source), { replacements: [{ find: '目录', replace: '索引' }] });
  assert.equal(result, exportContents('# 「使用 API 示例」\n\n## 索引\n'));
  assert.equal(optimizeMarkdown(result), result);
  assert.equal(optimizeMarkdown('\n\n' + exportContents(source).replace('\n\n#', '\n\n\n\n#') + '\n'),
    exportContents('# 「使用 API 示例」\n\n## 目录\n'));
});
