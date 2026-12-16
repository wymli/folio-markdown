/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 验证划词行内格式化的源码映射、切换、局部取消与边界保护。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderLocal } = require('../src/render.cjs');
const { resolveInlineSelection, toggleInlineFormat } = require('../src/inline-format.cjs');

function applyFormat(markdown, visibleText, target, formatId) {
  const start = visibleText.indexOf(target);
  assert.ok(start >= 0, '找不到测试目标文本: ' + target);
  const selection = resolveInlineSelection(markdown, visibleText, start, start + target.length);
  assert.ok(selection, '选区映射失败: ' + markdown);
  const result = toggleInlineFormat(markdown, selection, formatId);
  assert.ok(result, '格式化未返回变更');
  return { selection, ...result };
}

test('支持词内划词添加加粗、斜体、下划线、删除线与行内代码', () => {
  assert.equal(applyFormat('weimingli', 'weimingli', 'ming', 'bold').next, 'wei**ming**li');
  assert.equal(applyFormat('weimingli', 'weimingli', 'ming', 'italic').next, 'wei*ming*li');
  assert.equal(applyFormat('weimingli', 'weimingli', 'ming', 'underline').next, 'wei<u>ming</u>li');
  assert.equal(applyFormat('weimingli', 'weimingli', 'ming', 'strike').next, 'wei~~ming~~li');
  assert.equal(applyFormat('weimingli', 'weimingli', 'ming', 'code').next, 'wei`ming`li');
});

test('选区首尾包含空白时自动收缩，避免生成非法 Markdown 标记', () => {
  const { next } = applyFormat('hello world ok', 'hello world ok', ' world ', 'bold');
  assert.equal(next, 'hello **world** ok');
});

test('已应用格式再次点击可完整取消或局部拆分', () => {
  assert.equal(applyFormat('这是 **重点内容** 结束', '这是 重点内容 结束', '重点内容', 'bold').next, '这是 重点内容 结束');
  assert.equal(applyFormat('这是 <u>下划线</u> 结束', '这是 下划线 结束', '下划线', 'underline').next, '这是 下划线 结束');
  assert.equal(applyFormat('这是 ~~废弃项~~ 结束', '这是 废弃项 结束', '废弃项', 'strike').next, '这是 废弃项 结束');
  assert.equal(applyFormat('这是 *斜体* 结束', '这是 斜体 结束', '斜体', 'italic').next, '这是 斜体 结束');
  assert.equal(applyFormat('这是 `foo` 结束', '这是 foo 结束', 'foo', 'code').next, '这是 foo 结束');

  // 局部取消拆分
  assert.equal(applyFormat('**一整段加粗文字**', '一整段加粗文字', '加粗', 'bold').next, '**一整段**加粗**文字**');
  assert.equal(applyFormat('**hello world ok**', 'hello world ok', 'world', 'bold').next, '**hello** world **ok**');
});

test('组合格式与嵌套格式可独立取消外层或内层样式', () => {
  const boldRemoved = applyFormat('***核心***', '核心', '核心', 'bold');
  assert.equal(boldRemoved.next, '*核心*');
  assert.ok(boldRemoved.selection.activeSpans.bold);
  assert.ok(boldRemoved.selection.activeSpans.italic);

  const italicRemoved = applyFormat('***核心***', '核心', '核心', 'italic');
  assert.equal(italicRemoved.next, '**核心**');

  assert.equal(applyFormat('**<u>核心</u>**', '核心', '核心', 'bold').next, '<u>核心</u>');
  assert.equal(applyFormat('**<u>核心</u>**', '核心', '核心', 'underline').next, '**核心**');

  // 词内叠加格式遵循 CommonMark 合法嵌套顺序
  const nestedUnderline = applyFormat('wei**ming**li', 'weimingli', 'ming', 'underline').next;
  assert.equal(nestedUnderline, 'wei<u>**ming**</u>li');
  assert.match(renderLocal(nestedUnderline), /wei<u><strong\b[^>]*>ming<\/strong><\/u>li/);

  const nestedBold = applyFormat('wei~~ming~~li', 'weimingli', 'ming', 'bold').next;
  assert.equal(nestedBold, 'wei**~~ming~~**li');
  assert.match(renderLocal(nestedBold), /wei<strong\b[^>]*><del\b[^>]*>ming<\/del><\/strong>li/);
});

test('包含链接、转义字符、下划线标识与已有样式时仍可精准定位', () => {
  const md = '查看 [Folio 文档](https://example.com) 的 foo_bar 与 \\*星号\\* 说明';
  const visible = '查看 Folio 文档 的 foo_bar 与 *星号* 说明';
  assert.equal(applyFormat(md, visible, 'foo_bar', 'code').next,
    '查看 [Folio 文档](https://example.com) 的 `foo_bar` 与 \\*星号\\* 说明');
  assert.equal(applyFormat(md, visible, 'Folio', 'bold').next,
    '查看 [**Folio** 文档](https://example.com) 的 foo_bar 与 \\*星号\\* 说明');
  assert.equal(applyFormat(md, visible, '说明', 'underline').next,
    '查看 [Folio 文档](https://example.com) 的 foo_bar 与 \\*星号\\* <u>说明</u>');
});

test('行内代码支持外层套样式、含反引号自动升级围栏，且局部选中时禁用其他格式', () => {
  assert.equal(applyFormat('运行 `npm test` 即可', '运行 npm test 即可', 'npm test', 'bold').next,
    '运行 **`npm test`** 即可');
  assert.equal(applyFormat('输入 a`b 字符', '输入 a`b 字符', 'a`b', 'code').next,
    '输入 ``a`b`` 字符');
  assert.equal(applyFormat('输入 `a 字符', '输入 `a 字符', '`a', 'code').next,
    '输入 `` `a `` 字符');

  const partial = resolveInlineSelection('运行 `npm test` 即可', '运行 npm test 即可', 3, 6);
  assert.ok(partial);
  assert.equal(partial.enabledFormats.code, true);
  assert.equal(partial.enabledFormats.bold, false);
  assert.equal(toggleInlineFormat('运行 `npm test` 即可', partial, 'bold'), null);
  assert.equal(toggleInlineFormat('运行 `npm test` 即可', partial, 'code').next, '运行 npm` test` 即可');
});

test('跨格式标签半截选区安全拒绝，不破坏源码结构', () => {
  const md = '普通 **加粗文字** 末尾';
  const visible = '普通 加粗文字 末尾';
  const start = visible.indexOf('通 加');
  const crossing = resolveInlineSelection(md, visible, start, start + 3);
  assert.equal(crossing, null);
});

test('格式化后的 Markdown 经 Comrak 渲染包含预期 HTML 语义标签', () => {
  const bold = applyFormat('weimingli', 'weimingli', 'ming', 'bold').next;
  const italic = applyFormat('weimingli', 'weimingli', 'ming', 'italic').next;
  const underline = applyFormat('weimingli', 'weimingli', 'ming', 'underline').next;
  const strike = applyFormat('weimingli', 'weimingli', 'ming', 'strike').next;
  const code = applyFormat('weimingli', 'weimingli', 'ming', 'code').next;

  assert.match(renderLocal(bold), /wei<strong\b[^>]*>ming<\/strong>li/);
  assert.match(renderLocal(italic), /wei<em\b[^>]*>ming<\/em>li/);
  assert.match(renderLocal(underline), /wei<u>ming<\/u>li/);
  assert.match(renderLocal(strike), /wei<del\b[^>]*>ming<\/del>li/);
  assert.match(renderLocal(code), /wei<code\b[^>]*>ming<\/code>li/);
});
