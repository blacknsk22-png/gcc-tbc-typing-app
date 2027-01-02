/**
 * Word-with-whitespace tokenizer and Myers diff engine for GCC-TBC speed passage evaluation.
 * Works identically in Node.js (tests/server) and Browser (via /js/diff.js or ES module).
 */

export function tokenizeWithSpace(text) {
  const normalized = String(text ?? '')
    .normalize('NFC')
    .replace(/\u0930\u094D\u200D/g, '\u0931\u094D')
    .replace(/\u200D/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  if (!normalized) return [];
  const tokens = normalized.match(/\S+|\s+/g);
  return tokens || [];
}

/**
 * Computes word-level diff preserving whitespace tokens.
 * Returns array of { value: string, added?: boolean, removed?: boolean }.
 */
export function diffWordsWithSpace(oldStr, newStr) {
  const a = tokenizeWithSpace(oldStr);
  const b = tokenizeWithSpace(newStr);
  const n = a.length;
  const m = b.length;

  if (n === 0 && m === 0) return [];
  if (n === 0) return [{ value: b.join(''), added: true }];
  if (m === 0) return [{ value: a.join(''), removed: true }];

  // Trim common prefix and suffix to keep DP fast even for long passages
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) {
    prefix++;
  }
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    a[n - 1 - suffix] === b[m - 1 - suffix]
  ) {
    suffix++;
  }

  const aMid = a.slice(prefix, n - suffix);
  const bMid = b.slice(prefix, m - suffix);
  const midOps = computeLCSDiff(aMid, bMid);

  const ops = [];
  if (prefix > 0) {
    ops.push({ value: a.slice(0, prefix).join('') });
  }
  for (const op of midOps) {
    ops.push(op);
  }
  if (suffix > 0) {
    ops.push({ value: a.slice(n - suffix).join('') });
  }

  return mergeAdjacentOps(ops);
}

function computeLCSDiff(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  if (n === 0) return [{ value: b.join(''), added: true }];
  if (m === 0) return [{ value: a.join(''), removed: true }];

  // Standard DP table on token slices (passages are typically 250-900 tokens max)
  const stride = m + 1;
  const dp = new Int32Array((n + 1) * stride);

  for (let i = n - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ value: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      ops.push({ value: a[i], removed: true });
      i++;
    } else {
      ops.push({ value: b[j], added: true });
      j++;
    }
  }
  while (i < n) {
    ops.push({ value: a[i++], removed: true });
  }
  while (j < m) {
    ops.push({ value: b[j++], added: true });
  }
  return ops;
}

function mergeAdjacentOps(ops) {
  const merged = [];
  for (const op of ops) {
    if (!op.value) continue;
    const prev = merged[merged.length - 1];
    if (prev && Boolean(prev.added) === Boolean(op.added) && Boolean(prev.removed) === Boolean(op.removed)) {
      prev.value += op.value;
    } else {
      merged.push({ ...op });
    }
  }
  return merged;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Evaluates a GCC-TBC speed passage answer against the question text.
 * Matches the gcctbc.pages.dev scoring rule:
 * - Total marks = 40, 1 mark deducted per word error (substitution counts as 1 error, not 2)
 * - PASS if marks > 16 (i.e., 17 or above out of 40)
 */
export function evaluatePassage(questionText, answerText, totalMarks = 40, deduct = 1, elapsedSeconds = 0) {
  const qNorm = String(questionText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const aNorm = String(answerText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();

  const diff = diffWordsWithSpace(qNorm, aNorm);
  let wrong = 0;
  let html = '';
  let lastWasDel = false;

  for (const part of diff) {
    const trimmed = part.value.trim();
    if (part.removed) {
      if (trimmed) {
        const words = trimmed.split(/\s+/);
        wrong += words.length * deduct;
      }
      html += `<del>${escapeHtml(part.value)}</del>`;
      lastWasDel = true;
    } else if (part.added) {
      if (trimmed && !lastWasDel) {
        const words = trimmed.split(/\s+/);
        wrong += words.length * deduct;
      }
      html += `<ins>${escapeHtml(part.value)}</ins>`;
      lastWasDel = false;
    } else {
      html += escapeHtml(part.value);
      lastWasDel = false;
    }
  }

  const marks = Math.max(0, totalMarks - wrong);
  const passed = marks > 16;

  const expectedWords = qNorm ? qNorm.split(/\s+/).length : 0;
  const typedWords = aNorm ? aNorm.split(/\s+/).length : 0;
  const minutes = elapsedSeconds > 0 ? elapsedSeconds / 60 : 0;
  const grossWpm = minutes > 0 ? Math.round(typedWords / minutes) : 0;
  const netWpm = minutes > 0 ? Math.max(0, Math.round((typedWords - wrong) / minutes)) : 0;
  const accuracy = expectedWords > 0
    ? Math.max(0, Math.min(100, Math.round(((Math.max(0, typedWords - wrong)) / Math.max(1, typedWords)) * 100)))
    : 0;

  return {
    totalMarks,
    marks,
    mistakes: wrong,
    passed,
    resultLabel: passed ? 'PASS' : 'FAIL',
    diffHtml: html,
    expectedWords,
    typedWords,
    grossWpm,
    netWpm,
    accuracy
  };
}
