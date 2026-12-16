/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 验证源码范围、Unicode 偏移与并发变更。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getDifference, replaceRange, getLineRange, getProseRange, getCellDraft, rebaseRange } = require('../src/text.cjs');

test('章节编辑以实际标题为边界，保留相邻空行、行末空格、BOM 和文件末尾换行', () => {
  const { getSectionRange } = require('../src/text.cjs');
  for (const [prefix, section, suffix, next] of [
    ['\uFEFF', '# 说明\n\n正文  ', '\n \n\n# 下节', '6:1-6:8'],
    ['前文\n\n', '标题\n----\n\n### 子标题\n\n- 说明', '\n# 下节', '9:1-9:8'],
    ['# 手册\n\n', '## 末节\n\n正文', '\n\n', undefined],
    ['', '# 文档\n\n末行  ', '', undefined],
  ]) {
    const text = prefix + section + suffix;
    const line = prefix.split('\n').length;
    const range = getSectionRange(text, line + ':1-' + line + ':8', next);
    assert.equal(text.slice(range.start, range.end), section);
    assert.equal(replaceRange(text, { ...range, text: '改写' }), prefix + '改写' + suffix);
  }
  assert.equal(getSectionRange('# A\n\n正文', '1:1-1:3', '9:1-9:3'), undefined);
  assert.equal(getSectionRange('# A\n\n正文', '1:1-1:3', '1:1-1:3'), undefined);
});

test('列表编辑保留任务标记、嵌套引用、原有续行缩进和末尾空格', () => {
  const { getPrefixedDraft, encodePrefixedDraft } = require('../src/text.cjs');
  const source = '> 12) [X] 多字\n>      次行  \n>     - 子项';
  const item = getPrefixedDraft(source, '1:11-2:15', [6,7]);
  assert.equal(item.value, '多字\n次行');
  assert.equal(replaceRange(source, {...item, text:encodePrefixedDraft(item, item.value)}), source);
  assert.equal(replaceRange(source, {...item, text:encodePrefixedDraft(item, '多字\n次行\n新增')}),
    '> 12) [X] 多字\n>      次行\n>     新增  \n>     - 子项');
});

test('上下新增同级项，保留引用、任务状态、子列表、续行和文件边界', () => {
  const { getListInsertion, encodeListInsertion } = require('../src/text.cjs');
  const { renderLocal } = require('../src/render.cjs');
  const cases = [
    ['> 1. 甲\n> 2. 乙\n> 3. 丙\n', 0, 1, 'above', '新增', '> 1. 甲\n> 2. 新增\n> 3. 乙\n> 4. 丙\n'],
    ['> 1. 甲\n> 2. 乙\n>\n> 后文', 0, 1, 'below', '新增\n续行', '> 1. 甲\n> 2. 乙\n> 3. 新增\n>    续行\n>\n> 后文'],
    ['- [x] 父项\n  + 子项\n- [ ] 同级', 0, 0, 'below', '新增', '- [x] 父项\n  + 子项\n- [ ] 新增\n- [ ] 同级'],
    ['> - 父项\n>   * [~] 子项', 1, 0, 'above', '新增', '> - 父项\n>   * [ ] 新增\n>   * [~] 子项'],
    ['- - 子项\n  - 末项', 1, 0, 'above', '新增', '- - 新增\n  - 子项\n  - 末项'],
    ['07) 甲\n08) 乙', 0, 0, 'below', '新增', '07) 甲\n08) 新增\n09) 乙'],
    ['1. 甲\n1. 乙', 0, 0, 'below', '新增', '1. 甲\n1. 新增\n1. 乙'],
    ['8. 甲\n9. 乙\n   - 子项\n10. 丙', 0, 0, 'below', '新增', '8. 甲\n9. 新增\n10. 乙\n    - 子项\n11. 丙'],
    ['> 8. 甲\n> 9. 乙\n>    > 引用', 0, 1, 'above', '新增', '> 8. 甲\n> 9. 新增\n> 10. 乙\n>     > 引用'],
    ['\uFEFF- 甲\n\n- 乙\n', 0, 0, 'above', '新增', '\uFEFF- 新增\n\n- 甲\n\n- 乙\n'],
    ['- 甲\n\n  第二段\n\n## 后文', 0, 0, 'below', '新增', '- 甲\n\n  第二段\n- 新增\n\n## 后文'],
    ['-', 0, 0, 'below', '新增', '-\n- 新增'],
  ];
  for (const [source, level, index, side, value, expected] of cases) {
    const positions = [];
    let depth = -1;
    for (const [tag, position] of renderLocal(source).matchAll(/<li[^>]*data-sourcepos="([^"]+)"|<\/?[ou]l\b/g)) {
      if (position && depth === level) positions.push(position);
      if (!position) depth += tag.startsWith('</') ? -1 : 1;
    }
    const plan = getListInsertion(source, positions, index, side);
    assert.ok(plan, source);
    for (const input of [value, '', '  ']) {
      const text = encodeListInsertion(plan, input);
      assert.equal(replaceRange(source, { ...plan, text }), input.trim() ? expected : source, source);
    }
  }
});

