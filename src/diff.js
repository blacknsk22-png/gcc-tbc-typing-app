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
 * Checks per-paragraph Tab Key and Extra Space rules for GCC-TBC speed practice answers:
 * - Every new paragraph must begin with a single Tab key (\t) when the passage uses paragraph
 *   indentation or multiple paragraphs.
 * - Missing Tab key at paragraph start -> -1 mark.
 * - Tab key combined with extra space(s) or multiple tabs -> -1 mark.
 * - Extra leading space(s) or multiple consecutive spaces -> -1 mark.
 * - Maximum deduction is strictly 1 mark per paragraph for all Tab/Space errors combined.
 */
function evaluateParagraphTabAndSpace(questionText, answerText) {
  const qLines = String(questionText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  const aLines = String(answerText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);

  if (aLines.length === 0) {
    return { tabSpaceMistakes: 0, paragraphTabChecks: [] };
  }

  const passageUsesIndent =
    qLines.length > 1 ||
    aLines.length > 1 ||
    qLines.some((l) => /^\t/.test(l)) ||
    aLines.some((l) => /^\t/.test(l));

  let tabSpaceMistakes = 0;
  const paragraphTabChecks = [];

  for (let i = 0; i < aLines.length; i++) {
    const rawLine = aLines[i];
    const leadMatch = rawLine.match(/^[ \t]*/);
    const lead = leadMatch ? leadMatch[0] : '';
    const body = rawLine.slice(lead.length).replace(/[ \t]+$/, '');
    const requiresTab = passageUsesIndent || Boolean(qLines[i] && /^\t/.test(qLines[i]));

    const reasons = [];
    if (requiresTab) {
      if (lead === '') {
        reasons.push('Missing Tab Key');
      } else if (lead !== '\t') {
        if (lead.includes('\t') && lead.includes(' ')) {
          reasons.push('Tab Key + Extra Space');
        } else if (lead.includes(' ') && !lead.includes('\t')) {
          reasons.push(lead.length > 1 ? 'Missing Tab Key & Multiple Spaces' : 'Missing Tab Key & Space');
        } else {
          reasons.push('Extra Tab Key');
        }
      }
    } else if (lead.length > 0) {
      reasons.push(lead.length > 1 ? 'Multiple Leading Spaces' : 'Extra Leading Space');
    }

    if (/ {2,}/.test(body)) {
      reasons.push('Multiple Extra Spaces');
    } else if (/\t +| +\t/.test(body)) {
      reasons.push('Tab Key + Extra Space');
    }

    const penalty = reasons.length > 0 ? 1 : 0;
    tabSpaceMistakes += penalty;
    paragraphTabChecks.push({
      paragraph: i + 1,
      valid: penalty === 0,
      penalty,
      reasons
    });
  }

  return { tabSpaceMistakes, paragraphTabChecks };
}

function annotateDiffHtmlParagraphs(diffHtml, paragraphTabChecks) {
  if (!diffHtml || !Array.isArray(paragraphTabChecks) || paragraphTabChecks.length === 0) {
    return diffHtml;
  }
  const hasAnyError = paragraphTabChecks.some((c) => c.penalty > 0);
  if (!hasAnyError) return diffHtml;

  // Walk non-empty paragraph segments split by raw newlines so each typed paragraph
  // receives its own visual Tab/Space tag without breaking <del>/<ins> tags.
  const lines = diffHtml.split('\n');
  let checkIdx = 0;
  const annotated = lines.map((line) => {
    const plain = line.replace(/<[^>]+>/g, '').trim();
    if (!plain) return line;
    const chk = paragraphTabChecks[checkIdx++];
    if (!chk || chk.penalty === 0) return line;
    const label = `Para ${chk.paragraph}: ${chk.reasons.join(', ')} (-1)`;
    return `<span class="tab-err-tag" title="${escapeHtml(label)}">${escapeHtml(label)}</span> ${line}`;
  });
  return annotated.join('\n');
}

/**
 * Evaluates a GCC-TBC speed passage answer against the question text.
 * - Total marks = 40, 1 mark deducted per word error (substitution counts as 1 error, not 2)
 * - Paragraph Tab Key & Space rule: max 1 mark deducted per paragraph for missing Tab,
 *   Tab + extra Space, or multiple extra Spaces.
 * - PASS if marks > 16 (i.e., 17 or above out of 40)
 */
export function evaluatePassage(questionText, answerText, totalMarks = 40, deduct = 1, elapsedSeconds = 0) {
  const qNormRaw = String(questionText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\n+/, '').replace(/[ \t\n]+$/, '');
  const aNormRaw = String(answerText ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/^\n+/, '').replace(/[ \t\n]+$/, '');
  const qNorm = qNormRaw.trim();
  const aNorm = aNormRaw.trim();

  const diff = diffWordsWithSpace(qNormRaw, aNormRaw);
  let wordMistakes = 0;
  let html = '';
  let lastWasDel = false;

  for (const part of diff) {
    const trimmed = part.value.trim();
    if (part.removed) {
      if (trimmed) {
        const words = trimmed.split(/\s+/);
        wordMistakes += words.length * deduct;
      }
      html += `<del>${escapeHtml(part.value)}</del>`;
      lastWasDel = true;
    } else if (part.added) {
      if (trimmed && !lastWasDel) {
        const words = trimmed.split(/\s+/);
        wordMistakes += words.length * deduct;
      }
      html += `<ins>${escapeHtml(part.value)}</ins>`;
      lastWasDel = false;
    } else {
      html += escapeHtml(part.value);
      lastWasDel = false;
    }
  }

  const { tabSpaceMistakes, paragraphTabChecks } = evaluateParagraphTabAndSpace(qNormRaw, aNormRaw);
  const wrong = wordMistakes + tabSpaceMistakes * deduct;
  const annotatedHtml = annotateDiffHtmlParagraphs(html, paragraphTabChecks);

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
    wordMistakes,
    tabSpaceMistakes,
    paragraphTabChecks,
    passed,
    resultLabel: passed ? 'PASS' : 'FAIL',
    diffHtml: annotatedHtml,
    expectedWords,
    typedWords,
    grossWpm,
    netWpm,
    accuracy
  };
}
