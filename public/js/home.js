import {
  LANGUAGE_LABELS,
  SPEEDS_BY_LANGUAGE,
  SUBJECT_OPTIONS,
  formatSubjectLabel,
  escapeHtml,
  apiJson,
  formatInr,
  buildOfficialReceiptHtml,
  downloadOfficialReceiptHtml
} from './common.js?v=19';

let currentStep = 1;
const maxSteps = 4;
let currentStudent = null;

const studentLoginView = document.getElementById('studentLoginView');
const dashboardShell = document.getElementById('dashboardShell');
const practiceSetupView = document.getElementById('practiceSetupView');
const studentLoginError = document.getElementById('studentLoginError');
const REMEMBER_STU_ID_KEY = 'gcctbc_remember_student_id';

const stepper = document.getElementById('stepper');
const progressBar = document.getElementById('progressBar');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const speedSelect = document.getElementById('speedSelect');
const timedSelect = document.getElementById('timedSelect');
const passageSelect = document.getElementById('passageSelect');

function getAllowedSubjects() {
  if (currentStudent && Array.isArray(currentStudent.subjects) && currentStudent.subjects.length > 0) {
    return currentStudent.subjects;
  }
  return SUBJECT_OPTIONS.map((s) => s.code);
}

function getAllowedSpeedsForLanguage(lang) {
  const allowed = getAllowedSubjects();
  const baseSpeeds = SPEEDS_BY_LANGUAGE[lang] || [30, 40];
  return baseSpeeds.filter((spd) => allowed.includes(`${lang}-${spd}`));
}

// Institute is automatically resolved from the student's account after login.