test('最小修改保留相邻 Markdown、换行与 Unicode', () => {
  for (const [before, after] of [['', '文'], ['a\n', ''], ['😀中文', '😁中文'], ['| 一 | 2 |', '| 三 | 2 |']]) {
    assert.equal(replaceRange(before, getDifference(before, after)), after);
  }
});

test('列表删除保留相邻块、嵌套父标记和文件边界', () => {
  const { getListRemovalRange } = require('../src/text.cjs');
  for (const [source, position, expected] of [
    ['- 甲\n- 乙\n- 丙\n', '2:1-2:5', '- 甲\n- 丙\n'],
    ['- 甲\n- 乙', '2:1-2:5', '- 甲'],
    ['# 标题\n\n1) 甲\n2) 乙\n\n正文', '3:1-4:6', '# 标题\n\n正文'],
    ['- 甲\n- 乙\n\n正文', '2:1-3:0', '- 甲\n\n正文'],
    ['> - 甲\n> - 乙\n>\n> 正文', '2:3-3:1', '> - 甲\n>\n> 正文'],
    ['- - 子项\n  - 叶子\n- 邻项', '1:3-2:10', '- \n- 邻项'],
    ['\uFEFF- 甲\n- 乙', '1:4-1:8', '\uFEFF- 乙'],
    ['- 父项\n  - 子项\n\n  附注\n- 邻项', '1:1-4:8', '- 邻项'],
    ['- [x] 唯一项\n', '1:1-1:15', ''],
  ]) {
    const range = getListRemovalRange(source, position);
    assert.ok(range, position);
    assert.equal(replaceRange(source, { ...range, text: '' }), expected);
  }
});

test('空项退格只删除没有其他正文的条目', () => {
  const { getListRemovalRange } = require('../src/text.cjs');
  const body = { start: 6, end: 8 };
  assert.ok(getListRemovalRange('- [X] 父项\n\n正文', '1:1-2:0', body));
  for (const tail of ['  - 子项', '  附注', '  > 引用', '  [ref]: relative.md']) {
    assert.equal(getListRemovalRange('- [X] 父项\n' + tail, '1:1-2:8', body), undefined);
  }
});

test('UTF-8 表格位置映射到单元格原文', () => {
  const text = '# 文档\n\n| 中文 | 值 |\n| --- | -- |\n| 😀 | 量 |';
  const range = getCellDraft(text, '5:9-5:13', new Set());
  assert.equal(text.slice(range.start, range.end), '量');
});

test('原地编辑保留段落格式，并将 ATX 和 Setext 标题标记留在编辑范围外', () => {
  for (const [text, pos, heading, expected] of [
    ['## 中文 ##', '1:1-1:12', true, '中文'],
    ['> ## **值** 和 `码` ###', '1:3-1:26', true, '**值** 和 `码`'],
    ['> 中文\n> **第二段**\n> ---', '1:3-3:5', true, '中文\n> **第二段**'],
    ['\uFEFF正文 `格式`\n第二行', '1:4-2:9', false, '正文 `格式`\n第二行'],
  ]) {
    const range = getProseRange(text, pos, heading);
    assert.equal(text.slice(range.start, range.end), expected);
  }
});

