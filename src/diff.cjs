/*
 * Date: 2026-12-16
 * Editor: weimingli (weimingli@chaocanshu.ai)
 * Model: gemini-4-neon @high
 * Agent: antigravity
 *
 * Description: 提供行级、词级与渲染块级的 Diff 计算与 Hunk 分组算法。
 */

const MAX_DP_CELLS = 2_000_000;

function diffSequence(oldItems, newItems, isEqual = (a, b) => a === b) {
  let prefix = 0;
  const minLen = Math.min(oldItems.length, newItems.length);
  while (prefix < minLen && isEqual(oldItems[prefix], newItems[prefix])) prefix++;

  let suffix = 0;
  while (
    suffix < oldItems.length - prefix
    && suffix < newItems.length - prefix
    && isEqual(oldItems[oldItems.length - 1 - suffix], newItems[newItems.length - 1 - suffix])
  ) {
    suffix++;
  }

  const ops = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: 'equal', oldIndex: i, newIndex: i, oldItem: oldItems[i], newItem: newItems[i] });
  }

  const midOld = oldItems.slice(prefix, oldItems.length - suffix);
  const midNew = newItems.slice(prefix, newItems.length - suffix);

  if (midOld.length === 0) {
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: 'insert', newIndex: prefix + j, newItem: midNew[j] });
    }
  } else if (midNew.length === 0) {
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: 'delete', oldIndex: prefix + i, oldItem: midOld[i] });
    }
  } else if (midOld.length * midNew.length <= MAX_DP_CELLS) {
    const m = midOld.length;
    const n = midNew.length;
    const stride = n + 1;
    const dp = new Int32Array((m + 1) * stride);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (isEqual(midOld[i], midNew[j])) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (isEqual(midOld[i], midNew[j])) {
        ops.push({
          type: 'equal',
          oldIndex: prefix + i,
          newIndex: prefix + j,
          oldItem: midOld[i],
          newItem: midNew[j],
        });
        i++;
        j++;
        continue;
      }
      if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: 'delete', oldIndex: prefix + i, oldItem: midOld[i] });
        i++;
      } else {
        ops.push({ type: 'insert', newIndex: prefix + j, newItem: midNew[j] });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: 'delete', oldIndex: prefix + i, oldItem: midOld[i] });
      i++;
    }
    while (j < n) {
      ops.push({ type: 'insert', newIndex: prefix + j, newItem: midNew[j] });
      j++;
    }
  } else {
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: 'delete', oldIndex: prefix + i, oldItem: midOld[i] });
    }
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: 'insert', newIndex: prefix + j, newItem: midNew[j] });
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIndex = oldItems.length - suffix + k;
    const newIndex = newItems.length - suffix + k;
    ops.push({ type: 'equal', oldIndex, newIndex, oldItem: oldItems[oldIndex], newItem: newItems[newIndex] });
  }

  return ops;
}

function splitLines(text) {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  return lines;
}

function diffLines(before, after) {
  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  const ops = diffSequence(oldLines, newLines);
  return ops.map(op => ({
    type: op.type,
    oldLine: op.oldIndex !== undefined ? op.oldIndex + 1 : null,
    newLine: op.newIndex !== undefined ? op.newIndex + 1 : null,
    text: op.type === 'delete' ? op.oldItem : op.newItem,
  }));
}

function tokenizeInline(text) {
  if (!text) return [];
  return text.match(/[A-Za-z0-9_]+|[ \t]+|[\u4e00-\u9fff]|[^\sA-Za-z0-9_\u4e00-\u9fff]/g) || [];
}

function mergeTokenOps(ops) {
  const merged = [];
  for (const op of ops) {
    const value = op.type === 'delete' ? op.oldItem : op.newItem;
    const last = merged.at(-1);
    if (last && last.type === op.type) {
      last.text += value;
    } else {
      merged.push({ type: op.type, text: value });
    }
  }
  return merged;
}

function diffInlineTokens(oldText, newText) {
  if (oldText === newText) return oldText ? [{ type: 'equal', text: oldText }] : [];
  const oldTokens = tokenizeInline(oldText);
  const newTokens = tokenizeInline(newText);
  return mergeTokenOps(diffSequence(oldTokens, newTokens));
}

function computeTextSimilarity(a, b) {
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;
  const tokensA = tokenizeInline(a);
  const tokensB = tokenizeInline(b);
  if (!tokensA.length || !tokensB.length) return 0;
  const counts = new Map();
  for (const token of tokensA) counts.set(token, (counts.get(token) || 0) + 1);
  let shared = 0;
  for (const token of tokensB) {
    const left = counts.get(token) || 0;
    if (left > 0) {
      counts.set(token, left - 1);
      shared++;
    }
  }
  return (2 * shared) / (tokensA.length + tokensB.length);
}

