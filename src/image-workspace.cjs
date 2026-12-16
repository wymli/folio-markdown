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
const { createTranslator } = require('./i18n.cjs');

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

async function findReferences(document, text, paths, { countAll = false, t = createTranslator('zh-CN') } = {}) {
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
    if (folder.uri.scheme !== 'file') throw new Error(t('workspace.virtualFolder'));
    const root = folder.uri.fsPath;
    for await (const file of walkFiles(root, markdownFile)) {
      if (file === current) continue;
      const source = await readFile(file, 'utf8');
      if (source.includes('\0') || source.includes('\ufffd')) throw new Error(t('workspace.unreadableFile', { file: relative(root, file) }));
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

async function addImageMoves(edit, workspace, paths, t = createTranslator('zh-CN')) {
  const { root, bin } = workspace;
  const batch = join(bin, Date.now() + '-' + randomUUID());
  for (const file of paths) {
    if (!await checkImagePath(file, root)) throw new Error(t('workspace.imageChanged'));
    const target = join(batch, relative(root, file));
    await mkdir(dirname(target), { recursive: true });
    edit.renameFile(vscode.Uri.file(file), vscode.Uri.file(target), { overwrite: false });
  }
}

async function planImageCleanup(context, document, text, edit, locale = 'zh-CN') {
  const t = createTranslator(locale);
  const workspace = getImageWorkspace(context, document.uri);
  if (!workspace) return 0;
  const paths = await findPastedImages(document.uri.fsPath, workspace.root);
  if (!paths.length) return 0;
  const getUses = await findReferences(document, text, paths, { t });
  const unused = paths.filter(path => !getUses(path).length);
  await addImageMoves(edit, workspace, unused, t);
  return unused.length;
}

async function confirmImageRemoval(context, document, snap, reference, edit, locale = 'zh-CN') {
  const t = createTranslator(locale);
  const workspace = getImageWorkspace(context, document.uri);
  if (!workspace) throw new Error(t('workspace.trustedOnly'));
  const file = resolveImagePath(document.uri.fsPath, workspace.root, reference.url);
  if (!file || !await checkImagePath(file, workspace.root)) {
    throw new Error(t('workspace.assetsOnly'));
  }
  const next = snap.text.slice(0, reference.start) + snap.text.slice(reference.end);
  const getUses = await findReferences(document, next, [file], { countAll: true, t });
  const uses = getUses(file);
  const locations = [...new Set(uses)].map(path => vscode.workspace.asRelativePath(vscode.Uri.file(path)));
  const label = uses.length ? t('image.removeRef') : t('image.removeFile');
  const detail = uses.length
    ? [t('workspace.otherRefsDetail', { count: uses.length }), ...locations.slice(0, 6)].join('\n')
    : t('workspace.trashDetail', { file: relative(workspace.root, file) });
  const choice = await vscode.window.showWarningMessage(
    uses.length ? t('workspace.imageInUseTitle') : t('workspace.deleteConfirmTitle'),
    { modal: true, detail },
    label,
  );
  if (choice !== label) return;
  if (document.version !== snap.version) throw new Error(t('status.docChangedReselectImage'));
  if (uses.length) return t('host.removedRef');
  const recheck = await findReferences(document, next, [file], { t });
  if (recheck(file).length) throw new Error(t('workspace.newRefsAdded'));
  await addImageMoves(edit, workspace, [file], t);
  return t('workspace.movedToTrash');
}

async function restoreImages(context, locale = 'zh-CN') {
  const t = createTranslator(locale);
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
  if (!items.length) return vscode.window.showInformationMessage(t('workspace.trashEmpty'));
  const selected = await vscode.window.showQuickPick(items.sort((a, b) => b.date - a.date), {
    canPickMany: true, title: t('workspace.restoreTitle'), placeHolder: t('workspace.restorePlaceholder'),
  });
  if (!selected?.length) return;
  const edit = new vscode.WorkspaceEdit();
  const targets = new Set();
  for (const { root, path, label } of selected) {
    const target = join(root, label);
    if (!isAssetPath(target, root)) throw new Error(t('workspace.restoreInvalidPath'));
    const key = getPathKey(target);
    if (targets.has(key)) throw new Error(t('workspace.restoreDuplicateTarget'));
    targets.add(key);
    try {
      await lstat(target);
      throw new Error(t('workspace.restoreFileExists'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    let directory = root;
    for (const segment of dirname(label).split(sep)) {
      directory = join(directory, segment);
      await createImageDirectory(directory);
    }
    if (await realpath(dirname(target)) !== join(await realpath(root), dirname(label))) throw new Error(t('workspace.restoreInvalidPath'));
    edit.renameFile(vscode.Uri.file(path), vscode.Uri.file(target), { overwrite: false });
  }
  if (!await vscode.workspace.applyEdit(edit)) throw new Error(t('workspace.restoreFailed'));
  vscode.window.setStatusBarMessage(t('workspace.restoredCount', { count: selected.length }), 3000);
}

module.exports = { getImageWorkspace, planImageCleanup, confirmImageRemoval, restoreImages };
