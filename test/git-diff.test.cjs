/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 验证 Git HEAD 与磁盘已保存基线的读取逻辑。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { readDiffBaselines } = require('../src/git-diff.cjs');

test('Git 仓库中正确识别已提交文件、未跟踪文件与未保存修改', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'folio-git-diff-'));
  try {
    execFileSync('git', ['init'], { cwd: root });
    execFileSync('git', ['config', 'user.name', 'tester'], { cwd: root });
    execFileSync('git', ['config', 'user.email', 'tester@example.com'], { cwd: root });

    const tracked = path.join(root, 'doc.md');
    await writeFile(tracked, '# 初始标题\r\n\r\n原始内容\r\n');
    execFileSync('git', ['add', 'doc.md'], { cwd: root });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: root });

    await writeFile(tracked, '# 初始标题\n\n磁盘已保存修改\n');
    const result = await readDiffBaselines(tracked, '# 初始标题\n\n内存未保存修改\n');
    assert.equal(result.inGit, true);
    assert.equal(result.untracked, false);
    assert.equal(result.headText, '# 初始标题\n\n原始内容\n');
    assert.equal(result.diskText, '# 初始标题\n\n磁盘已保存修改\n');
    assert.equal(result.hasUnsaved, true);

    const untracked = path.join(root, 'new.md');
    await writeFile(untracked, '# 新文档\n');
    const newResult = await readDiffBaselines(untracked, '# 新文档\n');
    assert.equal(newResult.inGit, true);
    assert.equal(newResult.untracked, true);
    assert.equal(newResult.headText, '');
    assert.equal(newResult.hasUnsaved, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('非 Git 目录回退到磁盘已保存基线对比', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'folio-plain-diff-'));
  try {
    const file = path.join(root, 'notes.md');
    await writeFile(file, '原始笔记\n');
    const result = await readDiffBaselines(file, '修改后笔记\n');
    assert.equal(result.inGit, false);
    assert.equal(result.headText, null);
    assert.equal(result.diskText, '原始笔记\n');
    assert.equal(result.hasUnsaved, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
