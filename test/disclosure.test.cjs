/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 验证 Markdown 折叠块的完整源码范围、嵌套与往返。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderLocal } = require('../src/render.cjs');
const { getLineRange } = require('../src/text.cjs');
const { parseDetails, formatDetails, getSelectionRange } = require('../src/disclosure.cjs');

test('折叠块支持 Markdown 与特殊字符标题，解除时保留正文空白', () => {
  const body = '  第一段  \n\n- 列表\n\n| 甲 | 乙 |\n| --- | --- |\n| a | b |';
  const source = formatDetails('清单 <A> & B', body);
  assert.match(source, /^<details>\n<summary>清单 &lt;A&gt; &amp; B<\/summary>\n\n/);
  assert.match(renderLocal(source), /<details [^>]+>[^]*<ul [^]*<table /);
  assert.equal(parseDetails(source).body, body);
  assert.equal(parseDetails(formatDetails('空白', '')).body, '');
});

test('嵌套折叠块定位在配对标签，忽略代码示例中的结束标签', () => {
  const child = formatDetails('子项', '内容');
  const parent = formatDetails('父项', '~~~html\n</details>\n~~~\n\n' + child);
  const source = '前文\n\n' + parent + '\n\n后文';
  const positions = [...renderLocal(source).matchAll(/<details data-block-sourcepos="([^"]+)"/g)];
  assert.equal(positions.length, 2);
  assert.deepEqual(positions.map(([,pos]) => {
    const { start, end } = getLineRange(source, pos);
    return source.slice(start, end);
  }), [parent, child]);
});

test('结束标签下一行的正文保留在折叠块外，同一行的混合内容保留整体', () => {
  const block = formatDetails('说明', '正文');
  const source = block + '\n后续文字';
  const position = renderLocal(source).match(/<details data-block-sourcepos="([^"]+)"/)?.[1];
  assert.deepEqual(getLineRange(source, position), { start: 0, end: block.length });
  assert.doesNotMatch(renderLocal(block + '同一行'), /<details data-block-sourcepos/);
  assert.doesNotMatch(renderLocal(block.replace('</details>', '')), /<details data-block-sourcepos/);
});

test('编辑保留 open、原始标题和内嵌标签，拒绝残缺结构', () => {
  const original = '<details open><summary><b>标题</b></summary>  内容  </details>';
  const details = parseDetails(original);
  assert.equal(details.body, '  内容  ');
  assert.equal(formatDetails(null, details.body, details), original);
  assert.equal(formatDetails('改名', details.body, details), '<details open><summary>改名</summary>  内容  </details>');
  assert.equal(parseDetails('<details><summary>未完</summary>文本'), undefined);
  assert.equal(parseDetails('<details>缺少标题</details>'), undefined);
});

test('选区扩展到多行完整块，避开文首 BOM 与尾部空行', () => {
  const text = '\uFEFF第一段\n\n- 一\n- 二\n\n后文';
  const range = getSelectionRange(text, '1:1-1:9', '3:1-5:0');
  assert.equal(text.slice(range.start, range.end), '第一段\n\n- 一\n- 二');
  assert.equal(getSelectionRange(text, '3:1-5:0', '1:1-1:9'), undefined);
});
