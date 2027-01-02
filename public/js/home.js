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

let currentStudent = null;

const studentLoginView = document.getElementById('studentLoginView');
const dashboardShell = document.getElementById('dashboardShell');
const practiceSetupView = document.getElementById('practiceSetupView');
const studentLoginError = document.getElementById('studentLoginError');
const REMEMBER_STU_ID_KEY = 'gcctbc_remember_student_id';

const speedSelect = document.getElementById('speedSelect');
const speedButtonsGrid = document.getElementById('speedButtonsGrid');
const timedSelect = document.getElementById('timedSelect');
const passageSelect = document.getElementById('passageSelect');
const passageDropdownWrap = document.getElementById('passageDropdownWrap');
const passageDropdownBtn = document.getElementById('passageDropdownBtn');
const passageDropdownLabel = document.getElementById('passageDropdownLabel');
const passageDropdownMenu = document.getElementById('passageDropdownMenu');
const passageDropdownSearch = document.getElementById('passageDropdownSearch');
const passageDropdownLegend = document.getElementById('passageDropdownLegend');
const passageDropdownList = document.getElementById('passageDropdownList');
const setupForm = document.getElementById('setupForm');
let cachedPassageOptions = [];
let passageHighlightEnabled = true;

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
  syncEmailPracticeLink();
  loadPassagesForSelection();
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
  const prev = String(speedSelect.value || '');
  const speeds = getAllowedSpeedsForLanguage(lang);
  const selectedSpd = speeds.map(String).includes(prev) ? prev : String(speeds[0] || 30);
  speedSelect.value = selectedSpd;
  if (speedButtonsGrid) {
    speedButtonsGrid.innerHTML = speeds
      .map(
        (s) => `
        <button type="button" class="ql-speed-btn ${String(s) === selectedSpd ? 'active' : ''}" data-speed="${s}" aria-pressed="${String(s) === selectedSpd ? 'true' : 'false'}">
          ⚡ ${s} WPM
        </button>
      `
      )
      .join('');
  }
}

function renderPassageDropdownOptions(filterText = '') {
  if (!passageDropdownList) return;
  const q = String(filterText || '').trim().toLowerCase();
  const currentVal = String(passageSelect.value || '');

  const passTotal = cachedPassageOptions.filter((p) => p.attemptStatus === 'PASS').length;
  const failTotal = cachedPassageOptions.filter((p) => p.attemptStatus === 'FAIL').length;
  const pendingTotal = Math.max(0, cachedPassageOptions.length - passTotal - failTotal);
  if (passageDropdownLegend) {
    if (passageHighlightEnabled) {
      passageDropdownLegend.style.display = 'flex';
      passageDropdownLegend.innerHTML = `
        <span class="ql-lg-pill ql-lg-pass">✓ Pass: ${passTotal}</span>
        <span class="ql-lg-pill ql-lg-fail">✗ Fail: ${failTotal}</span>
        <span class="ql-lg-pill ql-lg-new">Pending: ${pendingTotal}</span>
      `;
    } else {
      passageDropdownLegend.style.display = 'none';
      passageDropdownLegend.innerHTML = '';
    }
  }

  const items = cachedPassageOptions.filter((p) => {
    if (!q) return true;
    return String(p.title || '').toLowerCase().includes(q) || String(p.id).includes(q);
  });
  const rows = [];
  if (!q || 'random passage'.includes(q)) {
    rows.push(`
      <button type="button" class="ql-dd-item ${currentVal === '' ? 'selected' : ''}" data-value="" data-label="🎲 Random Passage" role="option" aria-selected="${currentVal === '' ? 'true' : 'false'}">
        <span class="ql-dd-item-text">🎲 Random Passage</span>
      </button>
    `);
  }
  for (const p of items) {
    const val = String(p.id);
    const st = passageHighlightEnabled ? String(p.attemptStatus || '').toUpperCase() : '';
    const statusClass = st === 'PASS' ? 'ql-dd-pass' : st === 'FAIL' ? 'ql-dd-fail' : '';
    const prefix = st === 'PASS' ? '✓ ' : st === 'FAIL' ? '✗ ' : '';
    const baseLabel = `${p.title} (${p.wordCount} words)`;
    const displayLabel = `${prefix}${baseLabel}`;
    const badgeHtml =
      st === 'PASS'
        ? '<span class="ql-dd-status pass">✓ PASS</span>'
        : st === 'FAIL'
          ? '<span class="ql-dd-status fail">✗ FAIL</span>'
          : '';
    rows.push(`
      <button type="button" class="ql-dd-item ${statusClass} ${currentVal === val ? 'selected' : ''}" data-value="${escapeHtml(val)}" data-label="${escapeHtml(displayLabel)}" role="option" aria-selected="${currentVal === val ? 'true' : 'false'}">
        <span class="ql-dd-item-text">${escapeHtml(baseLabel)}</span>
        ${badgeHtml}
      </button>
    `);
  }
  passageDropdownList.innerHTML =
    rows.length > 0
      ? rows.join('')
      : '<div class="ql-dd-empty">No matching passage found</div>';
}