test('跨行范围包含完整 Markdown，保留尾部换行', () => {
  const text = '# 标题\n\n> a\n> b\n';
  const range = getLineRange(text, '3:1-4:3');
  assert.equal(text.slice(range.start, range.end), '> a\n> b');
  assert.equal(getLineRange(text, '6:1-8:1'), undefined);
});

test('外部变更在草稿之前时平移范围，重叠时保留冲突', () => {
  const range = { start: 3, end: 6 };
  assert.deepEqual(rebaseRange(range, 'abcdef', 'Xabcdef'), { start: 4, end: 7 });
  assert.deepEqual(rebaseRange(range, 'abcdef', 'abcdefg'), range);
  assert.equal(rebaseRange(range, 'abcdef', 'abcdeX'), undefined);
});

test('Task List 在列表和表格内只修改复选框标记', () => {
  const { getTaskRange } = require('../src/text.cjs');
  const list = '1. [ ] 评审\n2. [x] 发布';
  const marker = getTaskRange(list, '2:1-2:12', false);
  assert.equal(replaceRange(list, { ...marker, text: ' ' }), '1. [ ] 评审\n2. [ ] 发布');
  const row = '| 中文 | [x] |';
  const cell = getTaskRange(row, '1:11-1:15', true);
  assert.equal(row.slice(cell.start, cell.end), 'x');
});

