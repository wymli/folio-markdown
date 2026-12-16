/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 对照公开 GitLab 仓库文档的源码与实际页面内容。
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { parseFragment } from 'parse5';
import renderer from '../src/render.cjs';

const run = promisify(execFile);
async function readPublicFile(url) {
  const { stdout } = await run('curl', ['--fail', '--silent', '--show-error', '--location',
    '--retry', '2', '--max-time', '45', url], { maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

function findElements(node, matches) {
  const children = node.childNodes || [];
  return (matches(node) ? [node] : []).concat(...children.map(child => findElements(child, matches)));
}

function getText(node) {
  return node.value ?? (node.childNodes || []).map(getText).join('');
}

function getAttribute(node, name) {
  return node?.attrs?.find(attr => attr.name === name)?.value;
}

function getSemantics(html) {
  const root = parseFragment(html);
  const headings = findElements(root, node => /^h[1-6]$/.test(node.tagName)).map(node => ({
    level: node.tagName, text: getText(node).trim(),
    anchor: getAttribute(node, 'id') ?? getAttribute(findElements(node, child => child.tagName === 'a')[0], 'id'),
  }));
  const cells = findElements(root, node => ['td', 'th'].includes(node.tagName)).map(node => ({
    type: node.tagName, text: getText(node).trim(),
    alignment: getAttribute(node, 'align') ?? /text-align:\s*(left|right|center)/.exec(getAttribute(node, 'style'))?.[1],
  }));
  const blocks = findElements(root, node => node.tagName === 'pre').map(node => getText(node).trim());
  return { headings, cells, blocks };
}

for (const path of ['README.md', 'doc/user/markdown.md']) {
  const [source, response] = await Promise.all([
    readPublicFile('https://raw.githubusercontent.com/gitlabhq/gitlabhq/v18.7.6/' + path),
    readPublicFile('https://gitlab.com/gitlab-org/gitlab/-/blob/v18.7.6-ee/' + path + '?format=json&viewer=rich'),
  ]);
  const page = JSON.parse(response);
  const blob = createHash('sha1').update('blob ' + Buffer.byteLength(source) + '\0').update(source).digest('hex');
  assert.equal(blob, page.id, path + ' · 源文件版本');
  const expected = getSemantics(page.html);
  const local = getSemantics(renderer.renderLocal(source));
  assert.deepEqual(local.headings, expected.headings, path + ' · 标题层级与锚点');
  assert.deepEqual(local.cells, expected.cells, path + ' · 表格单元格与对齐');
  assert.equal(local.blocks.length, expected.blocks.length, path + ' · 代码块总数');
  let compared = 0;
  local.blocks.forEach((block, index) => {
    // GitLab 实例处理仓库 Include 时会改写代码块中的引用行。
    if (/^::include\{file=/m.test(block)) return;
    assert.equal(block, expected.blocks[index], path + ' · 第 ' + (index + 1) + ' 个代码块');
    compared++;
  });
  console.log(path + ' · ' + local.headings.length + ' 个标题、' + local.cells.length +
    ' 个表格单元格、' + compared + ' 个代码块与 GitLab 页面一致');
}
