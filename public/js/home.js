import { LANGUAGE_LABELS, SPEEDS_BY_LANGUAGE, apiJson } from './common.js';

let currentStep = 1;
const maxSteps = 4;

const stepper = document.getElementById('stepper');
const progressBar = document.getElementById('progressBar');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const speedSelect = document.getElementById('speedSelect');
const timedSelect = document.getElementById('timedSelect');
const passageSelect = document.getElementById('passageSelect');
const studentNameInput = document.getElementById('studentName');

function selectedLanguage() {
  const checked = document.querySelector('input[name="language"]:checked');
  return checked ? checked.value : 'eng';
}

function populateSpeeds() {
  const lang = selectedLanguage();
  const prev = speedSelect.value;
  const speeds = SPEEDS_BY_LANGUAGE[lang] || [30, 40];
  speedSelect.innerHTML = speeds
    .map((s) => `<option value="${s}">${s} WPM</option>`)
    .join('');
  if (speeds.map(String).includes(prev)) {
    speedSelect.value = prev;
  }
}

async function loadPassagesForSelection() {
  const lang = selectedLanguage();
  const speed = speedSelect.value || '30';
  passageSelect.innerHTML = '<option value="">Random Passage</option>';
  try {
    const data = await apiJson(`/api/passages?language=${encodeURIComponent(lang)}&speed=${encodeURIComponent(speed)}`);
    for (const p of data.passages || []) {
      const opt = document.createElement('option');
      opt.value = String(p.id);
      opt.textContent = `${p.title} (${p.wordCount} words)`;
      passageSelect.appendChild(opt);
    }
  } catch {
    // Keep Random fallback
  }
}

function updateReview() {
  const lang = selectedLanguage();
  document.getElementById('reviewLang').textContent = LANGUAGE_LABELS[lang] || 'English';
  document.getElementById('reviewSpeed').textContent = `${speedSelect.value} WPM`;
  document.getElementById('reviewTimed').textContent =
    timedSelect.value === 'yes' ? 'Yes (7 Minutes)' : 'No (Stopwatch)';
}

function setStep(n) {
  currentStep = Math.max(1, Math.min(maxSteps, n));
  document.querySelectorAll('.step-pane').forEach((pane) => {
    pane.classList.toggle('active', Number(pane.dataset.step) === currentStep);
  });
  stepper.querySelectorAll('.step').forEach((step) => {
    const s = Number(step.dataset.step);
    step.classList.toggle('completed', s < currentStep);
    step.classList.toggle('active', s === currentStep);
  });

  const pct = Math.round(((currentStep - 1) / (maxSteps - 1)) * 100);
  progressBar.style.width = `${pct}%`;
  prevBtn.style.visibility = currentStep > 1 ? 'visible' : 'hidden';
  nextBtn.textContent = currentStep < maxSteps ? 'Next ›' : 'Start Practice ▶';

  if (currentStep === 2) {
    populateSpeeds();
  }
  if (currentStep === 4) {
    updateReview();
    loadPassagesForSelection();
  }
}

function startPractice() {
  const lang = selectedLanguage();
  const speed = speedSelect.value || '30';
  const timed = timedSelect.value || 'yes';
  const passageId = passageSelect.value;
  const studentName = studentNameInput.value.trim();

  if (studentName) {
    localStorage.setItem('gcctbc_student_name', studentName);
  }

  const params = new URLSearchParams();
  if (passageId) params.set('passageId', passageId);
  if (studentName) params.set('student', studentName);
  const qs = params.toString();
  window.location.href = `/${lang}/${timed}/${speed}/${qs ? `?${qs}` : ''}`;
}

document.querySelectorAll('.radio-card input[name="language"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    document.querySelectorAll('.radio-card').forEach((c) => c.classList.remove('selected'));
    radio.closest('.radio-card').classList.add('selected');
    populateSpeeds();
  });
});

stepper.addEventListener('click', (e) => {
  const stepEl = e.target.closest('.step');
  if (stepEl) setStep(Number(stepEl.dataset.step));
});

prevBtn.addEventListener('click', () => setStep(currentStep - 1));
nextBtn.addEventListener('click', () => {
  if (currentStep < maxSteps) {
    setStep(currentStep + 1);
  } else {
    startPractice();
  }
});

// Restore student name if saved
const savedName = localStorage.getItem('gcctbc_student_name');
if (savedName) studentNameInput.value = savedName;

populateSpeeds();
setStep(1);

apiJson('/api/stats')
  .then((stats) => {
    document.getElementById('statsText').innerHTML =
      `Active Passages: <strong>${stats.passagesCount}</strong> &nbsp;|&nbsp; Tests Completed: <strong>${stats.attemptsCount}</strong>`;
  })
  .catch(() => {
    document.getElementById('statsText').textContent = 'Ready for practice';
  });