function formatClockHms(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

let dailyHeartbeatTimer = null;
let dailyClockTimer = null;
let dailyRemainingLocal = null;

function stopDailyTimers() {
  if (dailyHeartbeatTimer) clearInterval(dailyHeartbeatTimer);
  if (dailyClockTimer) clearInterval(dailyClockTimer);
  dailyHeartbeatTimer = null;
  dailyClockTimer = null;
}

function updateDailyBadgeText() {
  const el = document.getElementById('dailyQuotaBadge');
  if (!el || !currentStudent) return;
  const mins = Number(currentStudent.dailyAccessMinutes) || 0;
  if (mins <= 0) {
    el.textContent = '🕒 Online Time: Full Day';
    el.className = 'v2-timer-pill';
    return;
  }
  const hLabel = mins === 90 ? '1.5 Hr' : `${mins / 60} Hr`;
  el.textContent = `🕒 Today: ${formatClockHms(dailyRemainingLocal ?? 0)} / ${hLabel}`;
  el.className = (dailyRemainingLocal ?? 0) <= 300 ? 'v2-timer-pill danger' : 'v2-timer-pill';
}

function startStudentDailyMonitor(student) {
  stopDailyTimers();
  const mins = Number(student.dailyAccessMinutes) || 0;
  if (mins > 0) {
    dailyRemainingLocal = Number(student.remainingSeconds ?? mins * 60);
    updateDailyBadgeText();

    let lastTick = Date.now();
    dailyClockTimer = setInterval(() => {
      const now = Date.now();
      const diffSec = Math.max(0, Math.floor((now - lastTick) / 1000));
      lastTick = now;
      if (document.visibilityState === 'visible' && dailyRemainingLocal > 0) {
        dailyRemainingLocal = Math.max(0, dailyRemainingLocal - diffSec);
        updateDailyBadgeText();
      }
    }, 1000);
  }

  let lastPingAt = Date.now();
  dailyHeartbeatTimer = setInterval(async () => {
    if (document.visibilityState !== 'visible') {
      lastPingAt = Date.now();
      return;
    }
    const delta = Math.max(1, Math.min(45, Math.round((Date.now() - lastPingAt) / 1000)));
    lastPingAt = Date.now();
    try {
      const res = await apiJson('/api/student/ping', {
        method: 'POST',
        body: JSON.stringify({ deltaSeconds: delta })
      });
      if (mins > 0 && res.access && res.access.remainingSeconds !== null) {
        dailyRemainingLocal = Number(res.access.remainingSeconds);
        updateDailyBadgeText();
      }
      if (currentStudent && Array.isArray(res.notifications)) {
        currentStudent.notifications = res.notifications;
        renderStudentNotices(currentStudent);
      }
    } catch (err) {
      stopDailyTimers();
      showLoginUI();
      studentLoginError.style.whiteSpace = 'pre-line';
      studentLoginError.textContent = err.message || 'Your Daily Login Time Has Expired! You Have Used Your Allowed Time for Today. Please Login Again Tomorrow.';
      studentLoginError.style.display = 'block';
    }
  }, 30000);
}

function getStudentExamMinutes() {
  if (currentStudent?.isHandicap) return 10;
  return Number(currentStudent?.practiceMinutes) === 10 ? 10 : 7;
}

function applyAssignedSubjectConstraints() {
  const allowed = getAllowedSubjects();
  const examMinutes = getStudentExamMinutes();
  const step3Title = document.getElementById('step3Title');
  const timedYesOpt = document.getElementById('timedYesOption');
  if (step3Title) step3Title.textContent = `Practice with time limit of ${examMinutes} minutes?`;
  if (timedYesOpt) timedYesOpt.textContent = `Yes (${examMinutes} Minutes Timed Exam)`;

  const examBadge = currentStudent?.isHandicap
    ? '<span class="v2-exam-chip handicap">Handicap: 10 Min Exam</span>'
    : '<span class="v2-exam-chip">Exam Time: 7 Min</span>';
  document.getElementById('bannerSubjects').innerHTML =
    allowed
      .map((code) => `<span class="v2-subject-pill">⌨ ${escapeHtml(formatSubjectLabel(code))}</span>`)
      .join('') + examBadge;
  updateDailyBadgeText();

  let firstAvailableLang = null;
  for (const lang of ['eng', 'mar', 'hin']) {
    const speeds = getAllowedSpeedsForLanguage(lang);
    const card = document.querySelector(`[data-lang-card="${lang}"]`);
    const radio = card ? card.querySelector('input[name="language"]') : null;
    if (!card || !radio) continue;

    if (speeds.length > 0) {
      card.style.display = 'flex';
      radio.disabled = false;
      if (!firstAvailableLang) firstAvailableLang = lang;
      const hintEl = document.getElementById(
        lang === 'eng' ? 'langHintEng' : lang === 'mar' ? 'langHintMar' : 'langHintHin'
      );
      if (hintEl) {
        hintEl.textContent = speeds.map((s) => `${s}`).join(' / ') + ' WPM';
      }
    } else {
      card.style.display = 'none';
      radio.disabled = true;
      radio.checked = false;
      card.classList.remove('selected');
    }
  }

  const currentChecked = document.querySelector('input[name="language"]:checked');
  const targetLang =
    currentChecked && !currentChecked.disabled ? currentChecked.value : firstAvailableLang || 'eng';
  const targetRadio = document.querySelector(`input[name="language"][value="${targetLang}"]`);
  if (targetRadio) {
    targetRadio.checked = true;
    document.querySelectorAll('.radio-card').forEach((c) => c.classList.remove('selected'));
    targetRadio.closest('.radio-card').classList.add('selected');
  }
}

function renderStudentNotices(student) {
  const noticesBox = document.getElementById('studentNoticesBox');
  const notices = Array.isArray(student?.notifications) ? student.notifications : [];
  if (!noticesBox) return;
  if (notices.length > 0) {
    const instLabel = student.instituteName || student.instituteId || 'Class';
    const cardsHtml = notices
      .map((n) => {
        const scope = String(n.instituteId || 'ALL').toUpperCase();
        const scopeClass =
          scope === 'SUMIT'
            ? 'v2-notice-item-sumit'
            : scope === 'SAMARTH'
              ? 'v2-notice-item-samarth'
              : 'v2-notice-item-all';
        const badgeText =
          scope === 'ALL'
            ? 'All Institutes'
            : scope === 'SUMIT'
              ? 'Sumit Institute Notice'
              : scope === 'SAMARTH'
                ? 'Samarth Institute Notice'
                : `${scope} Notice`;
        const rawDate = n.updatedAt || n.createdAt;
        const dateText = rawDate ? new Date(rawDate).toLocaleDateString('en-IN') : '';
        return `
          <div class="v2-notice-item ${scopeClass}">
            <div class="v2-notice-item-head">
              <div class="v2-notice-item-title">📢 ${escapeHtml(n.title)}</div>
              <div class="v2-notice-item-meta">
                <span class="v2-notice-scope-badge">${escapeHtml(badgeText)}</span>
                ${dateText ? `<span class="v2-notice-date">${escapeHtml(dateText)}</span>` : ''}
              </div>
            </div>
            <div class="v2-notice-item-body">${escapeHtml(n.message)}</div>
          </div>
        `;
      })
      .join('');
    noticesBox.innerHTML = `
      <div class="v2-bottom-notices-header">
        <div class="v2-bottom-notices-title">📢 Notifications — ${escapeHtml(instLabel)}</div>
        <span class="v2-bottom-notices-count">${notices.length} ${notices.length === 1 ? 'Notice' : 'Notices'}</span>
      </div>
      <div class="v2-bottom-notices-list">${cardsHtml}</div>
    `;
    noticesBox.style.display = 'block';
  } else {
    noticesBox.innerHTML = '';
    noticesBox.style.display = 'none';
  }
}

function renderStudentExtras(student) {
  const stuPhotoEl = document.getElementById('bannerStuPhoto');
  if (stuPhotoEl) {
    if (student.photoData) {
      stuPhotoEl.src = student.photoData;
      stuPhotoEl.style.display = 'block';
    } else {
      stuPhotoEl.style.display = 'none';
      stuPhotoEl.removeAttribute('src');
    }
  }

  renderStudentNotices(student);

  const pendingCard = document.getElementById('studentFeePendingCard');
  const paidCard = document.getElementById('studentFeePaidCard');
  const fees = student.fees || {};
  if (pendingCard && paidCard) {
    if ((Number(fees.totalFees) || 0) > 0 && (Number(fees.remainingFees) || 0) > 0) {
      document.getElementById('studentFeePendingText').textContent =
        `Aapki ${formatInr(fees.remainingFees)} fees remaining hai. Kripya samay par fees jama karein.`;
      document.getElementById('studentFeePendingSub').textContent =
        `Total Fees: ${formatInr(fees.totalFees)} • Paid: ${formatInr(fees.paidFees)} (${fees.installmentCount || 0}/${fees.maxInstallments || 5} Installments)`;
      document.getElementById('studentFeePendingBadge').textContent = `Remaining: ${formatInr(fees.remainingFees)}`;
      pendingCard.style.display = 'flex';
      paidCard.style.display = 'none';
    } else if (fees.feeStatus === 'PAID') {
      document.getElementById('studentFeePaidText').textContent =
        `${student.instituteName} Receipt No: ${fees.receiptNumber || '-'} • Total Paid: ${formatInr(fees.paidFees)}`;
      pendingCard.style.display = 'none';
      paidCard.style.display = 'flex';
    } else {
      pendingCard.style.display = 'none';
      paidCard.style.display = 'none';
    }
  }
}

function showAuthenticatedUI(student) {
  currentStudent = student;
  studentLoginView.style.display = 'none';
  if (dashboardShell) dashboardShell.style.display = 'block';
  practiceSetupView.style.display = 'block';

  document.getElementById('bannerStudentName').textContent = String(student.fullName || '').trim().toUpperCase();
  const bannerStuIdEl = document.getElementById('bannerStudentId');
  if (bannerStuIdEl) {
    bannerStuIdEl.textContent = `Student ID: ${String(student.studentId || '—').trim().toUpperCase()}`;
  }
  const bannerInstInfoEl = document.getElementById('bannerInstituteInfo');
  if (bannerInstInfoEl) {
    bannerInstInfoEl.textContent = `${student.instituteName} — ${student.instituteAddress}`;
  }
  document.getElementById('bannerInstPhoto').src = student.institutePhoto || '';

  const hdrPhoto = document.getElementById('headerInstPhoto');
  const hdrDiv = document.getElementById('headerDivider');
  if (student.institutePhoto) {
    hdrPhoto.src = student.institutePhoto;
    hdrPhoto.style.display = 'block';
    if (hdrDiv) hdrDiv.style.display = 'block';
  }
  document.getElementById('headerTitle').textContent = student.instituteName;
  document.getElementById('headerSubtitle').textContent = `${student.instituteAddress} • GCC-TBC Typing Practice`;
  const footerInst = document.getElementById('footerInstInfo');
  if (footerInst) {
    footerInst.innerHTML = `<strong>${escapeHtml(student.instituteName)}</strong> (${escapeHtml(student.instituteAddress)})`;
  }

  // Show student's own photo when available; otherwise show institute logo neatly
  const stuPhoto = document.getElementById('bannerStuPhoto');
  const instPhotoFallback = document.getElementById('bannerInstPhoto');
  if (student.photoData && stuPhoto && instPhotoFallback) {
    stuPhoto.src = student.photoData;
    stuPhoto.style.display = 'block';
    instPhotoFallback.style.display = 'none';
  } else if (stuPhoto && instPhotoFallback) {
    stuPhoto.style.display = 'none';
    instPhotoFallback.style.display = 'block';
  }

  renderStudentExtras(student);
  applyAssignedSubjectConstraints();
  startStudentDailyMonitor(student);
  populateSpeeds();
  setStep(1);
  apiJson('/api/stats')
    .then((stats) => {
      document.getElementById('statsText').innerHTML =
        `Active Passages: <strong>${stats.passagesCount}</strong>`;
    })
    .catch(() => {
      document.getElementById('statsText').textContent = 'Ready for practice';
    });
}

function showLoginUI() {
  stopDailyTimers();
  currentStudent = null;
  studentLoginView.style.display = 'flex';
  if (dashboardShell) dashboardShell.style.display = 'none';
  practiceSetupView.style.display = 'none';
  const hdrPhoto = document.getElementById('headerInstPhoto');
  if (hdrPhoto) {
    hdrPhoto.style.display = 'none';
    hdrPhoto.removeAttribute('src');
  }
  const hdrDiv = document.getElementById('headerDivider');
  if (hdrDiv) hdrDiv.style.display = 'none';
  document.getElementById('headerTitle').textContent = 'GCC-TBC → Typing Practice';
  document.getElementById('headerSubtitle').textContent =
    'Student Portal — Login with your Student ID & Password';
  const footerInst = document.getElementById('footerInstInfo');
  if (footerInst) {
    footerInst.innerHTML = '<strong>GCC-TBC Typing Practice Portal</strong>';
  }
  try {
    const savedId = localStorage.getItem(REMEMBER_STU_ID_KEY) || '';
    const idInput = document.getElementById('loginStudentId');
    const remCb = document.getElementById('rememberStudentId');
    if (savedId && idInput) {
      idInput.value = savedId;
      if (remCb) remCb.checked = true;
    }
  } catch {
    // ignore storage failures
  }
}

document.getElementById('studentLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  studentLoginError.style.display = 'none';
  const btn = document.getElementById('studentLoginBtn');
  const sidVal = document.getElementById('loginStudentId').value.trim();
  const rememberChecked = document.getElementById('rememberStudentId')?.checked;
  try {
    if (rememberChecked && sidVal) localStorage.setItem(REMEMBER_STU_ID_KEY, sidVal);
    else localStorage.removeItem(REMEMBER_STU_ID_KEY);
  } catch {
    // ignore storage failures
  }
  btn.disabled = true;
  btn.innerHTML = '<span>SIGNING IN...</span>';
  try {
    const res = await apiJson('/api/student/login', {
      method: 'POST',
      body: JSON.stringify({
        studentId: sidVal,
        password: document.getElementById('loginStudentPassword').value
      })
    });
    showAuthenticatedUI(res.student);
  } catch (err) {
    studentLoginError.style.whiteSpace = 'pre-line';
    studentLoginError.textContent = err.message;
    studentLoginError.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>LOGIN</span><span class="tp-login-arrow" aria-hidden="true">&#10140;</span>';
  }
});

