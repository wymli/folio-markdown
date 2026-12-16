/*
 * Date: 2026-12-15
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 生成 GitLab 提示块并定位类型标记的编辑范围。
 */
const { getSourceRange } = require('./text.cjs');

const alertTypes = {
  note: { title: 'Note', label: '说明' },
  tip: { title: 'Tip', label: '技巧' },
  important: { title: 'Important', label: '重要' },
  caution: { title: 'Caution', label: '注意' },
  warning: { title: 'Warning', label: '警告' },
};

function formatAlert(type, body) {
  if (!Object.hasOwn(alertTypes, type)) throw new Error('提示块类型无效');
  if (!body.trim()) return '';
  const lines = body.split('\n').map(line => line ? '> ' + line : '>');
  return ['> [!' + type + ']', ...lines].join('\n');
}

function getAlertTypeEdit(source, position, type) {
  if (!Object.hasOwn(alertTypes, type)) return;
  const range = getSourceRange(source, position);
  if (!range) return;
  const match = /^(>{1,3}[ \t]+\[!)([a-z]+)\]/i.exec(source.slice(range.start, range.end));
  if (!match) return;
  const [, prefix, current] = match;
  const key = current.toLowerCase();
  if (!Object.hasOwn(alertTypes, key) || key === type) return;
  const start = range.start + prefix.length;
  let text = type;
  switch (current) {
    case key.toUpperCase(): text = type.toUpperCase(); break;
    case alertTypes[key].title: text = alertTypes[type].title; break;
  }
  return { start, end: start + current.length, text };
}

module.exports = { alertTypes, formatAlert, getAlertTypeEdit };
