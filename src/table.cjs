/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra
 * Agent: codex
 *
 * Description: 定位 Markdown 表格单元格，并保留原有行、列和对齐格式。
 */
function readTableRow(line, offset) {
  // 容器前缀只含 Markdown 的 ASCII 缩进、引用符或列表标记。
  const start = offset + line.slice(offset).match(/^[ \t]*/)[0].length;
  const end = line.trimEnd().length;
  const cells = [];
  const opened = line[start] === '|';
  let left = opened ? start + 1 : start;
  let closed = false;
  for (let index = left; index < end; index++) {
    if (line[index] !== '|' || line[index - 1] === '\\') continue;
    cells.push({ start: left, end: index });
    left = index + 1;
    closed = left === end;
  }
  if (!closed) cells.push({ start: left, end });
  return { cells, start, end, opened, closed };
}

function getColumnSlot(row, index) {
  const next = row.cells[index];
  if (next) return { start: next.start, prefix: ' ', suffix: ' |' };
  const missing = index - row.cells.length;
  return { start: row.end, prefix: (row.closed ? '' : ' |') + '  |'.repeat(missing) + ' ', suffix: ' |' };
}

function getTableCellSlot(line, offset, index) {
  const row = readTableRow(line, offset);
  const cell = row.cells[index];
  if (cell) return cell;
  const slot = getColumnSlot(row, index);
  return { ...slot, end: slot.start };
}

function updateColumns(lines, rows, change) {
  const offsets = [rows[0], lines[1].match(/^[> \t]*/)[0].length, ...rows.slice(1)];
  return lines.map((line, index) => change(line, readTableRow(line, offsets[index]), index)).join('\n');
}

function validateTableIndex(index, min, max) {
  if (!Number.isInteger(index) || index < min || index > max) throw new RangeError('所选行列超出表格范围。');
}

function extendTable(source, rows, width, axis, index = axis === 'row' ? rows.length : width, columnLabelPrefix = '列 ') {
  const lines = source.split('\n');
  if (axis === 'row') {
    validateTableIndex(index, 1, rows.length);
    const indentation = lines[1].match(/^[> \t]*/)[0];
    lines.splice(index + 1, 0, indentation + '|' + '  |'.repeat(width));
    return lines.join('\n');
  }
  validateTableIndex(index, 0, width);
  const values = [columnLabelPrefix + (width + 1), '---'];
  return updateColumns(lines, rows, (line, row, lineIndex) => {
    const value = values[lineIndex] || '';
    if (!index && !row.opened) {
      return line.slice(0, row.start) + '| ' + value + ' | ' + line.slice(row.start);
    }
    const slot = getColumnSlot(row, index);
    return line.slice(0, slot.start) + slot.prefix + value + slot.suffix + line.slice(slot.start);
  });
}

function removeTablePart(source, rows, width, axis, index) {
  const lines = source.split('\n');
  if (axis === 'row') {
    validateTableIndex(index, 1, rows.length - 1);
    lines.splice(index + 1, 1);
    return lines.join('\n');
  }
  if (width <= 1) throw new RangeError('表格需要保留至少一列。');
  validateTableIndex(index, 0, width - 1);
  return updateColumns(lines, rows, (line, row) => {
    const cells = row.cells.map(cell => line.slice(cell.start, cell.end));
    cells.splice(index, 1);
    if (!cells.length) cells.push('  ');
    // 新首列可能以缩进或 Markdown 标记开头。外侧竖线同时保护单列和边缘空单元格。
    const left = row.opened || index === 0 || width === 2 || !cells[0].trim() ? '|' : '';
    const right = row.closed || width === 2 || !cells.at(-1).trim() ? '|' : '';
    return line.slice(0, row.start) + left + cells.join('|') + right + line.slice(row.end);
  });
}

function getBlockSpacing(text, offset) {
  const left = text.slice(0, offset);
  const right = text.slice(offset);
  const padding = length => '\n'.repeat(Math.max(0, 2 - length));
  return {
    prefix: left && left !== '\uFEFF' ? padding(left.match(/\n*$/)[0].length) : '',
    suffix: right.trim() ? padding(right.match(/^\n*/)[0].length) : '',
  };
}

module.exports = { getTableCellSlot, extendTable, removeTablePart, getBlockSpacing };
