/*
 * Date: 2026-12-14
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: GPT-6
 * Agent: codex
 *
 * Description: 核对工作区内的图片引用，将可恢复的文件移动与文档修改一起提交。
 */
const vscode = require('vscode');
const { createHash, randomUUID } = require('node:crypto');
const { dirname, join, relative, sep } = require('node:path');
const { lstat, mkdir, readFile, readdir, realpath } = require('node:fs/promises');
const { checkImagePath, collectImageReferences, findPastedImages, isAssetPath, resolveImagePath } = require('./image-assets.cjs');
const { createImageDirectory } = require('./images.cjs');

const markdownFile = /\.(?:md|markdown|mdown|mdx|mkdn?|mkdown|mdwn|qmd|rmd)$/i;

function getImageWorkspace(context, uri) {
  if (uri.scheme !== 'file') return;
  if (!vscode.workspace.isTrusted || context.storageUri?.scheme !== 'file') return;
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (!folder || folder.uri.scheme !== 'file') return;
  const root = folder.uri.fsPath;
  const key = createHash('sha256').update(root).digest('hex').slice(0, 16);
  return { root, bin: join(context.storageUri.fsPath, 'image-trash', key) };
}

async function* walkFiles(folder, pattern) {
  const entries = await readdir(folder, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git') continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) yield* walkFiles(path, pattern);
    if (entry.isFile() && (!pattern || pattern.test(entry.name))) yield path;
  }
}

function getPathKey(path) {
  return path.normalize('NFC').toLowerCase();
}

