import { LANGUAGE_LABELS, formatTime, apiJson } from './common.js';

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

    document.getElementById('attemptSub').textContent =
      `${attempt.passageTitle} • ${LANGUAGE_LABELS[attempt.language] || attempt.language} ${attempt.speed} WPM • ${
        attempt.timed === 'yes' ? 'Timed (7 Min)' : 'Stopwatch'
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

    document.getElementById('questionInfo').textContent =
      `${evaluation.expectedWords} Words`;
    document.getElementById('studentInfo').textContent =
      `Student: ${attempt.studentName}`;

    document.getElementById('questionText').textContent = questionText;
    document.getElementById('answerDiff').innerHTML = evaluation.diffHtml || '<em>(No text typed)</em>';

    const restartBtn = document.getElementById('restartBtn');
    const pqs = attempt.passageId ? `?passageId=${attempt.passageId}` : '';
    restartBtn.href = `/${attempt.language}/${attempt.timed}/${attempt.speed}/${pqs}`;
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.style.display = 'block';
  }
}

loadResult();