test('单元格内换行区分代码和 HTML，编辑时保留原有标签拼写与边距', () => {
  const { getCellDraft, encodeCellDraft } = require('../src/text.cjs');
  const { renderLocal } = require('../src/render.cjs');
  const source = '| 列 | 邻列 |\n| --- | --- |\n|  中文\\|甲 `<br>` **乙<BR />丙**<br/>尾  | 保留 |';
  const html = renderLocal(source);
  const position = /<td data-sourcepos="([^"]+)"/.exec(html)[1];
  const columns = new Set([...html.matchAll(/<br data-sourcepos="\d+:(\d+)-/g)].map(match => Number(match[1])));
  const cell = getCellDraft(source, position, columns);
  assert.equal(cell.value, '中文\\|甲 `<br>` **乙\n丙**\n尾');
  assert.equal(encodeCellDraft(cell, cell.value), source.slice(cell.start, cell.end));
  const encoded = encodeCellDraft(cell, '新增|内容\n' + cell.value);
  assert.equal(replaceRange(source, { ...cell, text: encoded }), source.replace('  中文', '  新增\\|内容<br>中文'));
  assert.equal(encodeCellDraft(cell, '一\n\n二'), '一<br><br>二');
});

test('显式空单元格可定位，省略单元格的源码坐标需要按列补全', () => {
  const { getCellDraft, encodeCellDraft } = require('../src/text.cjs');
  const text = '|a||b|';
  const cell = getCellDraft(text, '1:4-1:3', new Set());
  assert.equal(replaceRange(text, { ...cell, text: encodeCellDraft(cell, '一\n二') }), '|a|一<br>二|b|');
  assert.equal(getCellDraft('|a|', '1:2-1:0', new Set()), undefined);
});

test('编辑省略的单元格时按列补齐，未输入时保留原文', () => {
  const { getTableCellSlot } = require('../src/table.cjs');
  const { getCellDraft, encodeCellDraft } = require('../src/text.cjs');
  for (const [line, offset, expected] of [
    ['| 甲 |', 0, '| 甲 |  | 乙 |'],
    ['> 甲', 2, '> 甲 |  | 乙 |'],
    ['| x\\|y |', 0, '| x\\|y |  | 乙 |'],
  ]) {
    const range = getTableCellSlot(line, offset, 2);
    const cell = getCellDraft(line, '1:2-1:0', new Set(), range);
    assert.equal(encodeCellDraft(cell, ''), '');
    assert.equal(replaceRange(line, { ...range, text: encodeCellDraft(cell, '乙') }), expected);
  }
});

test('行列追加保留引用缩进、列对齐、转义竖线与多余列', () => {
  const { extendTable } = require('../src/table.cjs');
  const table = '> A | B\n> :- | -:\n> 甲\\|乙 | 二 | 额外\n> | 独 |';
  assert.equal(extendTable(table, [2, 2, 2], 2, 'row'), table + '\n> |  |  |');
  assert.equal(extendTable(table, [2, 2, 2], 2, 'column'),
    '> A | B | 列 3 |\n> :- | -: | --- |\n> 甲\\|乙 | 二 |  | 额外\n> | 独 |  |  |');
});

test('在表头下方和数据行之间插入，删除时保留引用和相邻行', () => {
  const { extendTable, removeTablePart } = require('../src/table.cjs');
  const source = '> | 甲 | 乙 |\n> | :--- | ---: |\n> | 一 | 二 |\n> | 三 | 四 |';
  for (const index of [1, 2, 3]) {
    const lines = source.split('\n');
    lines.splice(index + 1, 0, '> |  |  |');
    const inserted = extendTable(source, [2, 2, 2], 2, 'row', index);
    assert.equal(inserted, lines.join('\n'));
    assert.equal(removeTablePart(inserted, [2, 2, 2, 2], 2, 'row', index), source);
  }
  const header = source.split('\n').slice(0, 2).join('\n');
  const first = extendTable(header, [2], 2, 'row', 1);
  assert.equal(removeTablePart(first, [2, 2], 2, 'row', 1), header);
  assert.throws(() => removeTablePart(source, [2, 2, 2], 2, 'row', 0), RangeError);
  assert.throws(() => extendTable(source, [2, 2, 2], 2, 'row', 4), RangeError);
});

test('插入和删除中间列时同步处理表头、分隔行、转义和缺列', () => {
  const { extendTable, removeTablePart } = require('../src/table.cjs');
  const rows = [2, 2, 2];
  const source = '- | 甲 | 乙 | 丙 |\n  | :-- | :-: | --: |\n  | a\\|b | **中** | 末<br>行 | 多余 |\n  | 独 |';
  const middle = extendTable(source, rows, 3, 'column', 1);
  assert.equal(middle, '- | 甲 | 列 4 | 乙 | 丙 |\n  | :-- | --- | :-: | --: |\n  | a\\|b |  | **中** | 末<br>行 | 多余 |\n  | 独 |  |');
  assert.equal(removeTablePart(middle, rows, 4, 'column', 1), source);
  assert.equal(removeTablePart(source, rows, 3, 'column', 1),
    '- | 甲 | 丙 |\n  | :-- | --: |\n  | a\\|b | 末<br>行 | 多余 |\n  | 独 |');
  assert.equal(removeTablePart(source, rows, 3, 'column', 0).split('\n').at(-1), '  |  |');
  assert.throws(() => removeTablePart('| A |\n| --- |', [0], 1, 'column', 0), RangeError);
  assert.throws(() => removeTablePart(source, rows, 3, 'column', 3), RangeError);
});

test('无外侧竖线的表格在首列插入或缩为单列后仍能渲染', () => {
  const { extendTable, removeTablePart } = require('../src/table.cjs');
  const { renderLocal } = require('../src/render.cjs');
  const source = '甲 | 乙\n:-- | --:\n左 | 右\n独';
  const rows = [0, 0, 0];
  const inserted = renderLocal(extendTable(source, rows, 2, 'column', 0));
  assert.match(inserted, /<td [^>]*><\/td>[\s\S]*?>左<\/td>[\s\S]*?>右<\/td>/);
  const padded = '甲 |     乙 | 丙\n--- | --- | ---\n左 | # 中 | 右';
  const shifted = renderLocal(removeTablePart(padded, [0, 0], 3, 'column', 0));
  assert.match(shifted, />乙<\/th>/);
  assert.match(shifted, /># 中<\/td>/);
  for (const index of [0, 1]) {
    const html = renderLocal(removeTablePart(source, rows, 2, 'column', index));
    assert.equal(html.match(/<th /g)?.length, 1);
    assert.equal(html.match(/<td /g)?.length, 2);
    assert.ok(html.includes(index === 0 ? '>右</td>' : '>左</td>'));
  }
});