async function findReferences(document, text, paths, { countAll = false } = {}) {
  const uses = new Map(paths.map(path => [getPathKey(path), []]));
  const getUses = path => uses.get(getPathKey(path));
  const current = document.uri.fsPath;
  function collectUses(file, root, source) {
    if (!/\.(?:png|jpe?g|gif|webp|avif|bmp|svg)|%|&#/i.test(source)) return;
    for (const target of collectImageReferences(source, file, root)) {
      getUses(target)?.push(file);
    }
  }
  collectUses(current, vscode.workspace.getWorkspaceFolder(document.uri).uri.fsPath, text);
  if (!countAll && paths.every(path => getUses(path).length)) return getUses;
  // 显式遍历也检查 .gitignore 中的草稿。其他文档的磁盘版本和未保存版本都保护图片。
  for (const folder of vscode.workspace.workspaceFolders) {
    if (folder.uri.scheme !== 'file') throw new Error('工作区包含无法检查的虚拟目录。');
    const root = folder.uri.fsPath;
    for await (const file of walkFiles(root, markdownFile)) {
      if (file === current) continue;
      const source = await readFile(file, 'utf8');
      if (source.includes('\0') || source.includes('\ufffd')) throw new Error('无法完整读取 ' + relative(root, file));
      collectUses(file, root, source);
    }
  }
  for (const doc of vscode.workspace.textDocuments) {
    const file = doc.uri.fsPath;
    if (doc.uri.scheme !== 'file' || file === current) continue;
    if (!doc.isDirty && markdownFile.test(file)) continue;
    if (doc.languageId !== 'markdown' && !markdownFile.test(file)) continue;
    const root = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath || dirname(file);
    collectUses(file, root, doc.getText());
  }
  return getUses;
}

async function addImageMoves(edit, workspace, paths) {
  const { root, bin } = workspace;
  const batch = join(bin, Date.now() + '-' + randomUUID());
  for (const file of paths) {
    if (!await checkImagePath(file, root)) throw new Error('图片已变更，请重试。');
    const target = join(batch, relative(root, file));
    await mkdir(dirname(target), { recursive: true });
    edit.renameFile(vscode.Uri.file(file), vscode.Uri.file(target), { overwrite: false });
  }
}

async function planImageCleanup(context, document, text, edit) {
  const workspace = getImageWorkspace(context, document.uri);
  if (!workspace) return 0;
  const paths = await findPastedImages(document.uri.fsPath, workspace.root);
  if (!paths.length) return 0;
  const getUses = await findReferences(document, text, paths);
  const unused = paths.filter(path => !getUses(path).length);
  await addImageMoves(edit, workspace, unused);
  return unused.length;
}

async function confirmImageRemoval(context, document, snap, reference, edit) {
  const workspace = getImageWorkspace(context, document.uri);
  if (!workspace) throw new Error('请在受信任的工作区中删除图片文件。');
  const file = resolveImagePath(document.uri.fsPath, workspace.root, reference.url);
  if (!file || !await checkImagePath(file, workspace.root)) {
    throw new Error('仅支持删除工作区 assets 目录中的本地图片。');
  }
  const next = snap.text.slice(0, reference.start) + snap.text.slice(reference.end);
  const getUses = await findReferences(document, next, [file], { countAll: true });
  const uses = getUses(file);
  const locations = [...new Set(uses)].map(path => vscode.workspace.asRelativePath(vscode.Uri.file(path)));
  const label = uses.length ? '仅删除引用' : '删除图片及引用';
  const detail = uses.length
    ? [`另有 ${uses.length} 处引用，图片文件将保留。`, ...locations.slice(0, 6)].join('\n')
    : relative(workspace.root, file) + '\n\n图片将移至 Folio 回收站，可通过命令「Folio Markdown: 恢复图片」找回。';
  const choice = await vscode.window.showWarningMessage(uses.length ? '图片仍在使用' : '删除图片及引用？',
    { modal: true, detail }, label);
  if (choice !== label) return;
  if (document.version !== snap.version) throw new Error('文档已更改，请重新选择图片。');
  if (uses.length) return '已删除引用';
  const recheck = await findReferences(document, next, [file]);
  if (recheck(file).length) throw new Error('图片新增了其他引用，已保留文件和引用。');
  await addImageMoves(edit, workspace, [file]);
  return '图片已移至 Folio 回收站';
}

async function restoreImages(context) {
  const items = [];
  for (const folder of vscode.workspace.workspaceFolders || []) {
    const workspace = getImageWorkspace(context, folder.uri);
    if (!workspace) continue;
    const { root, bin } = workspace;
    let batches;
    try {
      batches = await readdir(bin, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const batch of batches) {
      if (!batch.isDirectory()) continue;
      const directory = join(bin, batch.name);
      const date = new Date(Number(batch.name.split('-')[0]));
      for await (const path of walkFiles(directory)) {
        const label = relative(directory, path);
        items.push({ label, description: folder.name + ' · ' + date.toLocaleString(), date, root, path });
      }
    }
  }
  if (!items.length) return vscode.window.showInformationMessage('当前工作区的 Folio 回收站为空。');
  const selected = await vscode.window.showQuickPick(items.sort((a, b) => b.date - a.date), {
    canPickMany: true, title: '恢复图片', placeHolder: '选择要恢复到原位置的图片',
  });
  if (!selected?.length) return;
  const edit = new vscode.WorkspaceEdit();
  const targets = new Set();
  for (const { root, path, label } of selected) {
    const target = join(root, label);
    if (!isAssetPath(target, root)) throw new Error('恢复路径无效。');
    const key = getPathKey(target);
    if (targets.has(key)) throw new Error('同一张图片请选择一个版本。');
    targets.add(key);
    try {
      await lstat(target);
      throw new Error('原位置已有同名文件，已保留回收站中的图片。');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    let directory = root;
    for (const segment of dirname(label).split(sep)) {
      directory = join(directory, segment);
      await createImageDirectory(directory);
    }
    if (await realpath(dirname(target)) !== join(await realpath(root), dirname(label))) throw new Error('恢复路径无效。');
    edit.renameFile(vscode.Uri.file(path), vscode.Uri.file(target), { overwrite: false });
  }
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('恢复失败，请检查原位置是否存在同名文件。');
  vscode.window.setStatusBarMessage(`已恢复 ${selected.length} 张图片`, 3000);
}

module.exports = { getImageWorkspace, planImageCleanup, confirmImageRemoval, restoreImages };