function closePassageDropdown() {
  if (!passageDropdownMenu || !passageDropdownBtn) return;
  passageDropdownMenu.style.display = 'none';
  passageDropdownBtn.setAttribute('aria-expanded', 'false');
}

function openPassageDropdown() {
  if (!passageDropdownMenu || !passageDropdownBtn) return;
  const rect = passageDropdownBtn.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const spaceAbove = rect.top;
  passageDropdownMenu.classList.toggle('open-up', spaceBelow < 320 && spaceAbove > spaceBelow);
  passageDropdownMenu.style.display = 'flex';
  passageDropdownBtn.setAttribute('aria-expanded', 'true');
  if (passageDropdownSearch) {
    passageDropdownSearch.value = '';
  }
  renderPassageDropdownOptions('');
  setTimeout(() => passageDropdownSearch?.focus(), 0);
}

function getLastPassageStorageKey(lang, speed) {
  const sid = String(currentStudent?.studentId || 'GUEST').trim().toUpperCase();
  return `gcctbc_last_pid_${sid}_${lang}_${speed}`;
}

function pickNextDefaultPassage(list, lastAttemptedId) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const lastId = Number(lastAttemptedId || 0);
  if (lastId > 0) {
    const idx = list.findIndex((p) => Number(p.id) === lastId);
    if (idx !== -1) {
      // Pick the next unattempted passage right after the last practiced one
      for (let offset = 1; offset <= list.length; offset++) {
        const cand = list[(idx + offset) % list.length];
        if (!cand.attemptStatus) return cand;
      }
      // If all passages have been attempted at least once, move strictly to the next one
      return list[(idx + 1) % list.length];
    }
  }
  // No previous attempt found: select first unattempted passage (never Random by default)
  return list.find((p) => !p.attemptStatus) || list[0];
}

