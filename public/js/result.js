import { LANGUAGE_LABELS, formatTime, apiJson } from './common.js?v=17';

async function loadResult() {
  const qs = new URLSearchParams(window.location.search);
  const id = qs.get('id');
  const errorBox = document.getElementById('errorBox');

  if (!id) {
    errorBox.textContent = 'Result ID missing. Please complete a speed practice test first.';
    errorBox.style.display = 'block';
    return;
  }

  try {
    const data = await apiJson(`/api/attempts/${encodeURIComponent(id)}`);
    const { attempt, questionText, evaluation } = data;

    try {
      const instData = await apiJson('/api/institutes');
      const inst = (instData.institutes || []).find((i) => i.id === attempt.institute);
      if (inst) {
        if (inst.photoData) {
          const img = document.getElementById('resultInstPhoto');
          img.src = inst.photoData;
          img.style.display = 'block';
        }
        document.getElementById('resultBrandTitle').textContent =
          `${inst.name} — Developer by SURAJ PRAJAPATI`;
      }
    } catch {
      // ignore
    }

    let examLabel = 'Timed Exam';
    try {
      const me = await apiJson('/api/student/me');
      if (me?.student && (!attempt.studentId || me.student.studentId === attempt.studentId)) {
        const mins = me.student.isHandicap ? 10 : Number(me.student.practiceMinutes) === 10 ? 10 : 7;
        examLabel = `Timed (${mins} Min)`;
      }
    } catch {
      // admin view or logged out
    }
    document.getElementById('attemptSub').textContent =
      `${attempt.passageTitle} • ${LANGUAGE_LABELS[attempt.language] || attempt.language} ${attempt.speed} WPM • ${
        attempt.timed === 'yes' ? examLabel : 'Stopwatch'
      }`;

    document.getElementById('totalMarks').textContent = String(evaluation.totalMarks);
    document.getElementById('obtainedMarks').textContent = String(evaluation.marks);
    document.getElementById('mistakesCount').textContent = String(evaluation.mistakes);
    document.getElementById('netWpm').textContent = `${evaluation.netWpm} WPM`;
    document.getElementById('accuracyPct').textContent = `${evaluation.accuracy}%`;
    document.getElementById('timeTaken').textContent = formatTime(attempt.elapsedSeconds);

    const badge = document.getElementById('resultBadge');
    badge.textContent = evaluation.resultLabel;
    badge.className = `badge ${evaluation.passed ? 'badge-pass' : 'badge-fail'}`;

    document.getElementById('questionInfo').textContent = `${evaluation.expectedWords} Words`;
    const stuLabel = attempt.studentId ? `${attempt.studentName} (${attempt.studentId})` : attempt.studentName;
    document.getElementById('studentInfo').textContent = `${attempt.institute}: ${stuLabel}`;

    document.getElementById('questionText').textContent = questionText;
    document.getElementById('answerDiff').innerHTML = evaluation.diffHtml || '<em>(No text typed)</em>';

    const tabSummaryEl = document.getElementById('tabSpaceSummaryBox');
    if (tabSummaryEl) {
      const checks = Array.isArray(evaluation.paragraphTabChecks) ? evaluation.paragraphTabChecks : [];
      const wordErr = Number(evaluation.wordMistakes ?? evaluation.mistakes ?? 0);
      const tabErr = Number(evaluation.tabSpaceMistakes ?? 0);
      if (checks.length > 0 || tabErr > 0) {
        const escapeTxt = (s) =>
          String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        const rowsHtml = checks
          .map((c) =>
            c.penalty > 0
              ? `<span class="badge badge-fail">Para ${c.paragraph}: ${escapeTxt(c.reasons.join(', '))} (-1)</span>`
              : `<span class="badge badge-pass">Para ${c.paragraph}: Tab OK (0)</span>`
          )
          .join(' ');
        tabSummaryEl.innerHTML =
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">` +
          `<strong>Marking Breakdown:</strong>` +
          `<span>Word Mistakes: <strong>${wordErr}</strong> &nbsp;|&nbsp; Tab / Space Mistakes: <strong>${tabErr}</strong> &nbsp;|&nbsp; Total Mistakes: <strong>${evaluation.mistakes}</strong></span>` +
          `</div>` +
          `<div style="display:flex;gap:6px;flex-wrap:wrap;">${rowsHtml}</div>`;
        tabSummaryEl.style.display = 'block';
      } else {
        tabSummaryEl.style.display = 'none';
      }
    }

    const restartBtn = document.getElementById('restartBtn');
    const params = new URLSearchParams();
    params.set('language', attempt.language);
    params.set('timed', attempt.timed);
    params.set('speed', String(attempt.speed));
    if (attempt.passageId) params.set('passageId', String(attempt.passageId));
    restartBtn.href = `practice.html?${params.toString()}`;
  } catch (err) {
    if (String(err.message).toLowerCase().includes('login')) {
      window.location.replace('index.html');
      return;
    }
    errorBox.textContent = err.message;
    errorBox.style.display = 'block';
  }
}

loadResult();
