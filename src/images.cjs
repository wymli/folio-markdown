/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 在 Markdown 文件旁保存粘贴的图片并生成相对路径引用。
 */
const { lstat, mkdir, open, unlink } = require('node:fs/promises');
const { join, parse } = require('node:path');

const signatures = [
  { extension: 'png', header: Buffer.from('89504e470d0a1a0a', 'hex') },
  { extension: 'jpg', header: Buffer.from('ffd8ff', 'hex') },
];

function getImageExtension(bytes) {
  return signatures.find(({ header }) => bytes.subarray(0, header.length).equals(header))?.extension;
}

function readImage(data) {
  if (!(data instanceof ArrayBuffer || data instanceof Uint8Array)) throw new Error('无法读取剪贴板图片。');
  const bytes = Buffer.from(data);
  const extension = getImageExtension(bytes);
  if (!extension) throw new Error('请粘贴 PNG 或 JPEG 图片。');
  return { bytes, extension };
}

async function createImageDirectory(directory) {
  try {
    await mkdir(directory);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (!(await lstat(directory)).isDirectory()) throw new Error('图片目录已被文件或符号链接占用。');
  }
}

async function createImageFile(directory, timestamp, extension) {
  for (let index = 0; ; index++) {
    const name = timestamp + (index ? '-' + index : '') + '.' + extension;
    try {
      return { name, file: await open(join(directory, name), 'wx') };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

function encodeSegment(name) {
  return name.replace(/[\x00-\x20"#%&()<>?[\]\\|\x60]/g,
    char => '%' + char.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase());
}

async function savePastedImages(documentPath, layout, timestamp, images, locale = 'zh-CN') {
  if (typeof timestamp !== 'string' || !/^\d{14}$/.test(timestamp)) throw new Error('图片时间格式无效。');
  if (!Array.isArray(images) || !images.length) throw new Error('剪贴板中没有可用的图片。');
  const files = images.map(readImage);
  const { dir, name } = parse(documentPath);
  const segments = ['assets'];
  switch (layout) {
    case 'perFile':
      if (!name || name === '.' || name === '..') throw new Error('请先为 Markdown 文档设置有效的文件名。');
      segments.push(name);
      break;
    case 'shared': break;
    default: throw new Error('图片目录设置无效。');
  }
  let directory = dir;
  for (const segment of segments) {
    directory = join(directory, segment);
    await createImageDirectory(directory);
  }
  const saved = [];
  try {
    for (const { bytes, extension } of files) {
      const { name, file } = await createImageFile(directory, timestamp, extension);
      saved.push(name);
      try {
        await file.writeFile(bytes);
      } finally {
        await file.close();
      }
    }
  } catch (error) {
    await Promise.all(saved.map(file => unlink(join(directory, file))));
    throw error;
  }
  const prefix = segments.map(encodeSegment).join('/');
  const alt = locale === 'en' ? 'Image' : '图片';
  return saved.map(file => '![' + alt + '](' + prefix + '/' + file + ')');
}

module.exports = { savePastedImages, getImageExtension, createImageDirectory };
