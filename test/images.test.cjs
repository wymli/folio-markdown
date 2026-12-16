/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 验证粘贴图片的保存路径、格式、并发写入和 Markdown 引用。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { savePastedImages } = require('../src/images.cjs');
const { renderLocal } = require('../src/render.cjs');
const { getImageReference, resolveImagePath, collectImageReferences, findPastedImages, checkImagePath } = require('../src/image-assets.cjs');

const timestamp = '20261214170509';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

async function createFolder(t) {
  const folder = await mkdtemp(join(tmpdir(), 'folio-images-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

test('按当前文档名保存图片，链接保留中文并转义 Markdown 特殊字符', async t => {
  const folder = await createFolder(t);
  const name = '项目 v1.1 (#1)%';
  const file = join(folder, name + '.markdown');
  const [link] = await savePastedImages(file, 'perFile', timestamp, [Uint8Array.from(png).buffer]);
  assert.equal(link, '![图片](assets/项目%20v1.1%20%28%231%29%25/20261214170509.png)');
  const src = renderLocal(link).match(/<img [^>]*src="([^"]+)"/)[1];
  assert.equal(decodeURIComponent(src), 'assets/' + name + '/' + timestamp + '.png');
  assert.deepEqual(await readFile(join(folder, decodeURIComponent(src))), png);
});

test('共享目录按图片内容选择扩展名，同秒连续粘贴保留每张图片', async t => {
  const folder = await createFolder(t);
  const file = join(folder, '说明.md');
  const links = await savePastedImages(file, 'shared', timestamp, [png, jpeg, png]);
  assert.deepEqual(links, ['.png', '.jpg', '-1.png'].map(suffix =>
    '![图片](assets/' + timestamp + suffix + ')'));
  assert.deepEqual(await readFile(join(folder, 'assets', timestamp + '.jpg')), jpeg);
  assert.deepEqual(await readFile(join(folder, 'assets', timestamp + '-1.png')), png);
});

test('已有文件和并发粘贴使用各自独立的文件名', async t => {
  const folder = await createFolder(t);
  const assets = join(folder, 'assets');
  await mkdir(assets);
  const existing = join(assets, timestamp + '.png');
  await writeFile(existing, '已有内容');
  const links = await Promise.all(['甲.md', '乙.md'].map(name =>
    savePastedImages(join(folder, name), 'shared', timestamp, [png])));
  assert.equal(await readFile(existing, 'utf8'), '已有内容');
  assert.deepEqual(links.flat().sort(), [1, 2].map(n => '![图片](assets/' + timestamp + '-' + n + '.png)'));
});

test('保存前检查所有图片、时间戳和目录设置', async t => {
  const folder = await createFolder(t);
  const file = join(folder, '说明.md');
  await assert.rejects(savePastedImages(file, 'shared', timestamp, [png, Buffer.from('text')]), /PNG/);
  await assert.rejects(savePastedImages(file, 'shared', '../20261214170509', [png]), /时间/);
  await assert.rejects(savePastedImages(file, '../', timestamp, [png]), /目录/);
  await assert.rejects(savePastedImages(join(folder, '...md'), 'perFile', timestamp, [png]), /文件名/);
  assert.deepEqual(await readdir(folder), []);
});

test('资源目录的符号链接不能将粘贴的文件重定向到其他目录', async t => {
  const folder = await createFolder(t);
  const other = await createFolder(t);
  await symlink(other, join(folder, 'assets'), 'junction');
  await assert.rejects(savePastedImages(join(folder, '说明.md'), 'perFile', timestamp, [png]), /目录/);
  assert.deepEqual(await readdir(other), []);
});

test('按点击位置删除正文、引用式和表格图片，保留其他标记', () => {
  const text = '中![一](a.png)文![二][b]\n\n[b]: assets/b.png\n\n| 截图 |\n| --- |\n| \\| ![三](assets/c.png "标题") |';
  const positions = [...renderLocal(text).matchAll(/<img data-sourcepos="([^"]+)"/g)].map(match => match[1]);
  assert.equal(positions.length, 3);
  const refs = positions.map(pos => getImageReference(text, pos));
  assert.deepEqual(refs.map(ref => ref.url), ['a.png', 'assets/b.png', 'assets/c.png']);
  assert.deepEqual(refs.map(ref => text.slice(ref.start, ref.end)), ['![一](a.png)', '![二][b]', '![三](assets/c.png "标题")']);
  assert.throws(() => getImageReference(text, '1:1-1:90'), /图片位置/);
});

test('引用检查覆盖相对路径、根路径、引用定义、普通链接和 HTML', async t => {
  const root = await createFolder(t);
  const source = join(root, 'docs/说明.md');
  const target = join(root, 'assets/测试 图.png');
  const text = [
    '![1](../assets/测试%20图.png?raw=1#x) ![2][图]', '',
    '[图]: </assets/测试 图.png>', '', '[原图](../assets/%E6%B5%8B%E8%AF%95%20图.png)',
    '', '<img src="../assets/测试 图.png">', '', '`![示例](../assets/测试%20图.png)`',
  ].join('\n');
  const refs = collectImageReferences(text, source, root);
  assert.deepEqual(refs, Array(4).fill(target));
  for (const url of ['https://example.com/assets/a.png', '//example.com/a.png', 'data:image/png;base64,42']) {
    assert.equal(resolveImagePath(source, root, url), undefined);
  }
});

test('清理范围只包含同级共享和当前文档的时间戳图片，忽略链接及其他文件', async t => {
  const root = await createFolder(t);
  const file = join(root, '说明.md');
  const assets = join(root, 'assets');
  await savePastedImages(file, 'perFile', timestamp, [png, png]);
  await savePastedImages(file, 'shared', timestamp, [jpeg]);
  await savePastedImages(join(root, '其他.md'), 'perFile', timestamp, [png]);
  await writeFile(join(assets, 'logo.png'), png);
  await writeFile(join(assets, timestamp + '.png'), '普通文件');
  await symlink(join(assets, 'logo.png'), join(assets, timestamp + '-2.png'));
  const paths = await findPastedImages(file, root);
  assert.deepEqual(paths.sort(), [
    join(assets, timestamp + '.jpg'), join(assets, '说明', timestamp + '.png'),
    join(assets, '说明', timestamp + '-1.png'),
  ].sort());
  assert.equal(await checkImagePath(join(assets, timestamp + '-2.png'), root), false);
  assert.equal(await checkImagePath(join(root, 'logo.png'), root), false);
  const other = await createFolder(t);
  await symlink(assets, join(other, 'assets'), 'junction');
  assert.deepEqual(await findPastedImages(join(other, '说明.md'), other), []);
});