document.getElementById('studentLogoutBtn').addEventListener('click', async () => {
  await apiJson('/api/student/logout', { method: 'POST' });
  showLoginUI();
});

const receiptModal = document.getElementById('receiptModal');
document.getElementById('openMyReceiptBtn')?.addEventListener('click', () => {
  if (!currentStudent) return;
  document.getElementById('receiptModalBody').innerHTML = buildOfficialReceiptHtml(currentStudent, {
    name: currentStudent.instituteName,
    address: currentStudent.instituteAddress,
    photoData: currentStudent.institutePhoto
  });
  receiptModal.classList.remove('hidden');
});
document.getElementById('closeReceiptModalBtn')?.addEventListener('click', () => {
  receiptModal.classList.add('hidden');
});
document.getElementById('printReceiptBtn')?.addEventListener('click', () => {
  window.print();
});
document.getElementById('downloadReceiptBtn')?.addEventListener('click', () => {
  if (!currentStudent) return;
  downloadOfficialReceiptHtml(currentStudent, {
    name: currentStudent.instituteName,
    address: currentStudent.instituteAddress,
    photoData: currentStudent.institutePhoto
  });
});

function selectedLanguage() {
  const checked = document.querySelector('input[name="language"]:checked');
  return checked ? checked.value : 'eng';
}

