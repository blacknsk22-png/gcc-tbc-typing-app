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

    const qCaption = document.getElementById('resultQuestionCaption');
    if (qCaption) {
      qCaption.textContent = attempt.passageId
        ? `Speed Practice Question (Passage ID: ${attempt.passageId})`
        : 'Speed Practice Question';
    }
    const setResTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v ?? '—');
    };
    setResTxt('resDetailPassageId', attempt.passageId ? String(attempt.passageId) : '—');
    setResTxt('resDetailPassageName', attempt.passageTitle || '—');
    setResTxt('resDetailLanguage', LANGUAGE_LABELS[attempt.language] || attempt.language);
    setResTxt('resDetailSpeed', `${attempt.speed} WPM`);
    setResTxt('resDetailStudentName', stuLabel);
    setResTxt('resDetailWpm', `${evaluation.netWpm} WPM`);
    setResTxt('resDetailMarks', `${evaluation.marks} / ${evaluation.totalMarks}`);
    setResTxt('resDetailResult', evaluation.resultLabel);
    setResTxt('resDetailDate', attempt.createdAt ? new Date(attempt.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—');

    document.getElementById('questionText').textContent = questionText;
    document.getElementById('answerDiff').innerHTML = evaluation.diffHtml || '<em>(No text typed)</em>';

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
