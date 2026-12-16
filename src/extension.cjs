/*
 * Date: 2026-12-11
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gpt-6.2-astra @xhigh
 * Agent: codex
 *
 * Description: 注册 VS Code 编辑器、同步文档并生成本地预览。
 */
const vscode = require('vscode');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { posix } = require('node:path');
const { renderLocal } = require('./render.cjs');
const { collectHeadings, getContentsEdit, hasManagedContents } = require('./contents.cjs');
const { readDiffBaselines } = require('./git-diff.cjs');
const { optimizeMarkdown } = require('./optimize.cjs');
const { savePastedImages } = require('./images.cjs');
const { getImageReference } = require('./image-assets.cjs');
const { getImageWorkspace, planImageCleanup, confirmImageRemoval, restoreImages } = require('./image-workspace.cjs');
const { getDifference } = require('./text.cjs');
const { SUPPORTED_LANGUAGES, resolveLocale, createTranslator } = require('./i18n.cjs');

const viewType = 'folio.markdown';

function getSnapshot(document) {
  return { version: document.version, text: document.getText().replace(/\r\n/g, '\n') };
}

function getPosition(text, offset) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return new vscode.Position(line, offset - before.lastIndexOf('\n') - 1);
}

function resolveDocumentLink(uri, href) {
  if (!href || /^[\\/]{2}/.test(href)) return;
  if (/^(https?:|mailto:)/i.test(href)) return vscode.Uri.parse(href);
  if (/^[a-z][\w+.-]*:/i.test(href)) return;
  const link = vscode.Uri.parse(href);
  const folder = vscode.workspace.getWorkspaceFolder(uri)?.uri || vscode.Uri.joinPath(uri, '..');
  const base = href.startsWith('/') ? folder : vscode.Uri.joinPath(uri, '..');
  const target = vscode.Uri.joinPath(base, link.path.replace(/^\/+/, ''));
  const relative = posix.relative(folder.path, target.path);
  if (relative === '..' || relative.startsWith('../')) return;
  return target.with({ fragment: link.fragment });
}

async function loadWebview(extensionUri, webview, trusted, locale) {
  const dir = vscode.Uri.joinPath(extensionUri, 'dist', 'web');
  const template = await readFile(vscode.Uri.joinPath(dir, 'editor.html').fsPath, 'utf8');
  const nonce = randomBytes(18).toString('base64');
  return template.replaceAll('{{lang}}', locale).replaceAll('{{nonce}}', nonce).replaceAll('{{csp}}', webview.cspSource)
    .replaceAll('{{media}}', trusted ? 'https: http:' : '')
    .replaceAll('{{assets}}', webview.asWebviewUri(dir).toString());
}