async function loadPassagesForSelection() {
  const lang = selectedLanguage();
  const speed = speedSelect.value || '30';
  const countBadge = document.getElementById('passageAvailCount');
  cachedPassageOptions = [];
  passageSelect.value = '';
  if (passageDropdownLabel) passageDropdownLabel.textContent = 'Loading passages...';
  if (countBadge) countBadge.textContent = 'Loading...';
  renderPassageDropdownOptions('');
  try {
    const data = await apiJson(`/api/passages?language=${encodeURIComponent(lang)}&speed=${encodeURIComponent(speed)}`);
    passageHighlightEnabled = data.highlightEnabled !== false;
    cachedPassageOptions = data.passages || [];
    if (countBadge) countBadge.textContent = `${cachedPassageOptions.length} passages`;

    let lastPid = Number(data.lastAttemptedPassageId || 0);
    if (!lastPid) {
      try {
        lastPid = Number(localStorage.getItem(getLastPassageStorageKey(lang, speed)) || 0);
      } catch {
        lastPid = 0;
      }
    }

    const nextPassage = pickNextDefaultPassage(cachedPassageOptions, lastPid);
    if (nextPassage) {
      passageSelect.value = String(nextPassage.id);
      const st = passageHighlightEnabled ? String(nextPassage.attemptStatus || '').toUpperCase() : '';
      const prefix = st === 'PASS' ? '✓ ' : st === 'FAIL' ? '✗ ' : '';
      if (passageDropdownLabel) {
        passageDropdownLabel.textContent = `${prefix}${nextPassage.title} (${nextPassage.wordCount} words)`;
      }
    } else {
      passageSelect.value = '';
      if (passageDropdownLabel) passageDropdownLabel.textContent = 'No passages available';
    }
    renderPassageDropdownOptions(passageDropdownSearch?.value || '');
  } catch {
    if (countBadge) countBadge.textContent = '';
    if (passageDropdownLabel) passageDropdownLabel.textContent = '🎲 Random Passage';
  }
}

function startPractice() {
  const lang = selectedLanguage();
  const speed = speedSelect.value || '30';
  const timed = timedSelect.value || 'yes';
  const passageId = passageSelect.value;
  if (passageId) {
    try {
      localStorage.setItem(getLastPassageStorageKey(lang, speed), String(passageId));
    } catch {
      // ignore storage errors
    }
  }
  const params = new URLSearchParams();
  params.set('language', lang);
  params.set('timed', timed);
  params.set('speed', speed);
  if (passageId) params.set('passageId', passageId);
  window.location.href = `practice.html?${params.toString()}`;
}

function syncEmailPracticeLink() {
  const link = document.getElementById('openEmailPracticeBtn');
  if (!link) return;
  const lang = selectedLanguage();
  const rawSpd = Number(speedSelect.value || 30);
  const spd = rawSpd === 40 ? 40 : 30;
  link.href = `email.html?language=${encodeURIComponent(lang)}&speed=${encodeURIComponent(spd)}`;
}

document.querySelectorAll('.radio-card input[name="language"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    document.querySelectorAll('.radio-card').forEach((c) => c.classList.remove('selected'));
    radio.closest('.radio-card').classList.add('selected');
    populateSpeeds();
    syncEmailPracticeLink();
    loadPassagesForSelection();
  });
});

speedButtonsGrid?.addEventListener('click', (e) => {
  const btn = e.target.closest('.ql-speed-btn');
  if (!btn) return;
  const spd = String(btn.dataset.speed || '30');
  speedSelect.value = spd;
  speedButtonsGrid.querySelectorAll('.ql-speed-btn').forEach((b) => {
    const isAct = b.dataset.speed === spd;
    b.classList.toggle('active', isAct);
    b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
  });
  syncEmailPracticeLink();
  loadPassagesForSelection();
});

setupForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  closePassageDropdown();
  startPractice();
});

passageDropdownBtn?.addEventListener('click', () => {
  const isOpen = passageDropdownMenu?.style.display !== 'none';
  if (isOpen) closePassageDropdown();
  else openPassageDropdown();
});

passageDropdownSearch?.addEventListener('input', (e) => {
  renderPassageDropdownOptions(e.target.value);
});

passageDropdownList?.addEventListener('click', (e) => {
  const item = e.target.closest('.ql-dd-item');
  if (!item) return;
  passageSelect.value = item.dataset.value || '';
  if (passageDropdownLabel) passageDropdownLabel.textContent = item.dataset.label || '🎲 Random Passage';
  closePassageDropdown();
});

document.addEventListener('click', (e) => {
  if (passageDropdownWrap && !passageDropdownWrap.contains(e.target)) {
    closePassageDropdown();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePassageDropdown();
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
