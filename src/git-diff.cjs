/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 在 Extension Host 中安全获取当前文档的 Git HEAD 与磁盘已保存基线内容。
 */
const { execFile } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const GIT_OPTIONS = { timeout: 3000, maxBuffer: 16 * 1024 * 1024, windowsHide: true };

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

async function runGit(cwd, args) {
  const { stdout } = await execFileAsync('git', args, { ...GIT_OPTIONS, cwd });
  return stdout;
}

async function readGitBaseline(filePath) {
  const dir = path.dirname(filePath);
  let repoRoot;
  try {
    repoRoot = (await runGit(dir, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    return { inGit: false, untracked: false, headText: null };
  }
  if (!repoRoot) return { inGit: false, untracked: false, headText: null };

  const relative = path.relative(repoRoot, filePath).split(path.sep).join('/');
  if (!relative || relative.startsWith('../')) {
    return { inGit: false, untracked: false, headText: null };
  }

  try {
    const content = await runGit(repoRoot, ['show', 'HEAD:' + relative]);
    return { inGit: true, untracked: false, headText: normalizeNewlines(content) };
  } catch {
    // 位于 Git 仓库中但 HEAD 尚无该文件（新建未提交或仓库尚无提交）。
    return { inGit: true, untracked: true, headText: '' };
  }
}

async function readDiskBaseline(filePath) {
  try {
    const raw = await readFile(filePath, 'utf8');
    return normalizeNewlines(raw);
  } catch {
    return null;
  }
}

async function readDiffBaselines(filePath, currentText) {
  if (!filePath) {
    return { inGit: false, untracked: false, headText: null, diskText: null, hasUnsaved: false };
  }
  const [git, diskText] = await Promise.all([readGitBaseline(filePath), readDiskBaseline(filePath)]);
  const normalizedCurrent = normalizeNewlines(currentText);
  const hasUnsaved = diskText !== null && diskText !== normalizedCurrent;
  return {
    ...git,
    diskText,
    hasUnsaved,
  };
}

module.exports = { readDiffBaselines, readGitBaseline, readDiskBaseline };
