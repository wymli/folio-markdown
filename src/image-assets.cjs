/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 定位 Markdown 图片引用，核对资源目录和图片文件。
 */
const { dirname, isAbsolute, join, parse, relative, resolve, sep } = require('node:path');
const { lstat, open, readdir, realpath } = require('node:fs/promises');
const { SAXParser } = require('parse5-sax-parser');
const { parseLocal, renderLocal } = require('./render.cjs');
const { getCellOffsets, getSourceRange } = require('./text.cjs');
const { getImageExtension } = require('./images.cjs');

function getImageReference(text, position) {
  const { nodes } = parseLocal(text);
  const node = nodes.find(({ data }) => {
    if (!data.value.Image) return false;
    const { start, end } = data.sourcepos;
    return position === `${start.line}:${start.column}-${end.line}:${end.column}`;
  });
  const error = new Error('图片位置已变更，请重新选择图片。');
  if (!node) throw error;
  let parent = nodes[node.parent];
  while (parent && parent.data.value !== 'TableCell') parent = nodes[parent.parent];
  if (parent) {
    const cell = parent.data.sourcepos;
    const { start, end } = node.data.sourcepos;
    const line = Buffer.from(text.split('\n')[start.line - 1]);
    const offset = getCellOffsets(line, cell.start.column - 1, cell.end.column);
    position = `${start.line}:${offset(start.column - 1) + 1}-${end.line}:${offset(end.column)}`;
  }
  const range = getSourceRange(text, position);
  if (!range || !/^!\[.*(?:\]|\))$/s.test(text.slice(range.start, range.end))) throw error;
  return { ...range, url: node.data.value.Image.url };
}

function resolveImagePath(file, root, url) {
  if (!url || /^(?:[\w+.-]+:|[/\\]{2}|#)/.test(url)) return;
  let path;
  try {
    path = decodeURIComponent(url.split(/[?#]/, 1)[0]);
  } catch {
    return;
  }
  if (!path || path.includes('\0')) return;
  return path.startsWith('/') ? resolve(root, '.' + path) : resolve(dirname(file), path);
}

function collectImageReferences(text, file, root) {
  const result = [];
  function addReference(url) {
    const path = resolveImagePath(file, root, url);
    if (path) result.push(path);
  }
  // 使用与预览一致的渲染结果，涵盖引用式链接、HTML 和 JSON 表格中的图片。
  const parser = new SAXParser();
  parser.on('startTag', ({ attrs }) => {
    for (const { name, value } of attrs) {
      if (['src', 'href', 'poster'].includes(name)) addReference(value);
    }
  });
  parser.end(renderLocal(text));
  return result;
}

function isAssetPath(path, root) {
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel.split(sep)[0] === '..') return false;
  return rel.split(sep).slice(0, -1).includes('assets');
}

async function checkImagePath(path, root) {
  if (!isAssetPath(path, root) || !/\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(path)) return false;
  try {
    if (!(await lstat(path)).isFile()) return false;
    return await realpath(path) === join(await realpath(root), relative(root, path));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function findPastedImages(file, root) {
  const { dir, name } = parse(file);
  if (!name || name === '.' || name === '..') return [];
  const assets = join(dir, 'assets');
  const results = [];
  for (const folder of [assets, join(assets, name)]) {
    let entries;
    try {
      if (!(await lstat(folder)).isDirectory()) continue;
      entries = await readdir(folder, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/^\d{14}(?:-\d+)?\.(png|jpg)$/.test(entry.name)) continue;
      const path = join(folder, entry.name);
      if (!await checkImagePath(path, root)) continue;
      const handle = await open(path, 'r');
      try {
        const header = Buffer.alloc(8);
        await handle.read(header);
        if (entry.name.endsWith('.' + getImageExtension(header))) results.push(path);
      } finally {
        await handle.close();
      }
    }
  }
  return results;
}

module.exports = { getImageReference, resolveImagePath, collectImageReferences, findPastedImages, checkImagePath, isAssetPath };