function populateSpeeds() {
  const lang = selectedLanguage();
  const prev = speedSelect.value;
  const speeds = getAllowedSpeedsForLanguage(lang);
  speedSelect.innerHTML = speeds.map((s) => `<option value="${s}">${s} WPM</option>`).join('');
  if (speeds.map(String).includes(prev)) speedSelect.value = prev;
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
    // fallback
  }
}

function updateReview() {
  const lang = selectedLanguage();
  document.getElementById('reviewLang').textContent = LANGUAGE_LABELS[lang] || 'English';
  document.getElementById('reviewSpeed').textContent = `${speedSelect.value} WPM`;
  document.getElementById('reviewTimed').textContent =
    timedSelect.value === 'yes' ? `Yes (${getStudentExamMinutes()} Minutes)` : 'No (Stopwatch)';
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

  if (currentStep === 2) populateSpeeds();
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
  const params = new URLSearchParams();
  params.set('language', lang);
  params.set('timed', timed);
  params.set('speed', speed);
  if (passageId) params.set('passageId', passageId);
  window.location.href = `practice.html?${params.toString()}`;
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
  if (currentStep < maxSteps) setStep(currentStep + 1);
  else startPractice();
});

async function init() {
  try {
    await apiJson('/api/portal-status');
  } catch {
    // ignore
  }

  try {
    const me = await apiJson('/api/student/me');
    if (me.authenticated && me.student) {
      showAuthenticatedUI(me.student);
      return;
    }
  } catch {
    // Not logged in
  }
  showLoginUI();
}

init();