function activate(context) {
  const themes = context.extension.packageJSON.contributes.configuration.properties['folio.theme'].enum;
  const sessions = new Set();
  const getUri = uri => uri || [...sessions].find(s => s.panel.active)?.uri || vscode.window.activeTextEditor?.document.uri;
  const showError = error => vscode.window.showErrorMessage(error.message || String(error));

  async function resolveCustomTextEditor(document, panel) {
    const uri = document.uri;
    const foldsKey = 'foldedHeadings:' + uri.toString();
    const directory = vscode.Uri.joinPath(uri, '..');
    const root = vscode.workspace.getWorkspaceFolder(uri)?.uri || directory;
    const assets = vscode.Uri.joinPath(context.extensionUri, 'dist', 'web');
    const webview = panel.webview;
    webview.options = { enableScripts: true, localResourceRoots: [assets, root] };
    const post = message => webview.postMessage(message);
    function createEdit(source, { start, end, text }) {
      const edit = new vscode.WorkspaceEdit();
      edit.replace(uri, new vscode.Range(getPosition(source, start), getPosition(source, end)), text);
      return edit;
    }
    function applyChange(source, change) {
      return vscode.workspace.applyEdit(createEdit(source, change));
    }
    const subscriptions = [];
    let renderTimer;
    let preview;
    let ready = false;
    const readTheme = () => vscode.workspace.getConfiguration('folio').get('theme', 'auto');
    const readLanguage = () => vscode.workspace.getConfiguration('folio').get('language', 'auto');
    const readLocale = () => resolveLocale(readLanguage(), vscode.env.language);
    const t = (key, params) => createTranslator(readLocale())(key, params);
    function sendSettings() {
      post({ type: 'settings', theme: readTheme(), language: readLanguage(), locale: readLocale(),
        localDir: webview.asWebviewUri(directory).toString().replace(/\/?$/, '/'),
        localRoot: webview.asWebviewUri(root).toString().replace(/\/?$/, '/'),
        trusted: vscode.workspace.isTrusted, manageImages: !!getImageWorkspace(context, uri) });
    }
    function getPreview(snap) {
      if (preview?.version === snap.version) return preview;
      const html = renderLocal(snap.text);
      const headings = collectHeadings(html);
      const canExport = headings.length > 0 || hasManagedContents(snap.text);
      preview = { version: snap.version, html, headings, canExport };
      return preview;
    }
    function scheduleRender(delay = 0) {
      clearTimeout(renderTimer);
      if (!ready) return;
      renderTimer = setTimeout(() => {
        const snap = getSnapshot(document);
        try {
          post({ type: 'render', ...getPreview(snap) });
        } catch (error) {
          post({ type: 'renderError', version: snap.version, message: error.message });
        }
      }, delay);
    }
    const session = { uri, panel };
    sessions.add(session);
    subscriptions.push(vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document !== document || !event.contentChanges.length || !ready) return;
      post({ type: 'document', ...getSnapshot(document) });
      scheduleRender(35);
    }), vscode.workspace.onDidSaveTextDocument(saved => {
      if (saved === document && ready) post({ type: 'saved', version: document.version });
    }), vscode.workspace.onDidChangeConfiguration(event => {
      if (ready && (event.affectsConfiguration('folio.theme', uri) || event.affectsConfiguration('folio.language', uri))) {
        sendSettings();
      }
    }));
    async function handleMessage(message) {
      switch (message.type) {
        case 'ready':
          ready = true;
          post({ type: 'foldedHeadings', ids: context.workspaceState.get(foldsKey, []) });
          post({ type: 'splitPreferences', layout: context.globalState.get('split.layout'),
            stacked: context.globalState.get('split.stacked'), sideBySide: context.globalState.get('split.sideBySide') });
          sendSettings();
          post({ type: 'document', ...getSnapshot(document) });
          scheduleRender();
          return;
        case 'foldedHeadings':
          if (!Array.isArray(message.ids) || !message.ids.every(id => typeof id === 'string')) return;
          return context.workspaceState.update(foldsKey, message.ids.length ? message.ids : undefined);
        case 'splitPreference': {
          const { key, value } = message;
          switch (key) {
            case 'layout':
              if (!['stacked', 'sideBySide'].includes(value)) return;
              break;
            case 'stacked': case 'sideBySide':
              if (!Number.isFinite(value) || value <= 0 || value >= 100) return;
              break;
            default: return;
          }
          return context.globalState.update('split.' + key, value);
        }
        case 'theme':
          if (themes.includes(message.value)) {
            await vscode.workspace.getConfiguration('folio').update('theme', message.value, vscode.ConfigurationTarget.Global);
          }
          return;
        case 'language':
          if (SUPPORTED_LANGUAGES.includes(message.value)) {
            await vscode.workspace.getConfiguration('folio').update('language', message.value, vscode.ConfigurationTarget.Global);
          }
          return;
        case 'retry': return scheduleRender();
        case 'requestDiff': {
          const snap = getSnapshot(document);
          const current = getPreview(snap);
          const filePath = uri.scheme === 'file' ? uri.fsPath : null;
          const baselines = await readDiffBaselines(filePath, snap.text);
          const buildSide = text => {
            if (text == null) return { text: null, html: null, headings: [] };
            if (text === snap.text) return { text, html: current.html, headings: current.headings };
            const html = renderLocal(text);
            return { text, html, headings: collectHeadings(html) };
          };
          const head = buildSide(baselines.headText);
          const disk = buildSide(baselines.diskText);
          return post({
            type: 'diffData',
            id: message.id,
            version: snap.version,
            inGit: baselines.inGit,
            untracked: baselines.untracked,
            hasUnsaved: baselines.hasUnsaved,
            currentText: snap.text,
            currentHtml: current.html,
            currentHeadings: current.headings,
            headText: head.text,
            headHtml: head.html,
            headHeadings: head.headings,
            diskText: disk.text,
            diskHtml: disk.html,
            diskHeadings: disk.headings,
          });
        }
        case 'optimizeSettings':
          return vscode.commands.executeCommand('workbench.action.openSettings', 'folio.optimize');
        case 'optimize': {
          const snap = getSnapshot(document);
          const locale = readLocale();
          try {
            if (message.version !== snap.version) throw new Error(t('host.docChangedReoptimize'));
            const config = vscode.workspace.getConfiguration('folio.optimize', uri);
            const result = optimizeMarkdown(snap.text, {
              brackets: config.get('brackets', true),
              spacing: config.get('spacing', true),
              blankLines: config.get('blankLines', true),
              replacements: config.get('replacements', []),
            });
            const changed = result !== snap.text;
            const change = changed && getDifference(snap.text, result);
            let edit = changed ? createEdit(snap.text, change) : new vscode.WorkspaceEdit();
            let count = 0;
            let warning;
            if (config.get('unusedImages', true)) {
              try {
                count = await planImageCleanup(context, document, result, edit, locale);
              } catch (error) {
                edit = changed ? createEdit(snap.text, change) : new vscode.WorkspaceEdit();
                warning = t('host.skippedImageCleanup', { reason: error.message });
              }
            }
            if (document.version !== snap.version) throw new Error(t('host.docChangedReoptimize'));
            if ((changed || count) && !await vscode.workspace.applyEdit(edit)) throw new Error(t('host.optimizeApplyFailed'));
            const summary = [
              changed && t('host.optimizedText'),
              count && t('host.cleanedImages', { count }),
              warning,
            ].filter(Boolean);
            post({ type: 'optimizeResult', message: summary.join(t('host.listSeparator')) || t('host.noOptimizeNeeded'), error: !!warning });
          } catch (error) {
            post({ type: 'optimizeResult', message: error.message, error: true });
          }
          return;
        }
        case 'copyImageReference':
        case 'removeImage': {
          const snap = getSnapshot(document);
          const locale = readLocale();
          try {
            if (message.version !== snap.version) throw new Error(t('status.docChangedReselectImage'));
            const reference = getImageReference(snap.text, message.position);
            if (message.type === 'copyImageReference') {
              await vscode.env.clipboard.writeText(snap.text.slice(reference.start, reference.end));
              return post({ type: 'imageResult', message: t('host.copiedImageRef') });
            }
            const edit = createEdit(snap.text, { ...reference, text: '' });
            const status = message.file === true
              ? await confirmImageRemoval(context, document, snap, reference, edit, locale)
              : t('host.removedRef');
            if (!status) return;
            if (document.version !== snap.version) throw new Error(t('status.docChangedReselectImage'));
            if (!await vscode.workspace.applyEdit(edit)) throw new Error(t('host.deleteFailed'));
            post({ type: 'imageResult', message: status });
          } catch (error) {
            post({ type: 'imageResult', message: error.message, error: true });
          }
          return;
        }
        case 'pasteImages': {
          const { id, timestamp, images } = message;
          try {
            if (uri.scheme !== 'file') throw new Error(t('host.saveFileFirst'));
            const layout = vscode.workspace.getConfiguration('folio.imagePaste', uri).get('directory', 'perFile');
            const links = await savePastedImages(uri.fsPath, layout, timestamp, images, readLocale());
            return post({ type: 'pasteResult', id, links });
          } catch (error) {
            const reason = error.code ? t('host.writeImageFailed') : error.message;
            return post({ type: 'pasteResult', id, error: reason });
          }
        }
        case 'copySelection':
        case 'copyCell': {
          const { id, text } = message;
          if (typeof text !== 'string' || !text) return;
          try {
            await vscode.env.clipboard.writeText(text);
          } catch (error) {
            console.error('Folio clipboard write failed', error);
            vscode.window.setStatusBarMessage(t('status.copyFailed'), 3000);
            return post({ type: 'copyResult', id, error: true });
          }
          vscode.window.setStatusBarMessage(message.type === 'copyCell' ? t('host.copiedCell') : t('host.copiedSelection'), 1500);
          return post({ type: 'copyResult', id });
        }
        case 'exportContents': {
          const snap = getSnapshot(document);
          try {
            if (message.version !== snap.version) throw new Error(t('host.docChangedReexportToc'));
            const change = getContentsEdit(snap.text, getPreview(snap).headings, readLocale());
            if (!change) return post({ type: 'contentsResult', message: t('host.tocUpToDate') });
            if (!await applyChange(snap.text, change)) throw new Error(t('host.tocWriteFailed'));
            post({ type: 'contentsResult', message: change.text ? t('host.tocExported') : t('host.tocCleared') });
          } catch (error) {
            post({ type: 'contentsResult', message: error.message });
          }
          return;
        }
        case 'edit': {
          const snap = getSnapshot(document);
          const { start, end, text, version, id } = message;
          let accepted = false;
          try {
            if (version !== snap.version || typeof text !== 'string') return;
            if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return;
            if (start < 0 || end < start || end > snap.text.length) return;
            accepted = await applyChange(snap.text, { start, end, text });
          } finally {
            post({ type: 'ack', id, accepted, ...getSnapshot(document) });
          }
          return;
        }
        case 'source': return vscode.commands.executeCommand('vscode.openWith', uri, 'default', panel.viewColumn);
        case 'save': return document.save();
        case 'undo': return vscode.commands.executeCommand('undo');
        case 'redo': return vscode.commands.executeCommand('redo');
        case 'link': {
          if (typeof message.href !== 'string') return;
          const link = resolveDocumentLink(uri, message.href);
          if (!link) return;
          if (['https', 'http', 'mailto'].includes(link.scheme)) return vscode.env.openExternal(link);
          return vscode.commands.executeCommand('vscode.open', link);
        }
      }
    }
    subscriptions.push(webview.onDidReceiveMessage(message => handleMessage(message).catch(showError)));
    panel.onDidDispose(() => {
      clearTimeout(renderTimer);
      sessions.delete(session);
      subscriptions.forEach(item => item.dispose());
    });
    webview.html = await loadWebview(context.extensionUri, webview, vscode.workspace.isTrusted, readLocale());
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('folio.restoreImages', () => {
      const locale = resolveLocale(vscode.workspace.getConfiguration('folio').get('language', 'auto'), vscode.env.language);
      return restoreImages(context, locale).catch(showError);
    }),
    vscode.window.registerCustomEditorProvider(viewType, { resolveCustomTextEditor }, {
      supportsMultipleEditorsPerDocument: true, webviewOptions: { retainContextWhenHidden: true, enableFindWidget: true },
    }),
    vscode.commands.registerCommand('folio.open', uri => {
      const target = getUri(uri);
      if (target) return vscode.commands.executeCommand('vscode.openWith', target, viewType);
    }),
  );
}
module.exports = { activate };