// 将连续的删除/新增行按相似度配对，用于行内字符级高亮。
function annotatePairedLines(lineOps) {
  const result = lineOps.map(op => ({ ...op, segments: null }));
  let index = 0;
  while (index < result.length) {
    if (result[index].type === 'equal') {
      index++;
      continue;
    }
    const delStart = index;
    while (index < result.length && result[index].type === 'delete') index++;
    const delEnd = index;
    const insStart = index;
    while (index < result.length && result[index].type === 'insert') index++;
    const insEnd = index;

    const pairCount = Math.min(delEnd - delStart, insEnd - insStart);
    for (let k = 0; k < pairCount; k++) {
      const delRow = result[delStart + k];
      const insRow = result[insStart + k];
      if (computeTextSimilarity(delRow.text, insRow.text) < 0.25) continue;
      const tokens = diffInlineTokens(delRow.text, insRow.text);
      delRow.segments = tokens.filter(seg => seg.type !== 'insert');
      insRow.segments = tokens.filter(seg => seg.type !== 'delete');
    }
  }
  return result;
}

function buildSourceHunks(lineOps, context = 3) {
  const annotated = annotatePairedLines(lineOps);
  const changeIndexes = [];
  for (let i = 0; i < annotated.length; i++) {
    if (annotated[i].type !== 'equal') changeIndexes.push(i);
  }
  if (!changeIndexes.length) {
    return { items: [], additions: 0, deletions: 0, hunks: 0 };
  }

  let additions = 0;
  let deletions = 0;
  for (const row of annotated) {
    if (row.type === 'insert') additions++;
    if (row.type === 'delete') deletions++;
  }

  // 合并重叠的上下文区间
  const windows = [];
  for (const idx of changeIndexes) {
    const start = Math.max(0, idx - context);
    const end = Math.min(annotated.length, idx + context + 1);
    const prev = windows.at(-1);
    if (prev && start <= prev.end) {
      prev.end = Math.max(prev.end, end);
    } else {
      windows.push({ start, end });
    }
  }

  const items = [];
  let cursor = 0;
  for (const win of windows) {
    if (win.start > cursor) {
      items.push({ kind: 'collapsed', rows: annotated.slice(cursor, win.start) });
    }
    items.push({ kind: 'hunk', rows: annotated.slice(win.start, win.end) });
    cursor = win.end;
  }
  if (cursor < annotated.length) {
    items.push({ kind: 'collapsed', rows: annotated.slice(cursor) });
  }

  return { items, allRows: annotated, additions, deletions, hunks: windows.length };
}

// 对顶层渲染块做块级 Diff，并把相邻同类型修改块配对成 modify。
function diffBlocks(oldBlocks, newBlocks) {
  const ops = diffSequence(oldBlocks, newBlocks, (a, b) => a.key === b.key);
  const output = [];
  let i = 0;
  while (i < ops.length) {
    if (ops[i].type === 'equal') {
      output.push({ type: 'equal', oldBlock: ops[i].oldItem, newBlock: ops[i].newItem });
      i++;
      continue;
    }
    const dels = [];
    while (i < ops.length && ops[i].type === 'delete') {
      dels.push(ops[i].oldItem);
      i++;
    }
    const ins = [];
    while (i < ops.length && ops[i].type === 'insert') {
      ins.push(ops[i].newItem);
      i++;
    }

    const usedIns = new Set();
    const pairs = new Map();
    for (let d = 0; d < dels.length; d++) {
      let bestIdx = -1;
      let bestScore = 0;
      for (let n = 0; n < ins.length; n++) {
        if (usedIns.has(n)) continue;
        if (dels[d].kind !== ins[n].kind) continue;
        const threshold = dels[d].kind === 'diagram' ? 0 : 0.25;
        const score = dels[d].kind === 'diagram'
          ? 0.5
          : computeTextSimilarity(dels[d].text, ins[n].text);
        if (score >= threshold && score > bestScore) {
          bestScore = score;
          bestIdx = n;
        }
      }
      if (bestIdx >= 0) {
        usedIns.add(bestIdx);
        pairs.set(d, bestIdx);
      }
    }

    let insCursor = 0;
    for (let d = 0; d < dels.length; d++) {
      const matched = pairs.get(d);
      if (matched !== undefined) {
        while (insCursor < matched) {
          if (!usedIns.has(insCursor)) output.push({ type: 'insert', newBlock: ins[insCursor] });
          insCursor++;
        }
        output.push({ type: 'modify', oldBlock: dels[d], newBlock: ins[matched] });
        if (insCursor === matched) insCursor++;
      } else {
        output.push({ type: 'delete', oldBlock: dels[d] });
      }
    }
    while (insCursor < ins.length) {
      if (!usedIns.has(insCursor)) output.push({ type: 'insert', newBlock: ins[insCursor] });
      insCursor++;
    }
  }
  return output;
}

module.exports = {
  diffSequence,
  diffLines,
  diffInlineTokens,
  computeTextSimilarity,
  buildSourceHunks,
  diffBlocks,
};
