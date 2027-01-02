import {
  LANGUAGE_LABELS,
  SUBJECT_OPTIONS,
  formatSubjectLabel,
  escapeHtml,
  apiJson,
  formatInr,
  compressImageToDataUrl,
  buildOfficialReceiptHtml,
  downloadOfficialReceiptHtml
} from './common.js?v=20';
import {
  parseExcelBufferToRows,
  mapExcelRowsToStudents,
  buildSampleXlsxUint8Array,
  buildSampleCsvText
} from './excel.js?v=20';
import {
  extractPagesFromDocxBuffer,
  extractPagesFromPdfBuffer,
  runOcrOnPdfPage,
  deriveTitleFromPage,
  validateImportedPassage,
  normalizeFingerprint
} from './passage-import.js?v=1';

const loginView = document.getElementById('loginView');
const adminDashboardShell = document.getElementById('adminDashboardShell');
const dashboardView = document.getElementById('dashboardView');
const REMEMBER_ADMIN_USER_KEY = 'gcctbc_remember_admin_user';
const logoutBtn = document.getElementById('logoutBtn');
const loginError = document.getElementById('loginError');
const loginSuccess = document.getElementById('loginSuccess');
const adminAlert = document.getElementById('adminAlert');

let cachedPassages = [];
let cachedStudents = [];
let cachedInstitutes = [];
let cachedNotifications = [];
let cachedAttendanceRecords = [];
let cachedAttendanceTotals = [];
let lastAttendanceReportHtml = '';
let lastAttendanceReportFile = 'attendance-report';
let currentStudentPhotoData = '';
let activeInstallmentStudentId = null;
let activeReceiptStudent = null;
let portalOnlineState = true;
let portalCountdownTimer = null;

function showAlert(msg, type = 'success') {
  adminAlert.textContent = msg;
  adminAlert.className = `alert alert-${type}`;
  adminAlert.style.display = 'block';
  setTimeout(() => {
    adminAlert.style.display = 'none';
  }, 5000);
}

const ADMIN_ACTIVE_TAB_KEY = 'gcctbc_admin_active_tab';

function switchTab(tabId, { persist = true } = {}) {
  const targetPane = document.getElementById(tabId);
  if (!targetPane || !targetPane.classList.contains('tab-pane')) return;
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach((pane) => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
  if (persist) {
    try {
      sessionStorage.setItem(ADMIN_ACTIVE_TAB_KEY, tabId);
    } catch {
      // ignore storage failures
    }
  }
  if (tabId === 'resultsTab') loadResults();
  if (tabId === 'institutesTab') loadInstitutes();
  if (tabId === 'feesTab') renderFeesReport();
  if (tabId === 'attendanceTab') {
    populateAttendanceStudentDropdown();
    loadAttendance();
  }
  if (tabId === 'loginTimeTab') loadLoginTimeTab();
  if (tabId === 'importPassagesTab') syncImportGroupDropdown();
  if (tabId === 'noticesTab') {
    loadNotifications();
  }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.getElementById('openExcelBulkTabBtn')?.addEventListener('click', () => {
  switchTab('excelStudentsTab');
});

// --- Portal ON/OFF & Auto-Timer ---
function formatPortalCountdown(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function durationLabel(mins) {
  const n = Number(mins) || 0;
  if (n <= 0) return 'Always ON (Unlimited)';
  if (n === 60) return '1 Hour';
  if (n === 90) return '1 Hr 30 Min';
  if (n === 1440) return 'Full Day (24 Hours)';
  if (n % 60 === 0) return `${n / 60} Hours`;
  return `${n} Minutes`;
}

async function loadPortalStatus() {
  if (portalCountdownTimer) {
    clearInterval(portalCountdownTimer);
    portalCountdownTimer = null;
  }
  try {
    const status = await apiJson('/api/portal-status');
    portalOnlineState = Boolean(status.online);
    const badge = document.getElementById('portalStatusBadge');
    const btn = document.getElementById('togglePortalBtn');
    const applyBtn = document.getElementById('applyPortalTimerBtn');
    const durSelect = document.getElementById('portalDuration');
    const timerHint = document.getElementById('portalTimerHint');
    const msgInput = document.getElementById('portalOfflineMsg');

    if (status.message && !msgInput.value) msgInput.value = status.message;
    if (status.durationMinutes !== undefined) {
      const valStr = String(Number(status.durationMinutes) || 0);
      if (Array.from(durSelect.options).some((o) => o.value === valStr)) {
        durSelect.value = valStr;
      }
    }

    if (portalOnlineState) {
      badge.className = 'badge badge-pass';
      btn.textContent = 'Turn Portal OFF (Band)';
      btn.className = 'btn btn-sm btn-danger';
      applyBtn.style.display = 'inline-flex';

      const untilMs = status.onlineUntil ? Date.parse(status.onlineUntil) : NaN;
      if (status.onlineUntil && Number.isFinite(untilMs)) {
        const updateClock = () => {
          const remSec = Math.max(0, Math.ceil((untilMs - Date.now()) / 1000));
          if (remSec <= 0) {
            loadPortalStatus();
            return;
          }
          badge.textContent = `ONLINE • ${formatPortalCountdown(remSec)}`;
          timerHint.textContent = `Portal ${durationLabel(status.durationMinutes)} ke liye ON hai (Auto-OFF at ${new Date(untilMs).toLocaleTimeString()}).`;
        };
        updateClock();
        portalCountdownTimer = setInterval(updateClock, 1000);
      } else {
        badge.textContent = 'ONLINE (ALWAYS ON)';
        timerHint.textContent = 'Portal Always ON hai (Manual OFF ya time limit yahan se set karein).';
      }
    } else {
      badge.textContent = 'BAND (OFFLINE)';
      badge.className = 'badge badge-fail';
      btn.textContent = 'Turn Portal ON (Online)';
      btn.className = 'btn btn-sm btn-success';
      applyBtn.style.display = 'none';
      timerHint.textContent = 'Portal abhi BAND hai. Upar time chunein (1 Hr, 1:30 Hr, 2 Hr, 3 Hr, Full Day) aur "Turn Portal ON" dabayein.';
    }
  } catch {
    // ignore
  }
}

async function savePortalSetting(online) {
  const durationMinutes = Number(document.getElementById('portalDuration').value || 0);
  const message = document.getElementById('portalOfflineMsg').value.trim();
  const res = await apiJson('/api/admin/portal-status', {
    method: 'POST',
    body: JSON.stringify({ online, durationMinutes, message })
  });
  await Promise.all([loadPortalStatus(), loadCloudStatus()]);
  const note = res.cloudPublished ? ' (Online Synced!)' : '';
  if (online) {
    showAlert(`Student Portal ab ${durationLabel(durationMinutes)} ke liye ONLINE hai!${note}`);
  } else {
    showAlert(`Student Portal ab BAND (Offline) kar diya gaya hai.${note}`);
  }
}

document.getElementById('togglePortalBtn').addEventListener('click', async () => {
  try {
    await savePortalSetting(!portalOnlineState);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('applyPortalTimerBtn').addEventListener('click', async () => {
  try {
    await savePortalSetting(true);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// --- Cloud Sync Status & Publish ---
async function loadCloudStatus() {
  try {
    const st = await apiJson('/api/admin/cloud-status');
    const badge = document.getElementById('cloudStatusBadge');
    const hint = document.getElementById('cloudStatusHint');
    const topBtn = document.getElementById('publishOnlineBtn');
    const syncPanel = document.getElementById('cloudTokenFormWrap');
    const syncDesc = document.getElementById('cloudSyncDesc');
    const lastSync = document.getElementById('cloudLastSyncText');

    if (st.mode === 'server') {
      badge.textContent = 'LIVE SERVER DB';
      badge.className = 'badge badge-pass';
      hint.textContent = ' | Server database connected: sab changes automatically sabhi online students ko dikhenge.';
      topBtn.style.display = 'none';
      syncPanel.style.display = 'none';
      syncDesc.textContent =
        st.message || 'Live Node.js server database connected hai — sabhi passages aur students automatically online save hote hain.';
      return;
    }

    syncPanel.style.display = 'block';
    document.getElementById('ghPrimaryRepo').value = st.primaryRepo || 'blacknsk22-png/blacknsk22-png.github.io';
    document.getElementById('ghPrimaryBranch').value = st.primaryBranch || 'main';
    document.getElementById('ghMirrorRepo').value = st.mirrorRepo || 'blacknsk22-png/gcc-tbc-typing-app';
    document.getElementById('ghMirrorBranch').value = st.mirrorBranch || 'gh-pages';
    document.getElementById('ghAutoPublish').checked = Boolean(st.autoPublish);
    if (st.hasToken) {
      document.getElementById('ghTokenInput').placeholder = `Saved Token (${st.tokenPreview || '****'}) — leave blank to keep`;
    }
    if (lastSync) {
      lastSync.textContent = st.lastPublishedAt
        ? `Last published: ${new Date(st.lastPublishedAt).toLocaleString()}`
        : 'Not published from this browser yet';
    }

    if (!st.configured) {
      badge.textContent = 'SYNC SETUP NEEDED';
      badge.className = 'badge badge-fail';
      hint.textContent =
        ' | Sabhi online students ko naye passages dikhane ke liye "Backup, Restore & Cloud" tab mein 1-time GitHub Token save karein.';
      topBtn.style.display = 'none';
    } else if (st.dirty) {
      badge.textContent = 'UNPUBLISHED CHANGES';
      badge.className = 'badge badge-fail';
      hint.textContent = ' | Naye changes online bhejne ke liye "Publish Online" dabayein.';
      topBtn.style.display = 'inline-flex';
    } else {
      badge.textContent = 'CLOUD SYNCED';
      badge.className = 'badge badge-pass';
      hint.textContent = ' | GitHub Cloud Sync connected hai.';
      topBtn.style.display = 'inline-flex';
    }
  } catch {
    // ignore
  }
}

async function publishAllOnline() {
  const btns = [document.getElementById('publishOnlineBtn'), document.getElementById('publishOnlineNowBtn')].filter(Boolean);
  btns.forEach((b) => {
    b.disabled = true;
  });
  try {
    const res = await apiJson('/api/admin/cloud-publish', { method: 'POST', body: '{}' });
    await loadCloudStatus();
    showAlert(res.message || 'Online publish ho gaya! ~30 seconds mein sabhi students ko naye passages dikhne lagenge.');
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btns.forEach((b) => {
      b.disabled = false;
    });
  }
}

document.getElementById('publishOnlineBtn').addEventListener('click', publishAllOnline);
document.getElementById('publishOnlineNowBtn').addEventListener('click', publishAllOnline);

document.getElementById('saveCloudCfgBtn').addEventListener('click', async () => {
  try {
    const res = await apiJson('/api/admin/cloud-config', {
      method: 'POST',
      body: JSON.stringify({
        token: document.getElementById('ghTokenInput').value.trim(),
        primaryRepo: document.getElementById('ghPrimaryRepo').value.trim(),
        primaryBranch: document.getElementById('ghPrimaryBranch').value.trim(),
        mirrorRepo: document.getElementById('ghMirrorRepo').value.trim(),
        mirrorBranch: document.getElementById('ghMirrorBranch').value.trim(),
        autoPublish: document.getElementById('ghAutoPublish').checked
      })
    });
    document.getElementById('ghTokenInput').value = '';
    await loadCloudStatus();
    showAlert(res.message || 'GitHub Cloud Sync saved & verified!');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// --- Auth & Forgot Password ---
async function checkAuth() {
  try {
    const me = await apiJson('/api/admin/me');
    loginView.style.display = 'none';
    if (adminDashboardShell) adminDashboardShell.style.display = 'block';
    dashboardView.style.display = 'block';
    logoutBtn.style.display = 'inline-flex';
    document.getElementById('currentAdminUserLabel').textContent = me.username || 'admin';
    await Promise.all([loadPortalStatus(), loadCloudStatus(), loadInstitutes(), loadStudents(), loadPassages(), loadNotifications(), loadPassageHighlightSettings()]);
    const editPid = Number(new URLSearchParams(window.location.search).get('editPassageId') || 0);
    if (Number.isInteger(editPid) && editPid > 0) {
      openPassageEditById(editPid);
    } else {
      try {
        const savedTab = sessionStorage.getItem(ADMIN_ACTIVE_TAB_KEY);
        if (savedTab && document.getElementById(savedTab)?.classList.contains('tab-pane')) {
          switchTab(savedTab, { persist: false });
        }
      } catch {
        // ignore storage failures
      }
    }
  } catch {
    loginView.style.display = 'flex';
    if (adminDashboardShell) adminDashboardShell.style.display = 'none';
    dashboardView.style.display = 'none';
    logoutBtn.style.display = 'none';
    try {
      const savedUser = localStorage.getItem(REMEMBER_ADMIN_USER_KEY) || '';
      const uEl = document.getElementById('loginUsername');
      const rEl = document.getElementById('rememberAdminUser');
      if (savedUser && uEl) {
        uEl.value = savedUser;
        if (rEl) rEl.checked = true;
      }
    } catch {
      // ignore storage failures
    }
  }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.style.display = 'none';
  loginSuccess.style.display = 'none';
  const username = document.getElementById('loginUsername').value.trim();
  const remChecked = document.getElementById('rememberAdminUser')?.checked;
  const loginBtn = document.getElementById('adminLoginBtn');
  try {
    if (remChecked && username) localStorage.setItem(REMEMBER_ADMIN_USER_KEY, username);
    else localStorage.removeItem(REMEMBER_ADMIN_USER_KEY);
  } catch {
    // ignore storage failures
  }
  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.innerHTML = '<span>SIGNING IN...</span>';
  }
  try {
    await apiJson('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password: document.getElementById('loginPassword').value
      })
    });
    await checkAuth();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.style.display = 'block';
  } finally {
    if (loginBtn) {
      loginBtn.disabled = false;
      loginBtn.innerHTML = '<span>LOGIN</span><span class="tp-login-arrow" aria-hidden="true">&#10140;</span>';
    }
  }
});

logoutBtn.addEventListener('click', async () => {
  try {
    sessionStorage.removeItem(ADMIN_ACTIVE_TAB_KEY);
  } catch {
    // ignore
  }
  await apiJson('/api/admin/logout', { method: 'POST' });
  await checkAuth();
});

// --- Students CRUD ---
function renderSubjectCheckboxes(selected = []) {
  const grid = document.getElementById('stuSubjectsGrid');
  if (!grid) return;
  const set = new Set(selected);
  grid.innerHTML = SUBJECT_OPTIONS.map(
    (s) => `
      <label class="subject-chip">
        <input type="checkbox" name="stuSubject" value="${escapeHtml(s.code)}" ${set.has(s.code) ? 'checked' : ''} />
        <span>${escapeHtml(s.label)}</span>
      </label>
    `
  ).join('');
}

function getCheckedSubjects() {
  return Array.from(document.querySelectorAll('input[name="stuSubject"]:checked')).map((el) => el.value);
}

renderSubjectCheckboxes(['eng-30']);

document.getElementById('selectAllSubjectsBtn').addEventListener('click', () => {
  document.querySelectorAll('input[name="stuSubject"]').forEach((el) => {
    el.checked = true;
  });
});

document.getElementById('clearSubjectsBtn').addEventListener('click', () => {
  document.querySelectorAll('input[name="stuSubject"]').forEach((el) => {
    el.checked = false;
  });
});

function formatDailyLimitCell(s) {
  const mins = Number(s.dailyAccessMinutes) || 0;
  if (mins <= 0) return '<span class="badge badge-pass">Full Day</span>';
  const label = mins === 60 ? '1 Hr' : mins === 90 ? '1.5 Hr' : `${mins / 60} Hr`;
  const rem = Number(s.remainingSeconds ?? 0);
  if (rem <= 0) {
    return `<div><span class="badge badge-fail">${label} / Day</span><div style="font-size:11px;color:#b42318;margin-top:3px;">Today Full</div></div>`;
  }
  return `<div><span class="badge badge-info">${label} / Day</span><div style="font-size:11px;color:var(--muted);margin-top:3px;">${formatPortalCountdown(rem)} left</div></div>`;
}

function formatStudentFeeCell(s) {
  const f = s.fees || {};
  const total = Number(f.totalFees) || 0;
  if (total <= 0) return '<span style="font-size:12px;color:var(--muted);">Not Set</span>';
  if (f.feeStatus === 'PAID') {
    return `<div><span class="badge badge-pass">PAID ${formatInr(f.paidFees)}</span><div style="font-size:11px;color:#15803d;margin-top:3px;">Receipt: <strong>${escapeHtml(f.receiptNumber || '-')}</strong></div></div>`;
  }
  return `<div><span class="badge badge-fail">Due ${formatInr(f.remainingFees)}</span><div style="font-size:11px;color:var(--muted);margin-top:3px;">Paid ${formatInr(f.paidFees)} / ${formatInr(total)} (${f.installmentCount || 0}/5)</div></div>`;
}

async function loadStudents() {
  const q = document.getElementById('filterStuQuery').value.trim();
  const instituteId = document.getElementById('filterStuInst').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (instituteId) params.set('instituteId', instituteId);

  const [data, sessData] = await Promise.all([
    apiJson(`/api/admin/students?${params.toString()}`),
    apiJson('/api/admin/sessions').catch(() => ({ activeSessions: [] }))
  ]);
  const activeSessionMap = new Map(
    (sessData.activeSessions || []).map((as) => [String(as.studentId || '').toUpperCase(), as])
  );
  cachedStudents = data.students || [];
  document.getElementById('studentCountBadge').textContent = String(cachedStudents.length);
  renderFeesReport();
  populateAttendanceStudentDropdown();

  const tbody = document.getElementById('studentsTableBody');
  if (cachedStudents.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No students found.</td></tr>';
    return;
  }

  tbody.innerHTML = cachedStudents
    .map((s) => {
      const activeSess = activeSessionMap.get(String(s.studentId || '').toUpperCase()) || null;
      const isLoggedIn = Boolean(activeSess);
      const devHint = activeSess?.deviceInfo ? ` (${activeSess.deviceInfo}${activeSess.ipAddress ? ' • ' + activeSess.ipAddress : ''})` : '';
      const hlEnabled = s.highlightState ? s.highlightState.enabled !== false : true;
      const hlResetAt = String(s.highlightState?.resetAt || '');
      return `
      <tr>
        <td class="stu-col-id"><strong>${escapeHtml(s.studentId)}</strong></td>
        <td class="stu-col-name">
          <div style="display:flex;align-items:center;gap:6px;">
            ${s.photoData ? `<img class="student-thumb" src="${escapeHtml(s.photoData)}" alt="" />` : ''}
            <span style="font-weight:600;line-height:1.25;">${escapeHtml(s.fullName)}</span>
          </div>
        </td>
        <td class="stu-col-inst"><span class="badge badge-info" style="font-size:10.5px;">${escapeHtml(s.instituteId)}</span></td>
        <td class="stu-col-subjects">
          <div class="stu-subjects-wrap">
            ${(s.subjects || [])
              .map((code) => `<span class="badge badge-info">${escapeHtml(formatSubjectLabel(code))}</span>`)
              .join('')}
          </div>
        </td>
        <td class="stu-col-time">${formatDailyLimitCell(s)}</td>
        <td class="stu-col-fees">${formatStudentFeeCell(s)}</td>
        <td class="stu-col-status">
          <div class="stu-status-stack">
            <span class="badge ${s.isActive ? 'badge-pass' : 'badge-fail'}">
              ${s.isActive ? 'Active' : 'Blocked'}
            </span>
            <span class="badge ${isLoggedIn ? 'badge-pass' : 'badge-info'}" title="${escapeHtml(isLoggedIn ? 'Online' + devHint : 'Not logged in')}">
              ${isLoggedIn ? '🟢 Logged In' : 'Offline'}
            </span>
            <span class="badge ${s.backspaceAllowed !== false ? 'badge-info' : 'badge-fail'}">
              Bksp: ${s.backspaceAllowed !== false ? 'ON' : 'OFF'}
            </span>
            <span class="badge ${s.isHandicap ? 'badge-fail' : 'badge-info'}">
              ${s.isHandicap ? 'Handicap: Yes (10m)' : 'Exam: 7m'}
            </span>
            <span class="badge ${hlEnabled ? 'badge-pass' : 'badge-info'}">
              HL: ${hlEnabled ? 'ON' : 'OFF'}${hlResetAt ? ' (Reset)' : ''}
            </span>
          </div>
        </td>
        <td class="stu-col-actions">
          <div class="student-actions-grid">
            ${isLoggedIn ? `<button type="button" class="btn btn-sm btn-danger force-logout-stu-btn" data-sid="${escapeHtml(s.studentId)}" title="Is student ko PC se turant logout karein${escapeHtml(devHint)}">⏏ Logout</button>` : ''}
            <button type="button" class="btn btn-sm btn-primary edit-stu-btn" data-id="${s.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-ghost fees-stu-btn" data-id="${s.id}" title="Fees &amp; Installments">₹ Fees</button>
            <button type="button" class="btn btn-sm btn-danger del-stu-btn" data-id="${s.id}">Delete</button>
            <button type="button" class="btn btn-sm ${s.backspaceAllowed !== false ? 'btn-ghost' : 'btn-primary'} toggle-bksp-btn" data-id="${s.id}" data-bksp="${s.backspaceAllowed !== false ? '1' : '0'}" title="Backspace ON/OFF karein">
              ${s.backspaceAllowed !== false ? 'Bksp: ON' : 'Bksp: OFF'}
            </button>
            <button type="button" class="btn btn-sm ${s.isHandicap ? 'btn-primary' : 'btn-ghost'} toggle-handicap-btn" data-id="${s.id}" data-handicap="${s.isHandicap ? '1' : '0'}" title="Handicap Yes/No (10 Min / 7 Min)">
              ${s.isHandicap ? 'HC: Yes' : 'HC: No'}
            </button>
            <button type="button" class="btn btn-sm ${s.isActive ? 'btn-ghost' : 'btn-success'} toggle-stu-btn" data-id="${s.id}" data-active="${s.isActive ? '1' : '0'}">
              ${s.isActive ? 'Block' : 'Unblock'}
            </button>
            <button type="button" class="btn btn-sm ${hlEnabled ? 'btn-success' : 'btn-ghost'} toggle-stu-hl-btn" data-sid="${escapeHtml(s.studentId)}" data-hl="${hlEnabled ? '1' : '0'}" title="Sirf is student ka PASS/FAIL highlight ON/OFF karein">
              ${hlEnabled ? '🎨 HL: ON' : '🎨 HL: OFF'}
            </button>
            <button type="button" class="btn btn-sm btn-ghost reset-stu-hl-btn" data-sid="${escapeHtml(s.studentId)}" title="Sirf is student ke purane highlights clear karein (Exam Results safe rahenge)">↺ Clear HL</button>
            ${hlResetAt ? `<button type="button" class="btn btn-sm btn-ghost restore-stu-hl-btn" data-sid="${escapeHtml(s.studentId)}" title="Sirf is student ke purane highlights wapas dikhayein">↩ Restore HL</button>` : ''}
            ${Number(s.dailyUsedSeconds) > 0 && Number(s.dailyAccessMinutes) > 0 ? `<button type="button" class="btn btn-sm btn-ghost reset-time-btn" data-id="${s.id}" title="Aaj ka time reset karein">↻ Reset</button>` : ''}
          </div>
        </td>
      </tr>
    `;
    })
    .join('');
}

document.getElementById('filterStuQuery').addEventListener('input', loadStudents);
document.getElementById('filterStuInst').addEventListener('change', loadStudents);

function setStudentPhotoPreview(dataUrl) {
  currentStudentPhotoData = dataUrl || '';
  const prev = document.getElementById('stuPhotoPreview');
  const clrBtn = document.getElementById('clearStuPhotoBtn');
  if (currentStudentPhotoData) {
    prev.src = currentStudentPhotoData;
    prev.style.display = 'inline-block';
    clrBtn.style.display = 'inline-flex';
  } else {
    prev.style.display = 'none';
    prev.removeAttribute('src');
    clrBtn.style.display = 'none';
  }
}

document.getElementById('stuPhotoFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const dataUrl = await compressImageToDataUrl(file, 220);
    setStudentPhotoPreview(dataUrl);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('clearStuPhotoBtn').addEventListener('click', () => {
  document.getElementById('stuPhotoFile').value = '';
  setStudentPhotoPreview('');
});

function resetStudentForm() {
  document.getElementById('editStudentDbId').value = '';
  document.getElementById('studentForm').reset();
  document.getElementById('stuId').disabled = false;
  document.getElementById('stuDailyMinutes').value = '0';
  document.getElementById('stuTotalFees').value = '0';
  document.getElementById('stuInitialPaid').value = '0';
  document.getElementById('stuInitialPaidGroup').style.display = 'block';
  document.getElementById('stuInitialModeGroup').style.display = 'block';
  document.getElementById('stuActive').checked = true;
  document.getElementById('stuBackspaceAllowed').value = '0';
  document.getElementById('stuHandicap').value = '0';
  setStudentPhotoPreview('');
  renderSubjectCheckboxes(['eng-30']);
  document.getElementById('studentFormHeading').textContent = 'Add New Student ID & Password';
  document.getElementById('stuPwdHint').textContent = '';
  document.getElementById('saveStudentBtn').textContent = 'Save Student';
  document.getElementById('cancelStudentEditBtn').style.display = 'none';
}

document.getElementById('cancelStudentEditBtn').addEventListener('click', resetStudentForm);

document.getElementById('studentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('editStudentDbId').value;
  const subjects = getCheckedSubjects();
  if (subjects.length === 0) {
    showAlert('Kam se kam 1 subject select karein.', 'error');
    return;
  }
  const payload = {
    instituteId: document.getElementById('stuInstitute').value,
    studentId: document.getElementById('stuId').value.trim(),
    fullName: document.getElementById('stuName').value.trim(),
    password: document.getElementById('stuPwd').value,
    dailyAccessMinutes: Number(document.getElementById('stuDailyMinutes').value || 0),
    photoData: currentStudentPhotoData,
    totalFees: Math.max(0, Math.round(Number(document.getElementById('stuTotalFees').value || 0))),
    subjects,
    backspaceAllowed: document.getElementById('stuBackspaceAllowed').value !== '0',
    isHandicap: document.getElementById('stuHandicap').value === '1',
    isActive: document.getElementById('stuActive').checked
  };
  if (!editId) {
    payload.initialPaidAmount = Math.max(0, Math.round(Number(document.getElementById('stuInitialPaid').value || 0)));
    payload.initialPaymentMode = document.getElementById('stuInitialMode').value;
  }

  try {
    if (editId) {
      await apiJson(`/api/admin/students/${editId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showAlert('Student updated successfully!');
    } else {
      await apiJson('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      showAlert(`Student "${payload.studentId.toUpperCase()}" created!`);
    }
    resetStudentForm();
    await Promise.all([loadStudents(), loadCloudStatus()]);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('studentsTableBody').addEventListener('click', async (e) => {
  const forceOutBtn = e.target.closest('.force-logout-stu-btn');
  if (forceOutBtn) {
    const sid = forceOutBtn.dataset.sid;
    forceOutBtn.disabled = true;
    try {
      await apiJson('/api/admin/sessions/force-logout', {
        method: 'POST',
        body: JSON.stringify({ studentId: sid })
      });
      showAlert(`Student ${sid} ko PC se logout kar diya gaya hai. Ab woh dusre PC par login kar sakte hain.`);
      await Promise.all([loadStudents(), loadLoginTimeTab()]);
    } catch (err) {
      showAlert(err.message, 'error');
      forceOutBtn.disabled = false;
    }
    return;
  }

  const feesBtn = e.target.closest('.fees-stu-btn');
  if (feesBtn) {
    openInstallmentModal(Number(feesBtn.dataset.id));
    return;
  }

  const toggleStuHlBtn = e.target.closest('.toggle-stu-hl-btn');
  if (toggleStuHlBtn) {
    const sid = toggleStuHlBtn.dataset.sid;
    const currentlyOn = toggleStuHlBtn.dataset.hl === '1';
    try {
      await apiJson(`/api/admin/students/${encodeURIComponent(sid)}/passage-highlight`, {
        method: 'POST',
        body: JSON.stringify({ enabled: !currentlyOn })
      });
      showAlert(
        !currentlyOn
          ? `Student ${sid} ke PASS/FAIL highlights ON kar diye gaye.`
          : `Sirf student ${sid} ke PASS/FAIL highlights OFF kar diye gaye (baaki students par koi asar nahi).`
      );
      await loadStudents();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const resetStuHlBtn = e.target.closest('.reset-stu-hl-btn');
  if (resetStuHlBtn) {
    const sid = resetStuHlBtn.dataset.sid;
    try {
      await apiJson(`/api/admin/students/${encodeURIComponent(sid)}/passage-highlight`, {
        method: 'POST',
        body: JSON.stringify({ resetNow: true })
      });
      showAlert(`Sirf student ${sid} ke purane PASS/FAIL highlights clear ho gaye! (Exam Results safe hain.)`);
      await loadStudents();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const restoreStuHlBtn = e.target.closest('.restore-stu-hl-btn');
  if (restoreStuHlBtn) {
    const sid = restoreStuHlBtn.dataset.sid;
    try {
      await apiJson(`/api/admin/students/${encodeURIComponent(sid)}/passage-highlight`, {
        method: 'POST',
        body: JSON.stringify({ restoreAll: true })
      });
      showAlert(`Student ${sid} ke purane PASS/FAIL highlights wapas restore ho gaye.`);
      await loadStudents();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const toggleHandicapBtn = e.target.closest('.toggle-handicap-btn');
  if (toggleHandicapBtn) {
    const id = Number(toggleHandicapBtn.dataset.id);
    const currentlyHandicap = toggleHandicapBtn.dataset.handicap === '1';
    try {
      await apiJson(`/api/admin/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isHandicap: !currentlyHandicap })
      });
      showAlert(
        !currentlyHandicap
          ? 'Handicap status YES set hua. Exam time automatically 10 Minutes ho gaya.'
          : 'Handicap status NO set hua. Exam time automatically 7 Minutes ho gaya.'
      );
      await Promise.all([loadStudents(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const toggleBkspBtn = e.target.closest('.toggle-bksp-btn');
  if (toggleBkspBtn) {
    const id = Number(toggleBkspBtn.dataset.id);
    const currentlyAllowed = toggleBkspBtn.dataset.bksp === '1';
    try {
      await apiJson(`/api/admin/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ backspaceAllowed: !currentlyAllowed })
      });
      showAlert(currentlyAllowed ? 'Student ke liye Backspace OFF kar diya gaya hai.' : 'Student ke liye Backspace ON kar diya gaya hai.');
      await Promise.all([loadStudents(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const toggleBtn = e.target.closest('.toggle-stu-btn');
  if (toggleBtn) {
    const id = Number(toggleBtn.dataset.id);
    const currentlyActive = toggleBtn.dataset.active === '1';
    try {
      await apiJson(`/api/admin/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !currentlyActive })
      });
      showAlert(currentlyActive ? 'Student ko BLOCK kar diya gaya hai.' : 'Student ko UNBLOCK kar diya gaya hai.');
      await Promise.all([loadStudents(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const resetBtn = e.target.closest('.reset-time-btn');
  if (resetBtn) {
    const id = Number(resetBtn.dataset.id);
    try {
      await apiJson(`/api/admin/students/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ resetDailyUsage: true })
      });
      showAlert('Student ka aaj ka online practice time reset kar diya gaya hai.');
      await Promise.all([loadStudents(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const editBtn = e.target.closest('.edit-stu-btn');
  if (editBtn) {
    const s = cachedStudents.find((item) => item.id === Number(editBtn.dataset.id));
    if (!s) return;
    document.getElementById('editStudentDbId').value = String(s.id);
    document.getElementById('stuInstitute').value = s.instituteId;
    document.getElementById('stuId').value = s.studentId;
    document.getElementById('stuId').disabled = true;
    document.getElementById('stuName').value = s.fullName;
    document.getElementById('stuPwd').value = '';
    document.getElementById('stuPwdHint').textContent = '(leave blank to keep old password)';
    const dMin = String(Number(s.dailyAccessMinutes) || 0);
    const sel = document.getElementById('stuDailyMinutes');
    sel.value = Array.from(sel.options).some((o) => o.value === dMin) ? dMin : '0';
    document.getElementById('stuActive').checked = Boolean(s.isActive);
    document.getElementById('stuBackspaceAllowed').value = s.backspaceAllowed === false ? '0' : '1';
    document.getElementById('stuHandicap').value = s.isHandicap ? '1' : '0';
    document.getElementById('stuTotalFees').value = String(Number(s.fees?.totalFees) || 0);
    document.getElementById('stuInitialPaidGroup').style.display = 'none';
    document.getElementById('stuInitialModeGroup').style.display = 'none';
    setStudentPhotoPreview(s.photoData || '');
    renderSubjectCheckboxes(s.subjects || []);
    document.getElementById('studentFormHeading').textContent = `Edit Student: ${s.studentId}`;
    document.getElementById('saveStudentBtn').textContent = 'Update Student';
    document.getElementById('cancelStudentEditBtn').style.display = 'inline-flex';
    return;
  }

  const delBtn = e.target.closest('.del-stu-btn');
  if (delBtn) {
    const id = Number(delBtn.dataset.id);
    if (delBtn.dataset.confirm !== '1') {
      delBtn.dataset.confirm = '1';
      delBtn.textContent = 'Confirm?';
      setTimeout(() => {
        if (delBtn.isConnected) {
          delBtn.dataset.confirm = '';
          delBtn.textContent = 'Delete';
        }
      }, 3000);
      return;
    }
    try {
      await apiJson(`/api/admin/students/${id}`, { method: 'DELETE' });
      showAlert('Student deleted.');
      await Promise.all([loadStudents(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
  }
});

// --- Bulk Student Creation via Excel (.xlsx / .csv) ---
let parsedExcelRawRows = null;
let parsedExcelStudents = [];

document.getElementById('downloadStuSampleXlsxBtn').addEventListener('click', () => {
  const bytes = buildSampleXlsxUint8Array();
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'gcctbc-students-template.xlsx';
  a.click();
});

document.getElementById('downloadStuSampleCsvBtn').addEventListener('click', () => {
  const csv = buildSampleCsvText();
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'gcctbc-students-template.csv';
  a.click();
});

function refreshExcelPreview() {
  const wrap = document.getElementById('excelPreviewWrap');
  if (!parsedExcelRawRows) {
    wrap.style.display = 'none';
    return;
  }
  try {
    const items = mapExcelRowsToStudents(parsedExcelRawRows, {
      instituteId: document.getElementById('excelDefaultInst').value,
      password: document.getElementById('excelDefaultPwd').value,
      dailyAccessMinutes: Number(document.getElementById('excelDefaultDaily').value || 0),
      backspaceAllowed: document.getElementById('excelDefaultBackspace').value !== '0',
      isHandicap: document.getElementById('excelDefaultHandicap').value === '1',
      subjects: getCheckedSubjects()
    });
    parsedExcelStudents = items;
    const validCount = items.filter((i) => !i.error).length;
    const errorCount = items.length - validCount;
    const existingIds = new Set(cachedStudents.map((s) => String(s.studentId).toUpperCase()));
    const dupMode = document.getElementById('excelDuplicateMode').value;

    document.getElementById('excelPreviewStats').innerHTML =
      `Total Rows: <strong>${items.length}</strong> &nbsp;|&nbsp; Ready: <span class="badge badge-pass">${validCount}</span>` +
      (errorCount > 0 ? ` &nbsp;|&nbsp; Errors: <span class="badge badge-fail">${errorCount}</span>` : '');

    document.getElementById('confirmExcelImportBtn').disabled = validCount === 0;
    document.getElementById('excelPreviewTableBody').innerHTML = items
      .map((item) => {
        const exists = existingIds.has(item.studentId);
        let statusHtml = '<span class="badge badge-pass">New Ready</span>';
        if (item.error) {
          statusHtml = `<span class="badge badge-fail">${escapeHtml(item.error)}</span>`;
        } else if (exists) {
          statusHtml =
            dupMode === 'update'
              ? '<span class="badge badge-info">Will Update</span>'
              : '<span class="badge badge-fail">Exists (Skip)</span>';
        }
        const timeLabel = item.dailyAccessMinutes <= 0 ? 'Full Day' : `${item.dailyAccessMinutes / 60} Hr`;
        const feeLabel = item.totalFees > 0 ? `₹${item.initialPaidAmount} / ₹${item.totalFees}` : '-';
        return `
          <tr>
            <td>${item.rowNumber}</td>
            <td><strong>${escapeHtml(item.studentId || '-')}</strong></td>
            <td>${escapeHtml(item.fullName || '-')}</td>
            <td>${escapeHtml(item.instituteId)}</td>
            <td><code>${escapeHtml(item.password ? '••••' : 'Missing')}</code></td>
            <td>${escapeHtml(item.subjects.join(', '))}</td>
            <td>${escapeHtml(timeLabel)}</td>
            <td>${item.backspaceAllowed ? 'ON' : 'OFF'}</td>
            <td>${item.isHandicap ? '10 Min' : '7 Min'}</td>
            <td>${escapeHtml(feeLabel)}</td>
            <td>${statusHtml}</td>
          </tr>
        `;
      })
      .join('');
    wrap.style.display = 'block';
  } catch (err) {
    parsedExcelRawRows = null;
    parsedExcelStudents = [];
    wrap.style.display = 'none';
    showAlert(err.message, 'error');
  }
}

document.getElementById('stuExcelFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    parsedExcelRawRows = await parseExcelBufferToRows(buf, file.name);
    refreshExcelPreview();
  } catch (err) {
    parsedExcelRawRows = null;
    parsedExcelStudents = [];
    document.getElementById('excelPreviewWrap').style.display = 'none';
    showAlert(err.message, 'error');
  }
});

['excelDefaultInst', 'excelDefaultPwd', 'excelDefaultDaily', 'excelDefaultBackspace', 'excelDefaultHandicap', 'excelDuplicateMode'].forEach((id) => {
  document.getElementById(id).addEventListener('change', refreshExcelPreview);
  if (id === 'excelDefaultPwd') document.getElementById(id).addEventListener('input', refreshExcelPreview);
});

document.getElementById('clearExcelImportBtn').addEventListener('click', () => {
  document.getElementById('stuExcelFile').value = '';
  parsedExcelRawRows = null;
  parsedExcelStudents = [];
  document.getElementById('excelPreviewWrap').style.display = 'none';
});

document.getElementById('confirmExcelImportBtn').addEventListener('click', async () => {
  const validRows = parsedExcelStudents.filter((r) => !r.error);
  if (validRows.length === 0) {
    showAlert('No valid rows found in Excel file.', 'error');
    return;
  }
  const btn = document.getElementById('confirmExcelImportBtn');
  const mode = document.getElementById('excelDuplicateMode').value;
  btn.disabled = true;
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalSkipped = 0;
  const allErrors = [];
  const BATCH_SIZE = 25;

  try {
    for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
      const chunk = validRows.slice(i, i + BATCH_SIZE);
      btn.textContent = `Importing ${Math.min(i + chunk.length, validRows.length)} / ${validRows.length}...`;
      const res = await apiJson('/api/admin/students/bulk', {
        method: 'POST',
        body: JSON.stringify({ students: chunk, mode })
      });
      totalInserted += res.inserted || 0;
      totalUpdated += res.updated || 0;
      totalSkipped += res.skipped || 0;
      if (Array.isArray(res.errors)) allErrors.push(...res.errors);
    }

    document.getElementById('stuExcelFile').value = '';
    parsedExcelRawRows = null;
    parsedExcelStudents = [];
    document.getElementById('excelPreviewWrap').style.display = 'none';
    await Promise.all([loadStudents(), loadCloudStatus()]);
    showAlert(
      `Excel Import Complete! Created: ${totalInserted}, Updated: ${totalUpdated}, Skipped: ${totalSkipped}` +
        (allErrors.length ? ` (${allErrors.length} errors)` : ''),
      allErrors.length > 0 && totalInserted === 0 && totalUpdated === 0 ? 'error' : 'success'
    );
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 Create Valid Students';
  }
});

// --- Institutes & Photo Upload (Add, Modify, Delete + Sync all Dropdowns) ---
let newInstitutePhotoData = '';

function syncAllInstituteDropdowns() {
  const fillSelect = (id, { includeAll = false, allLabel = 'All Institutes', allValue = '' } = {}) => {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = el.value;
    const opts = [];
    if (includeAll) {
      opts.push(`<option value="${escapeHtml(allValue)}">${escapeHtml(allLabel)}</option>`);
    }
    for (const inst of cachedInstitutes) {
      const label =
        id === 'stuInstitute' || id === 'excelDefaultInst'
          ? `${inst.name} (${inst.address})`
          : inst.name;
      opts.push(`<option value="${escapeHtml(inst.id)}">${escapeHtml(label)}</option>`);
    }
    el.innerHTML = opts.join('');
    if (prev && Array.from(el.options).some((o) => o.value === prev)) {
      el.value = prev;
    }
  };

  fillSelect('stuInstitute');
  fillSelect('excelDefaultInst');
  fillSelect('filterStuInst', { includeAll: true, allLabel: 'All Institutes', allValue: '' });
  fillSelect('filterFeeInst', { includeAll: true, allLabel: 'All Institutes', allValue: '' });
  fillSelect('filterAttInst', { includeAll: true, allLabel: 'All Institutes', allValue: '' });
  fillSelect('ltInstFilter', { includeAll: true, allLabel: 'All Institutes', allValue: '' });
  fillSelect('filterResultsInst', { includeAll: true, allLabel: 'All Institutes', allValue: '' });
  fillSelect('noticeInstitute', { includeAll: true, allLabel: 'All Institutes', allValue: 'ALL' });
}

document.getElementById('newInstPhotoFile')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    newInstitutePhotoData = await compressImageToDataUrl(file);
    const prev = document.getElementById('newInstPhotoPreview');
    if (prev) {
      prev.src = newInstitutePhotoData;
      prev.style.display = 'inline-block';
    }
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('addInstituteForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('addInstSubmitBtn');
  if (btn) btn.disabled = true;
  try {
    const payload = {
      id: document.getElementById('newInstId').value.trim().toUpperCase(),
      name: document.getElementById('newInstName').value.trim(),
      address: document.getElementById('newInstAddress').value.trim(),
      photoData: newInstitutePhotoData
    };
    const res = await apiJson('/api/admin/institutes', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    document.getElementById('addInstituteForm').reset();
    newInstitutePhotoData = '';
    const prev = document.getElementById('newInstPhotoPreview');
    if (prev) {
      prev.style.display = 'none';
      prev.removeAttribute('src');
    }
    await Promise.all([loadInstitutes(), loadCloudStatus()]);
    showAlert(`New institute "${res.institute.name} (${res.institute.id})" added successfully!`);
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
});

async function loadInstitutes() {
  const data = await apiJson('/api/admin/institutes');
  cachedInstitutes = data.institutes || [];
  syncAllInstituteDropdowns();
  renderNoticeHubUi();
  const grid = document.getElementById('institutesEditorGrid');
  grid.innerHTML = cachedInstitutes
    .map((inst) => {
      const stuCount = Number(inst.studentCount || 0);
      return `
      <div class="portlet" style="padding:16px;" data-inst-card="${escapeHtml(inst.id)}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:12px;">
            <img id="preview-${escapeHtml(inst.id)}" class="institute-avatar" src="${escapeHtml(inst.photoData)}" alt="${escapeHtml(inst.name)}" />
            <div>
              <strong>${escapeHtml(inst.id)}</strong>
              <div style="font-size:12px;color:var(--muted);">Upload custom Photo / Logo</div>
            </div>
          </div>
          <span class="badge ${stuCount > 0 ? 'badge-info' : 'badge-pass'}">${stuCount} ${stuCount === 1 ? 'Student' : 'Students'}</span>
        </div>
        <div class="form-group">
          <label>Institute Name</label>
          <input id="instName-${escapeHtml(inst.id)}" class="form-control" type="text" value="${escapeHtml(inst.name)}" />
        </div>
        <div class="form-group">
          <label>Institute Address</label>
          <input id="instAddr-${escapeHtml(inst.id)}" class="form-control" type="text" value="${escapeHtml(inst.address)}" />
        </div>
        <div class="form-group">
          <label>Upload New Photo / Logo</label>
          <input type="file" accept="image/*" class="form-control inst-photo-file" data-inst="${escapeHtml(inst.id)}" />
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary save-inst-btn" data-inst="${escapeHtml(inst.id)}">Save ${escapeHtml(inst.id)} Details</button>
          <button type="button" class="btn btn-sm btn-danger ask-del-inst-btn" data-inst="${escapeHtml(inst.id)}" data-count="${stuCount}">🗑 Delete</button>
        </div>
        <div class="del-inst-confirm" id="delInstConfirm-${escapeHtml(inst.id)}" style="display:none;margin-top:10px;padding:10px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;">
          <div style="font-size:12.5px;font-weight:700;color:#991b1b;margin-bottom:6px;">"${escapeHtml(inst.name)}" (${escapeHtml(inst.id)}) delete karna hai?</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-sm btn-danger confirm-del-inst-btn" data-inst="${escapeHtml(inst.id)}">Yes, Delete</button>
            <button type="button" class="btn btn-sm btn-ghost cancel-del-inst-btn" data-inst="${escapeHtml(inst.id)}">Cancel</button>
          </div>
        </div>
      </div>
    `;
    })
    .join('');
}

const pendingInstitutePhotos = {};

document.getElementById('institutesEditorGrid').addEventListener('change', async (e) => {
  const fileInput = e.target.closest('.inst-photo-file');
  if (!fileInput || !fileInput.files?.[0]) return;
  const instId = fileInput.dataset.inst;
  try {
    const dataUrl = await compressImageToDataUrl(fileInput.files[0]);
    pendingInstitutePhotos[instId] = dataUrl;
    document.getElementById(`preview-${instId}`).src = dataUrl;
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('institutesEditorGrid').addEventListener('click', async (e) => {
  const askDelBtn = e.target.closest('.ask-del-inst-btn');
  if (askDelBtn) {
    const instId = askDelBtn.dataset.inst;
    const cnt = Number(askDelBtn.dataset.count || 0);
    if (cnt > 0) {
      showAlert(`Cannot delete "${instId}" because ${cnt} student(s) are assigned to it. Pehle un students ka institute change ya delete karein.`, 'error');
      return;
    }
    const bar = document.getElementById(`delInstConfirm-${instId}`);
    if (bar) bar.style.display = 'block';
    return;
  }

  const cancelDelBtn = e.target.closest('.cancel-del-inst-btn');
  if (cancelDelBtn) {
    const bar = document.getElementById(`delInstConfirm-${cancelDelBtn.dataset.inst}`);
    if (bar) bar.style.display = 'none';
    return;
  }

  const confirmDelBtn = e.target.closest('.confirm-del-inst-btn');
  if (confirmDelBtn) {
    const instId = confirmDelBtn.dataset.inst;
    confirmDelBtn.disabled = true;
    try {
      await apiJson(`/api/admin/institutes/${encodeURIComponent(instId)}`, { method: 'DELETE' });
      delete pendingInstitutePhotos[instId];
      await Promise.all([loadInstitutes(), loadNotifications(), loadCloudStatus()]);
      showAlert(`Institute "${instId}" deleted successfully!`);
    } catch (err) {
      showAlert(err.message, 'error');
      confirmDelBtn.disabled = false;
    }
    return;
  }

  const btn = e.target.closest('.save-inst-btn');
  if (!btn) return;
  const instId = btn.dataset.inst;
  try {
    const payload = {
      name: document.getElementById(`instName-${instId}`).value.trim(),
      address: document.getElementById(`instAddr-${instId}`).value.trim()
    };
    if (pendingInstitutePhotos[instId]) {
      payload.photoData = pendingInstitutePhotos[instId];
    }
    await apiJson(`/api/admin/institutes/${instId}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    delete pendingInstitutePhotos[instId];
    await Promise.all([loadInstitutes(), loadCloudStatus()]);
    showAlert(`${instId} Institute details & photo updated!`);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// --- Passages CRUD, Group Wise Counts & Structured Filter ---
const PASSAGE_GROUPS = [
  { key: 'eng-30', label: 'English 30 WPM', language: 'eng', speed: 30 },
  { key: 'eng-40', label: 'English 40 WPM', language: 'eng', speed: 40 },
  { key: 'eng-50', label: 'English 50 WPM', language: 'eng', speed: 50 },
  { key: 'eng-60', label: 'English 60 WPM', language: 'eng', speed: 60 },
  { key: 'mar-30', label: 'Marathi 30 WPM', language: 'mar', speed: 30 },
  { key: 'mar-40', label: 'Marathi 40 WPM', language: 'mar', speed: 40 },
  { key: 'hin-30', label: 'Hindi 30 WPM', language: 'hin', speed: 30 },
  { key: 'hin-40', label: 'Hindi 40 WPM', language: 'hin', speed: 40 }
];
const PASSAGE_GROUP_MAP = new Map(PASSAGE_GROUPS.map((g) => [g.key, g]));
let cachedGroupCounts = PASSAGE_GROUPS.map((g) => ({ ...g, count: 0 }));
let cachedTotalPassagesCount = 0;
const selectedPassageIds = new Set();
let pendingDeletePassageIds = [];

// --- Tested-Today Passage Highlight (auto-resets every new IST day) ---
const TESTED_KEY_PREFIX = 'gcctbc_tested_passages_';

function getTodayIstKey() {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return `${TESTED_KEY_PREFIX}${ymd}`;
}

function getTestedTodaySet() {
  const todayKey = getTodayIstKey();
  // Automatically clear older day keys so highlights always reset next day
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(TESTED_KEY_PREFIX) && k !== todayKey) {
        localStorage.removeItem(k);
      }
    }
    const raw = JSON.parse(localStorage.getItem(todayKey) || '[]');
    return new Set(Array.isArray(raw) ? raw.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);
  } catch {
    return new Set();
  }
}

function markPassageTestedToday(passageId) {
  const id = Number(passageId);
  if (!Number.isInteger(id) || id <= 0) return;
  const set = getTestedTodaySet();
  set.add(id);
  try {
    localStorage.setItem(getTodayIstKey(), JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage quota errors
  }
  applyTestedTodayHighlightUi();
}

function applyTestedTodayHighlightUi() {
  const tested = getTestedTodaySet();
  const badge = document.getElementById('testedTodayCountBadge');
  const clearBtn = document.getElementById('clearTestedTodayBtn');
  if (badge) badge.textContent = `Tested Today: ${tested.size}`;
  if (clearBtn) clearBtn.style.display = tested.size > 0 ? 'inline-flex' : 'none';
  document.querySelectorAll('#passagesTableBody tr[data-pid]').forEach((tr) => {
    const pid = Number(tr.dataset.pid);
    const isTested = tested.has(pid);
    tr.classList.toggle('passage-row-tested-today', isTested);
    const tag = tr.querySelector('.tested-today-badge');
    if (tag) tag.style.display = isTested ? 'inline-block' : 'none';
  });
}

function updatePassageSelectionUi() {
  const validIds = new Set(cachedPassages.map((p) => p.id));
  for (const id of Array.from(selectedPassageIds)) {
    if (!validIds.has(id)) selectedPassageIds.delete(id);
  }
  const count = selectedPassageIds.size;
  const badge = document.getElementById('selectedPassagesBadge');
  const bulkBtn = document.getElementById('bulkDeletePassagesBtn');
  const selAllCb = document.getElementById('selectAllPassagesCb');
  if (badge) badge.textContent = `Selected: ${count}`;
  if (bulkBtn) {
    bulkBtn.disabled = count === 0;
    bulkBtn.textContent = `🗑 Bulk Delete Passages (${count})`;
  }
  if (selAllCb) {
    selAllCb.disabled = cachedPassages.length === 0;
    selAllCb.checked = cachedPassages.length > 0 && count === cachedPassages.length;
    selAllCb.indeterminate = count > 0 && count < cachedPassages.length;
  }
}

function openDeletePassagesConfirm(ids) {
  const cleanIds = Array.from(new Set(ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)));
  if (cleanIds.length === 0) return;
  pendingDeletePassageIds = cleanIds;
  const idSet = new Set(cleanIds);
  const chosen = cachedPassages.filter((p) => idSet.has(p.id));
  document.getElementById('delPassagesModalTitle').textContent = `Confirm Bulk Delete (${cleanIds.length} Passages)`;
  const preview = chosen
    .slice(0, 6)
    .map((p) => `<li><strong>#${p.id} ${escapeHtml(p.title)}</strong> — ${escapeHtml(formatPassageGroupName(p.language, p.speed))} (${p.wordCount}w)</li>`)
    .join('');
  const more = chosen.length > 6 ? `<div style="font-size:12px;color:var(--muted);margin-top:4px;">...aur ${chosen.length - 6} aur passages.</div>` : '';
  document.getElementById('delPassagesModalBody').innerHTML =
    `<p style="margin-top:0;"><strong>${cleanIds.length} speed passage(s)</strong> permanently delete hone wale hain. Kya aap confirm karte hain?</p>` +
    `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:10px 12px;font-size:12px;">` +
    `<ul style="margin:0;padding-left:18px;">${preview}</ul>${more}` +
    `</div>` +
    `<p style="margin-bottom:0;font-size:12px;color:#b42318;">Dhyan dein: Sirf chune hue passages hi delete honge. Delete hone ke baad group count apne aap update ho jayega.</p>`;
  document.getElementById('confirmDeletePassagesBtn').textContent = `Confirm Delete (${cleanIds.length})`;
  document.getElementById('deletePassagesConfirmModal').classList.remove('hidden');
}

function closeDeletePassagesConfirm() {
  pendingDeletePassageIds = [];
  document.getElementById('deletePassagesConfirmModal')?.classList.add('hidden');
}

function formatPassageGroupName(language, speed) {
  const found = PASSAGE_GROUP_MAP.get(`${language}-${speed}`);
  if (found) return found.label;
  return `${LANGUAGE_LABELS[language] || language} ${speed} WPM`;
}

function formatPassageAddedDate(isoStr) {
  if (!isoStr) return '—';
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getSelectedGroupKey() {
  const gVal = document.getElementById('filterGroup')?.value || '';
  if (gVal) return gVal;
  const lang = document.getElementById('filterLang')?.value || '';
  const speed = document.getElementById('filterSpeed')?.value || '';
  if (lang && speed) {
    const k = `${lang}-${speed}`;
    if (PASSAGE_GROUP_MAP.has(k)) return k;
  }
  return '';
}

function renderPassageGroupStats(groupCounts, totalCount) {
  cachedGroupCounts = Array.isArray(groupCounts) && groupCounts.length > 0
    ? groupCounts
    : PASSAGE_GROUPS.map((g) => ({ ...g, count: 0 }));
  cachedTotalPassagesCount = Number.isFinite(Number(totalCount)) ? Number(totalCount) : 0;

  const activeKey = getSelectedGroupKey();
  const langOnly = !activeKey ? (document.getElementById('filterLang')?.value || '') : '';
  const speedOnly = !activeKey ? (document.getElementById('filterSpeed')?.value || '') : '';
  const isAllActive = !activeKey && !langOnly && !speedOnly;

  const cardsEl = document.getElementById('passageGroupCards');
  if (cardsEl) {
    const allCard = `
      <button type="button" class="passage-group-card ${isAllActive ? 'active' : ''}" data-group="">
        <span class="passage-group-name">All Groups</span>
        <span class="passage-group-count">${cachedTotalPassagesCount}</span>
        <span class="passage-group-sub">Total Passages</span>
      </button>
    `;
    const groupCardsHtml = cachedGroupCounts
      .map(
        (g) => `
        <button type="button" class="passage-group-card ${activeKey === g.key ? 'active' : ''}" data-group="${escapeHtml(g.key)}">
          <span class="passage-group-name">${escapeHtml(g.label)}</span>
          <span class="passage-group-count">${g.count}</span>
          <span class="passage-group-sub">Passages Available</span>
        </button>
      `
      )
      .join('');
    cardsEl.innerHTML = allCard + groupCardsHtml;
  }

  const pillsEl = document.getElementById('passageGroupPills');
  if (pillsEl) {
    const allPill = `
      <button type="button" class="passage-pill ${isAllActive ? 'active' : ''}" data-group="">
        <span>All Groups</span>
        <span class="pill-count">${cachedTotalPassagesCount}</span>
      </button>
    `;
    const groupPillsHtml = cachedGroupCounts
      .map(
        (g) => `
        <button type="button" class="passage-pill ${activeKey === g.key ? 'active' : ''}" data-group="${escapeHtml(g.key)}">
          <span>${escapeHtml(g.label)}</span>
          <span class="pill-count">${g.count}</span>
        </button>
      `
      )
      .join('');
    pillsEl.innerHTML = allPill + groupPillsHtml;
  }

  const summaryBody = document.getElementById('passageGroupSummaryBody');
  if (summaryBody) {
    summaryBody.innerHTML =
      cachedGroupCounts
        .map(
          (g) => `
          <tr style="${activeKey === g.key ? 'background:#eff6ff;' : ''}">
            <td><strong>${escapeHtml(g.label)}</strong></td>
            <td>${escapeHtml(LANGUAGE_LABELS[g.language] || g.language)}</td>
            <td>${g.speed} WPM</td>
            <td style="text-align:right;font-weight:800;color:#1d4ed8;">${g.count}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-sm btn-ghost group-view-btn" data-group="${escapeHtml(g.key)}">View</button>
              <button type="button" class="btn btn-sm btn-primary group-add-btn" data-group="${escapeHtml(g.key)}">+ Add</button>
            </td>
          </tr>
        `
        )
        .join('') +
      `<tr style="background:#f1f5f9;font-weight:700;">
         <td colspan="3">Total (All 8 Groups)</td>
         <td style="text-align:right;color:#0f172a;">${cachedTotalPassagesCount}</td>
         <td><button type="button" class="btn btn-sm btn-ghost group-view-btn" data-group="">Show All</button></td>
       </tr>`;
  }
}

function renderPassageFilterSummary(totalCount, filteredCount) {
  const totalBadge = document.getElementById('totalPassagesSummaryBadge');
  const filtBadge = document.getElementById('filteredPassagesSummaryBadge');
  const chipsEl = document.getElementById('passageActiveChips');
  if (totalBadge) totalBadge.textContent = `Total Passages: ${totalCount}`;
  if (filtBadge) filtBadge.textContent = `Filtered Results: ${filteredCount}`;

  if (!chipsEl) return;
  const chips = [];
  const grp = document.getElementById('filterGroup')?.value || '';
  const lang = document.getElementById('filterLang')?.value || '';
  const speed = document.getElementById('filterSpeed')?.value || '';
  const q = (document.getElementById('filterQuery')?.value || '').trim();
  const fromDate = document.getElementById('filterPassageFromDate')?.value || '';
  const toDate = document.getElementById('filterPassageToDate')?.value || '';

  if (grp) chips.push(`Group: ${PASSAGE_GROUP_MAP.get(grp)?.label || grp}`);
  if (lang) chips.push(`Language: ${LANGUAGE_LABELS[lang] || lang}`);
  if (speed) chips.push(`Speed: ${speed} WPM`);
  if (q) chips.push(`Search: "${q}"`);
  if (fromDate) chips.push(`From: ${fromDate}`);
  if (toDate) chips.push(`To: ${toDate}`);

  chipsEl.innerHTML =
    chips.length > 0
      ? chips.map((c) => `<span class="badge badge-info">${escapeHtml(c)}</span>`).join('')
      : '<span style="font-size:12px;color:var(--muted);">Showing all groups (No filter active)</span>';
}

function selectPassageGroup(groupKey) {
  const gEl = document.getElementById('filterGroup');
  const lEl = document.getElementById('filterLang');
  const sEl = document.getElementById('filterSpeed');
  if (gEl) gEl.value = groupKey || '';
  if (groupKey && PASSAGE_GROUP_MAP.has(groupKey)) {
    const g = PASSAGE_GROUP_MAP.get(groupKey);
    if (lEl) lEl.value = g.language;
    if (sEl) sEl.value = String(g.speed);
  } else {
    if (lEl) lEl.value = '';
    if (sEl) sEl.value = '';
  }
  loadPassages();
}

function openAddPassageForGroup(groupKey) {
  resetPassageForm();
  // Only override saved Language/Speed when Admin explicitly clicks "+ Add" for a specific group
  if (groupKey && PASSAGE_GROUP_MAP.has(groupKey)) {
    const g = PASSAGE_GROUP_MAP.get(groupKey);
    document.getElementById('pLang').value = g.language;
    document.getElementById('pSpeed').value = String(g.speed);
    savePassageSelectionPrefs(g.language, g.speed);
  }
  switchTab('addTab');
  document.getElementById('pTitle')?.focus();
}

async function loadPassages() {
  try {
    const group = document.getElementById('filterGroup')?.value || '';
    const language = document.getElementById('filterLang')?.value || '';
    const speed = document.getElementById('filterSpeed')?.value || '';
    const q = (document.getElementById('filterQuery')?.value || '').trim();
    const fromDate = document.getElementById('filterPassageFromDate')?.value || '';
    const toDate = document.getElementById('filterPassageToDate')?.value || '';
    const params = new URLSearchParams();
    if (group) params.set('group', group);
    if (language) params.set('language', language);
    if (speed) params.set('speed', speed);
    if (q) params.set('q', q);
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);

    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiJson(`/api/admin/passages${qs}`);
    cachedPassages = data.passages || [];

    const fallbackCounts = PASSAGE_GROUPS.map((g) => ({
      ...g,
      count: cachedPassages.filter((p) => p.language === g.language && Number(p.speed) === g.speed).length
    }));
    const groupCounts = Array.isArray(data.groupCounts) ? data.groupCounts : fallbackCounts;
    const totalCount = Number.isFinite(Number(data.totalCount)) ? Number(data.totalCount) : cachedPassages.length;
    const filteredCount = Number.isFinite(Number(data.filteredCount)) ? Number(data.filteredCount) : cachedPassages.length;

    document.getElementById('passageCountBadge').textContent = String(totalCount);
    const dash = data.dashboardStats || {
      totalLanguages: 3,
      totalGroups: groupCounts.length,
      totalPassages: totalCount,
      englishCount: groupCounts.filter((g) => g.language === 'eng').reduce((a, b) => a + b.count, 0),
      marathiCount: groupCounts.filter((g) => g.language === 'mar').reduce((a, b) => a + b.count, 0),
      hindiCount: groupCounts.filter((g) => g.language === 'hin').reduce((a, b) => a + b.count, 0)
    };
    const setEl = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val ?? 0);
    };
    setEl('pmDashLanguages', dash.totalLanguages);
    setEl('pmDashGroups', dash.totalGroups);
    setEl('pmDashTotal', dash.totalPassages);
    setEl('pmDashEng', dash.englishCount);
    setEl('pmDashMar', dash.marathiCount);
    setEl('pmDashHin', dash.hindiCount);
    renderPassageGroupStats(groupCounts, totalCount);
    renderGroupManagerTable(groupCounts);
    syncFilterAndImportGroupSelects(groupCounts);
    renderPassageFilterSummary(totalCount, filteredCount);

    const tbody = document.getElementById('passagesTableBody');
    selectedPassageIds.clear();
    updatePassageSelectionUi();
    if (cachedPassages.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;color:var(--muted);">No passages match the selected filter.</td></tr>';
      return;
    }

    const testedSet = getTestedTodaySet();
    tbody.innerHTML = cachedPassages
      .map((p) => {
        const isTested = testedSet.has(Number(p.id));
        return `
        <tr data-pid="${p.id}" class="${isTested ? 'passage-row-tested-today' : ''}">
          <td><input type="checkbox" class="passage-row-cb" data-id="${p.id}" aria-label="Select passage ${p.id}" /></td>
          <td>#${p.id}</td>
          <td>
            <strong>${escapeHtml(p.title)}</strong>
            <span class="tested-today-badge" style="display:${isTested ? 'inline-block' : 'none'};">✓ Tested Today</span>
          </td>
          <td><span class="badge badge-info">${escapeHtml(formatPassageGroupName(p.language, p.speed))}</span></td>
          <td>${escapeHtml(LANGUAGE_LABELS[p.language] || p.language)}</td>
          <td>${p.speed} WPM</td>
          <td>${p.wordCount}</td>
          <td style="font-size:12px;white-space:nowrap;">${escapeHtml(formatPassageAddedDate(p.createdAt))}</td>
          <td>
            <span class="badge ${p.isActive ? 'badge-pass' : 'badge-fail'}">
              ${p.isActive ? 'Active' : 'Hidden'}
            </span>
          </td>
          <td style="white-space:nowrap;">
            <a class="btn btn-sm btn-ghost test-passage-link" data-id="${p.id}" href="practice.html?language=${encodeURIComponent(p.language)}&amp;timed=yes&amp;speed=${p.speed}&amp;passageId=${p.id}" target="_blank" rel="noopener">Test</a>
            <button type="button" class="btn btn-sm ${p.isActive ? 'btn-ghost' : 'btn-success'} toggle-passage-active-btn" data-id="${p.id}" data-active="${p.isActive ? '1' : '0'}">${p.isActive ? 'Disable' : 'Enable'}</button>
            <a class="btn btn-sm btn-primary edit-btn" data-id="${p.id}" href="admin.html?editPassageId=${p.id}" target="_blank" rel="noopener">Edit</a>
            <button type="button" class="btn btn-sm btn-danger delete-btn" data-id="${p.id}">Delete</button>
          </td>
        </tr>
      `;
      })
      .join('');
    applyTestedTodayHighlightUi();
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.getElementById('filterGroup')?.addEventListener('change', (e) => {
  selectPassageGroup(e.target.value);
});
document.getElementById('filterLang')?.addEventListener('change', () => {
  const gEl = document.getElementById('filterGroup');
  const lang = document.getElementById('filterLang').value;
  const speed = document.getElementById('filterSpeed').value;
  if (gEl) gEl.value = lang && speed && PASSAGE_GROUP_MAP.has(`${lang}-${speed}`) ? `${lang}-${speed}` : '';
  loadPassages();
});
document.getElementById('filterSpeed')?.addEventListener('change', () => {
  const gEl = document.getElementById('filterGroup');
  const lang = document.getElementById('filterLang').value;
  const speed = document.getElementById('filterSpeed').value;
  if (gEl) gEl.value = lang && speed && PASSAGE_GROUP_MAP.has(`${lang}-${speed}`) ? `${lang}-${speed}` : '';
  loadPassages();
});
document.getElementById('filterQuery')?.addEventListener('input', loadPassages);
document.getElementById('filterQuery')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    loadPassages();
  }
});
document.getElementById('filterPassageFromDate')?.addEventListener('change', loadPassages);
document.getElementById('filterPassageToDate')?.addEventListener('change', loadPassages);
document.getElementById('applyPassageFilterBtn')?.addEventListener('click', loadPassages);
document.getElementById('searchPassageBtn')?.addEventListener('click', loadPassages);
document.getElementById('resetPassageFilterBtn')?.addEventListener('click', () => {
  if (document.getElementById('filterGroup')) document.getElementById('filterGroup').value = '';
  document.getElementById('filterLang').value = '';
  document.getElementById('filterSpeed').value = '';
  document.getElementById('filterQuery').value = '';
  if (document.getElementById('filterPassageFromDate')) document.getElementById('filterPassageFromDate').value = '';
  if (document.getElementById('filterPassageToDate')) document.getElementById('filterPassageToDate').value = '';
  loadPassages();
});

document.getElementById('passageGroupCards')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.passage-group-card');
  if (!btn) return;
  selectPassageGroup(btn.dataset.group || '');
});
document.getElementById('passageGroupPills')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.passage-pill');
  if (!btn) return;
  selectPassageGroup(btn.dataset.group || '');
});
document.getElementById('passageGroupSummaryBody')?.addEventListener('click', (e) => {
  const viewBtn = e.target.closest('.group-view-btn');
  if (viewBtn) {
    selectPassageGroup(viewBtn.dataset.group || '');
    return;
  }
  const addBtn = e.target.closest('.group-add-btn');
  if (addBtn) {
    openAddPassageForGroup(addBtn.dataset.group || '');
  }
});
document.getElementById('addPassageInGroupBtn')?.addEventListener('click', () => {
  openAddPassageForGroup('');
});
document.getElementById('openImportPassagesTabBtn')?.addEventListener('click', () => {
  switchTab('importPassagesTab');
});

// --- Dynamic WPM Groups Manager & Enable/Disable Passage ---
function syncFilterAndImportGroupSelects(groupCounts) {
  const filterGroupEl = document.getElementById('filterGroup');
  if (filterGroupEl) {
    const prev = filterGroupEl.value;
    filterGroupEl.innerHTML =
      '<option value="">All Groups</option>' +
      groupCounts.map((g) => `<option value="${escapeHtml(g.key)}">${escapeHtml(g.label)} (${g.count})</option>`).join('');
    filterGroupEl.value = groupCounts.some((g) => g.key === prev) ? prev : '';
  }
  syncImportGroupDropdown();
}

function syncImportGroupDropdown() {
  const lang = document.getElementById('importLangSelect')?.value || 'eng';
  const sel = document.getElementById('importGroupSelect');
  if (!sel) return;
  const matching = (cachedGroupCounts || []).filter((g) => g.language === lang);
  const fallback = [30, 40, 50, 60].map((sp) => ({
    key: `${lang}-${sp}`,
    label: `${LANGUAGE_LABELS[lang] || lang} ${sp} WPM`,
    language: lang,
    speed: sp
  }));
  const list = matching.length > 0 ? matching : fallback;
  const prev = sel.value;
  sel.innerHTML = list.map((g) => `<option value="${escapeHtml(g.key)}" data-speed="${g.speed}">${escapeHtml(g.label)}</option>`).join('');
  if (list.some((g) => g.key === prev)) sel.value = prev;
}

function renderGroupManagerTable(groupCounts) {
  const tbody = document.getElementById('groupManagerTableBody');
  if (!tbody) return;
  tbody.innerHTML = (groupCounts || [])
    .map(
      (g) => `
      <tr>
        <td><code>${escapeHtml(g.key)}</code></td>
        <td><input type="text" class="form-control grp-label-input" data-id="${g.id || ''}" value="${escapeHtml(g.label)}" style="padding:4px 8px;font-size:12px;" /></td>
        <td>${escapeHtml(LANGUAGE_LABELS[g.language] || g.language)}</td>
        <td>${g.speed} WPM</td>
        <td><strong>${g.count}</strong></td>
        <td style="white-space:nowrap;">
          ${g.id ? `<button type="button" class="btn btn-sm btn-primary grp-save-btn" data-id="${g.id}">Save</button>` : ''}
          ${g.id && g.count === 0 ? `<button type="button" class="btn btn-sm btn-danger grp-del-btn" data-id="${g.id}">Delete</button>` : ''}
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('createGroupForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiJson('/api/admin/groups', {
      method: 'POST',
      body: JSON.stringify({
        language: document.getElementById('newGroupLang').value,
        speed: Number(document.getElementById('newGroupSpeed').value),
        label: document.getElementById('newGroupLabel').value.trim()
      })
    });
    document.getElementById('newGroupLabel').value = '';
    showAlert('New WPM Group created!');
    await loadPassages();
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('groupManagerTableBody')?.addEventListener('click', async (e) => {
  const saveBtn = e.target.closest('.grp-save-btn');
  if (saveBtn) {
    const id = Number(saveBtn.dataset.id);
    const input = document.querySelector(`.grp-label-input[data-id="${id}"]`);
    try {
      await apiJson(`/api/admin/groups/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ label: input ? input.value.trim() : '' })
      });
      showAlert('Group updated.');
      await loadPassages();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }
  const delBtn = e.target.closest('.grp-del-btn');
  if (delBtn) {
    const id = Number(delBtn.dataset.id);
    try {
      await apiJson(`/api/admin/groups/${id}`, { method: 'DELETE' });
      showAlert('Empty group deleted.');
      await loadPassages();
    } catch (err) {
      showAlert(err.message, 'error');
    }
  }
});

// --- Word (.docx) & PDF (.pdf) Page-Wise Bulk Import ---
let importedPagesState = [];
let importedPdfDoc = null;
let existingPassageFingerprints = new Set();

function setImportProgress(visible, label = '', pct = 0) {
  const wrap = document.getElementById('importProgressWrap');
  const lbl = document.getElementById('importProgressLabel');
  const bar = document.getElementById('importProgressBar');
  if (!wrap) return;
  wrap.style.display = visible ? 'block' : 'none';
  if (lbl) lbl.textContent = label;
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
}

function showImportReport(html, type = 'success') {
  const box = document.getElementById('importReportBox');
  if (!box) return;
  box.className = `alert alert-${type}`;
  box.innerHTML = html;
  box.style.display = 'block';
}

function revalidateImportedPages() {
  const lang = document.getElementById('importLangSelect')?.value || 'eng';
  const seenInBatch = new Set();
  for (const item of importedPagesState) {
    const v = validateImportedPassage(item, {
      language: lang,
      existingFingerprints: existingPassageFingerprints,
      seenInBatch
    });
    item.status = v.status;
    item.wordCount = v.wordCount;
    item.avgWordLength = v.avgWordLength;
    item.minWordLength = v.minWordLength;
    item.maxWordLength = v.maxWordLength;
    item.warnings = v.warnings;
    item.errors = v.errors;
    if (typeof item.userToggled !== 'boolean' || !item.userToggled) {
      item.selected = v.selected;
    }
  }
}

function renderImportPreview() {
  const section = document.getElementById('importPreviewSection');
  const tbody = document.getElementById('importPreviewBody');
  const ocrBtn = document.getElementById('runOcrBtn');
  const clearBtn = document.getElementById('clearImportPreviewBtn');
  if (!section || !tbody) return;

  if (importedPagesState.length === 0) {
    section.style.display = 'none';
    if (ocrBtn) ocrBtn.style.display = 'none';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }

  section.style.display = 'block';
  if (clearBtn) clearBtn.style.display = 'inline-flex';
  const scannedCount = importedPagesState.filter((p) => p.status === 'SCANNED').length;
  if (ocrBtn) {
    ocrBtn.style.display = scannedCount > 0 && importedPdfDoc ? 'inline-flex' : 'none';
    ocrBtn.textContent = `🔍 Run OCR on Scanned Pages (${scannedCount})`;
  }

  const validSel = importedPagesState.filter((p) => p.selected).length;
  const dupCnt = importedPagesState.filter((p) => p.status === 'DUPLICATE').length;
  const emptyCnt = importedPagesState.filter((p) => p.status === 'EMPTY').length;
  const errCnt = importedPagesState.filter((p) => p.status === 'ERROR' || p.status === 'SCANNED').length;

  document.getElementById('impStatPages').textContent = `Pages: ${importedPagesState.length}`;
  document.getElementById('impStatValid').textContent = `Valid Selected: ${validSel}`;
  document.getElementById('impStatDup').textContent = `Duplicates: ${dupCnt}`;
  document.getElementById('impStatEmpty').textContent = `Empty: ${emptyCnt}`;
  document.getElementById('impStatErr').textContent = `Errors/Scanned: ${errCnt}`;

  const saveBtn = document.getElementById('saveImportedPassagesBtn');
  if (saveBtn) {
    saveBtn.disabled = validSel === 0;
    saveBtn.textContent = `💾 Confirm & Save Selected (${validSel})`;
  }

  tbody.innerHTML = importedPagesState
    .map((p, idx) => {
      let badgeCls = 'badge-pass';
      if (p.status === 'DUPLICATE' || p.status === 'EMPTY') badgeCls = 'badge-info';
      else if (p.status === 'ERROR' || p.status === 'SCANNED') badgeCls = 'badge-fail';
      const msgs = [...(p.errors || []), ...(p.warnings || [])]
        .map((m) => `<div style="font-size:11px;color:${p.errors?.length ? '#b91c1c' : '#475569'};">${escapeHtml(m)}</div>`)
        .join('');
      const snippet = p.text ? p.text.replace(/\s+/g, ' ').slice(0, 110) + (p.text.length > 110 ? '…' : '') : '—';
      return `
        <tr>
          <td><input type="checkbox" class="imp-row-cb" data-idx="${idx}" ${p.selected ? 'checked' : ''} ${p.status === 'EMPTY' ? 'disabled' : ''} /></td>
          <td><strong>Page ${p.pageNumber}</strong></td>
          <td><input type="text" class="form-control imp-title-input" data-idx="${idx}" value="${escapeHtml(p.title)}" style="padding:4px 8px;font-size:12px;" /></td>
          <td style="font-size:11.5px;max-width:260px;">${escapeHtml(snippet)}</td>
          <td style="white-space:nowrap;"><strong>${p.wordCount}w</strong><br /><small style="color:var(--muted);">avg ${p.avgWordLength} ch</small></td>
          <td><span class="badge ${badgeCls}">${escapeHtml(p.status)}</span>${msgs}</td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-sm btn-primary imp-edit-btn" data-idx="${idx}">Edit</button>
            <button type="button" class="btn btn-sm btn-danger imp-del-btn" data-idx="${idx}">Delete</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

document.getElementById('importLangSelect')?.addEventListener('change', () => {
  syncImportGroupDropdown();
  if (importedPagesState.length > 0) {
    for (const p of importedPagesState) p.userToggled = false;
    revalidateImportedPages();
    renderImportPreview();
  }
});

document.getElementById('parseImportFileBtn')?.addEventListener('click', async () => {
  const fileInput = document.getElementById('passageImportFile');
  const file = fileInput?.files?.[0];
  if (!file) {
    showImportReport('Please select a Microsoft Word (<code>.docx</code>) or PDF (<code>.pdf</code>) file first.', 'error');
    return;
  }
  const lang = document.getElementById('importLangSelect').value;
  const groupKey = document.getElementById('importGroupSelect').value;
  const speed = Number((groupKey.split('-')[1] || 30));
  const reportBox = document.getElementById('importReportBox');
  if (reportBox) reportBox.style.display = 'none';
  importedPdfDoc = null;

  try {
    setImportProgress(true, 'Loading existing passages for duplicate check…', 10);
    const existingRes = await apiJson(`/api/admin/passages?language=${encodeURIComponent(lang)}&speed=${speed}`);
    existingPassageFingerprints = new Set((existingRes.passages || []).map((p) => normalizeFingerprint(p.content)));

    const buf = await file.arrayBuffer();
    const ext = file.name.toLowerCase().split('.').pop();
    let extractedPages = [];
    if (ext === 'docx') {
      setImportProgress(true, 'Reading Word (.docx) page breaks & Unicode text…', 45);
      extractedPages = await extractPagesFromDocxBuffer(buf);
    } else if (ext === 'pdf') {
      setImportProgress(true, 'Loading PDF reader…', 25);
      const pdfOut = await extractPagesFromPdfBuffer(buf, ({ current, total }) => {
        const pct = 25 + Math.round((current / Math.max(1, total)) * 65);
        setImportProgress(true, `Reading PDF page ${current} / ${total}…`, pct);
      });
      extractedPages = pdfOut.pages;
      importedPdfDoc = pdfOut.pdfDoc;
    } else {
      throw new Error('Only .docx (Word) and .pdf files are supported for page-wise bulk import.');
    }

    importedPagesState = extractedPages.map((pg) => ({
      pageNumber: pg.pageNumber,
      title: deriveTitleFromPage(pg.text, pg.pageNumber, file.name),
      text: pg.text,
      isScanned: Boolean(pg.isScanned),
      selected: false,
      userToggled: false
    }));
    revalidateImportedPages();
    renderImportPreview();
    setImportProgress(false);
    showImportReport(
      `Read <strong>${importedPagesState.length} page(s)</strong> from <code>${escapeHtml(file.name)}</code>. Preview check karke <strong>Confirm &amp; Save Selected</strong> par click karein.`,
      'success'
    );
  } catch (err) {
    setImportProgress(false);
    showImportReport(escapeHtml(err.message || 'Failed to parse uploaded file.'), 'error');
  }
});

document.getElementById('runOcrBtn')?.addEventListener('click', async () => {
  if (!importedPdfDoc) return;
  const lang = document.getElementById('importLangSelect').value;
  const targets = importedPagesState.filter((p) => p.status === 'SCANNED');
  if (targets.length === 0) return;
  const btn = document.getElementById('runOcrBtn');
  btn.disabled = true;
  try {
    for (let i = 0; i < targets.length; i++) {
      const item = targets[i];
      setImportProgress(true, `OCR Page ${item.pageNumber} (${i + 1}/${targets.length})…`, Math.round((i / targets.length) * 100));
      const ocrText = await runOcrOnPdfPage(importedPdfDoc, item.pageNumber, lang, ({ pageNumber, progress }) => {
        setImportProgress(true, `OCR Page ${pageNumber}: ${progress}%…`, Math.round(((i + progress / 100) / targets.length) * 100));
      });
      item.text = ocrText;
      item.isScanned = false;
      item.userToggled = false;
      if (ocrText) item.title = deriveTitleFromPage(ocrText, item.pageNumber, item.title);
    }
    revalidateImportedPages();
    renderImportPreview();
    setImportProgress(false);
    showImportReport(`OCR finished for <strong>${targets.length}</strong> scanned PDF page(s). Please review extracted text before saving.`, 'success');
  } catch (err) {
    setImportProgress(false);
    showImportReport(`OCR failed: ${escapeHtml(err.message)}`, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('clearImportPreviewBtn')?.addEventListener('click', () => {
  importedPagesState = [];
  importedPdfDoc = null;
  document.getElementById('passageImportFile').value = '';
  document.getElementById('importReportBox').style.display = 'none';
  renderImportPreview();
});

document.getElementById('importSelectAllCb')?.addEventListener('change', (e) => {
  const checked = e.target.checked;
  for (const item of importedPagesState) {
    if (item.status === 'EMPTY') continue;
    item.selected = checked;
    item.userToggled = true;
  }
  renderImportPreview();
});

document.getElementById('importPreviewBody')?.addEventListener('change', (e) => {
  const cb = e.target.closest('.imp-row-cb');
  if (cb) {
    const idx = Number(cb.dataset.idx);
    if (importedPagesState[idx]) {
      importedPagesState[idx].selected = cb.checked;
      importedPagesState[idx].userToggled = true;
      renderImportPreview();
    }
  }
});

document.getElementById('importPreviewBody')?.addEventListener('input', (e) => {
  const inp = e.target.closest('.imp-title-input');
  if (inp) {
    const idx = Number(inp.dataset.idx);
    if (importedPagesState[idx]) importedPagesState[idx].title = inp.value;
  }
});

document.getElementById('importPreviewBody')?.addEventListener('click', (e) => {
  const delBtn = e.target.closest('.imp-del-btn');
  if (delBtn) {
    importedPagesState.splice(Number(delBtn.dataset.idx), 1);
    revalidateImportedPages();
    renderImportPreview();
    return;
  }
  const editBtn = e.target.closest('.imp-edit-btn');
  if (editBtn) {
    const idx = Number(editBtn.dataset.idx);
    const item = importedPagesState[idx];
    if (!item) return;
    document.getElementById('editImportPageIdx').value = String(idx);
    document.getElementById('editImportPageTitle').textContent = `Edit Page ${item.pageNumber}`;
    document.getElementById('editImportTitleInput').value = item.title;
    document.getElementById('editImportTextInput').value = item.text;
    document.getElementById('editImportPageModal').classList.remove('hidden');
  }
});

function closeEditImportPageModal() {
  document.getElementById('editImportPageModal')?.classList.add('hidden');
}
document.getElementById('closeEditImportPageBtn')?.addEventListener('click', closeEditImportPageModal);
document.getElementById('cancelEditImportPageBtn')?.addEventListener('click', closeEditImportPageModal);
document.getElementById('applyEditImportPageBtn')?.addEventListener('click', () => {
  const idx = Number(document.getElementById('editImportPageIdx').value);
  const item = importedPagesState[idx];
  if (item) {
    item.title = document.getElementById('editImportTitleInput').value.trim() || item.title;
    item.text = document.getElementById('editImportTextInput').value;
    item.isScanned = false;
    item.userToggled = false;
    revalidateImportedPages();
    renderImportPreview();
  }
  closeEditImportPageModal();
});

document.getElementById('saveImportedPassagesBtn')?.addEventListener('click', async () => {
  const selected = importedPagesState.filter((p) => p.selected && p.text.trim().length > 0);
  if (selected.length === 0) return;
  const lang = document.getElementById('importLangSelect').value;
  const groupKey = document.getElementById('importGroupSelect').value;
  const speed = Number((groupKey.split('-')[1] || 30));
  const skipDuplicates = Boolean(document.getElementById('importSkipDupCb')?.checked);
  const btn = document.getElementById('saveImportedPassagesBtn');
  btn.disabled = true;

  let totalInserted = 0;
  let totalSkipped = 0;
  const allErrors = [];
  const CHUNK_SIZE = 25;

  try {
    for (let i = 0; i < selected.length; i += CHUNK_SIZE) {
      const chunk = selected.slice(i, i + CHUNK_SIZE);
      setImportProgress(
        true,
        `Saving passages ${i + 1}–${Math.min(i + CHUNK_SIZE, selected.length)} of ${selected.length}…`,
        Math.round((i / selected.length) * 100)
      );
      const payload = chunk.map((item) => ({
        title: (item.title || `Passage Page ${item.pageNumber}`).trim(),
        language: lang,
        speed,
        content: item.text,
        isActive: true
      }));
      const res = await apiJson('/api/admin/passages/bulk', {
        method: 'POST',
        body: JSON.stringify({ passages: payload, skipDuplicates })
      });
      totalInserted += Number(res.inserted || 0);
      totalSkipped += Number(res.skippedDuplicates || 0);
      if (Array.isArray(res.errors)) allErrors.push(...res.errors);
    }

    setImportProgress(false);
    await Promise.all([loadPassages(), loadCloudStatus()]);
    importedPagesState = [];
    importedPdfDoc = null;
    renderImportPreview();
    const errHtml =
      allErrors.length > 0
        ? `<br /><strong>Errors (${allErrors.length}):</strong> ${allErrors.slice(0, 6).map(escapeHtml).join('; ')}`
        : '';
    showImportReport(
      `<strong>Import Complete!</strong> Saved: <strong>${totalInserted}</strong> &nbsp;|&nbsp; Skipped Duplicates: <strong>${totalSkipped}</strong>${errHtml}`,
      allErrors.length > 0 ? 'error' : 'success'
    );
  } catch (err) {
    setImportProgress(false);
    showImportReport(`Import failed: ${escapeHtml(err.message)}`, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('passagesTableBody')?.addEventListener('change', (e) => {
  const cb = e.target.closest('.passage-row-cb');
  if (!cb) return;
  const id = Number(cb.dataset.id);
  if (cb.checked) selectedPassageIds.add(id);
  else selectedPassageIds.delete(id);
  updatePassageSelectionUi();
});

document.getElementById('selectAllPassagesCb')?.addEventListener('change', (e) => {
  const checked = e.target.checked;
  selectedPassageIds.clear();
  document.querySelectorAll('.passage-row-cb').forEach((cb) => {
    cb.checked = checked;
    if (checked) selectedPassageIds.add(Number(cb.dataset.id));
  });
  updatePassageSelectionUi();
});

document.getElementById('bulkDeletePassagesBtn')?.addEventListener('click', () => {
  if (selectedPassageIds.size === 0) return;
  openDeletePassagesConfirm(Array.from(selectedPassageIds));
});

document.getElementById('cancelDeletePassagesBtn')?.addEventListener('click', closeDeletePassagesConfirm);
document.getElementById('closeDelPassagesModalBtn')?.addEventListener('click', closeDeletePassagesConfirm);

document.getElementById('confirmDeletePassagesBtn')?.addEventListener('click', async () => {
  if (pendingDeletePassageIds.length === 0) return;
  const ids = [...pendingDeletePassageIds];
  const btn = document.getElementById('confirmDeletePassagesBtn');
  btn.disabled = true;
  try {
    const res = await apiJson('/api/admin/passages/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids })
    });
    showAlert(`${res.deletedCount ?? ids.length} speed passage(s) deleted successfully.`);
    closeDeletePassagesConfirm();
    await Promise.all([loadPassages(), loadCloudStatus()]);
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('clearTestedTodayBtn')?.addEventListener('click', () => {
  try {
    localStorage.removeItem(getTodayIstKey());
  } catch {
    // ignore
  }
  applyTestedTodayHighlightUi();
  showAlert('Aaj ke Tested passage highlights clear kar diye gaye.');
});

// --- Student Passage PASS/FAIL Highlight Controls (ON/OFF & Reset without deleting results) ---
let stuHighlightState = { enabled: true, resetAt: '' };

function renderPassageHighlightControls() {
  const toggleBtn = document.getElementById('toggleStuHighlightBtn');
  const restoreBtn = document.getElementById('restoreStuHighlightsBtn');
  if (toggleBtn) {
    if (stuHighlightState.enabled) {
      toggleBtn.textContent = '🎨 Pass/Fail Highlight: ON';
      toggleBtn.className = 'btn btn-sm btn-success';
    } else {
      toggleBtn.textContent = '🎨 Pass/Fail Highlight: OFF';
      toggleBtn.className = 'btn btn-sm btn-ghost';
    }
  }
  if (restoreBtn) {
    restoreBtn.style.display = stuHighlightState.resetAt ? 'inline-flex' : 'none';
  }
}

async function loadPassageHighlightSettings() {
  try {
    const res = await apiJson('/api/admin/passage-highlight-settings');
    stuHighlightState = { enabled: res.enabled !== false, resetAt: String(res.resetAt || '') };
    renderPassageHighlightControls();
  } catch {
    // ignore
  }
}

document.getElementById('toggleStuHighlightBtn')?.addEventListener('click', async () => {
  try {
    const res = await apiJson('/api/admin/passage-highlight-settings', {
      method: 'POST',
      body: JSON.stringify({ enabled: !stuHighlightState.enabled })
    });
    stuHighlightState = { enabled: res.enabled !== false, resetAt: String(res.resetAt || '') };
    renderPassageHighlightControls();
    showAlert(
      stuHighlightState.enabled
        ? 'Student PASS/FAIL highlights ON kar diye gaye.'
        : 'Student PASS/FAIL highlights OFF kar diye gaye (sabhi Exam Results safe hain).'
    );
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('resetStuHighlightsBtn')?.addEventListener('click', async () => {
  try {
    const res = await apiJson('/api/admin/passage-highlight-settings', {
      method: 'POST',
      body: JSON.stringify({ resetNow: true })
    });
    stuHighlightState = { enabled: res.enabled !== false, resetAt: String(res.resetAt || '') };
    renderPassageHighlightControls();
    showAlert('Sabhi students ke purane PASS/FAIL highlights clear ho gaye! (Exam Results 100% safe hain; ab naye tests highlight honge.)');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('restoreStuHighlightsBtn')?.addEventListener('click', async () => {
  try {
    const res = await apiJson('/api/admin/passage-highlight-settings', {
      method: 'POST',
      body: JSON.stringify({ restoreAll: true })
    });
    stuHighlightState = { enabled: res.enabled !== false, resetAt: String(res.resetAt || '') };
    renderPassageHighlightControls();
    showAlert('Sabhi students ke purane PASS/FAIL highlights wapas restore ho gaye.');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

function openPassageEditById(passageId) {
  const p = cachedPassages.find((item) => item.id === Number(passageId));
  if (!p) {
    showAlert(`Passage #${passageId} not found.`, 'error');
    return;
  }
  document.getElementById('editPassageId').value = String(p.id);
  document.getElementById('pTitle').value = p.title;
  document.getElementById('pLang').value = p.language;
  document.getElementById('pSpeed').value = String(p.speed);
  document.getElementById('pContent').value = p.content;
  document.getElementById('pActive').checked = Boolean(p.isActive);
  document.getElementById('formModeHeading').textContent = `Edit Passage #${p.id}`;
  document.getElementById('savePassageBtn').textContent = 'Update Passage';
  document.getElementById('cancelEditBtn').style.display = 'inline-flex';
  updateWordPreview();
  switchTab('addTab');
  document.title = `Edit Passage #${p.id} — Admin Portal`;
}

document.getElementById('passagesTableBody').addEventListener('click', async (e) => {
  const testLink = e.target.closest('.test-passage-link');
  if (testLink) {
    markPassageTestedToday(Number(testLink.dataset.id));
    return;
  }

  const toggleActiveBtn = e.target.closest('.toggle-passage-active-btn');
  if (toggleActiveBtn) {
    const id = Number(toggleActiveBtn.dataset.id);
    const p = cachedPassages.find((item) => item.id === id);
    if (!p) return;
    const nextActive = toggleActiveBtn.dataset.active !== '1';
    try {
      await apiJson(`/api/admin/passages/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: p.title,
          language: p.language,
          speed: p.speed,
          content: p.content,
          isActive: nextActive
        })
      });
      showAlert(`Passage #${id} ${nextActive ? 'enabled' : 'disabled'}.`);
      await Promise.all([loadPassages(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }

  const editBtn = e.target.closest('.edit-btn');
  if (editBtn) {
    // Allow native <a target="_blank"> to open Edit in a new tab
    return;
  }

  const delBtn = e.target.closest('.delete-btn');
  if (delBtn) {
    const id = Number(delBtn.dataset.id);
    if (delBtn.dataset.confirm !== '1') {
      delBtn.dataset.confirm = '1';
      delBtn.textContent = 'Confirm?';
      setTimeout(() => {
        if (delBtn.isConnected) {
          delBtn.dataset.confirm = '';
          delBtn.textContent = 'Delete';
        }
      }, 3000);
      return;
    }
    try {
      await apiJson(`/api/admin/passages/${id}`, { method: 'DELETE' });
      showAlert(`Passage #${id} deleted.`);
      await Promise.all([loadPassages(), loadCloudStatus()]);
    } catch (err) {
      showAlert(err.message, 'error');
    }
  }
});

// --- Persist Admin's selected Language & Speed for Add Passage ---
const PASSAGE_LANG_PREF_KEY = 'gcctbc_last_passage_lang';
const PASSAGE_SPEED_PREF_KEY = 'gcctbc_last_passage_speed';

function savePassageSelectionPrefs(lang, speed) {
  try {
    if (lang && ['eng', 'mar', 'hin'].includes(lang)) {
      localStorage.setItem(PASSAGE_LANG_PREF_KEY, lang);
    }
    const sp = String(speed || '');
    if (['30', '40', '50', '60'].includes(sp)) {
      localStorage.setItem(PASSAGE_SPEED_PREF_KEY, sp);
    }
  } catch {
    // ignore storage errors
  }
}

function applySavedPassageSelectionPrefs() {
  const langEl = document.getElementById('pLang');
  const speedEl = document.getElementById('pSpeed');
  try {
    const savedLang = localStorage.getItem(PASSAGE_LANG_PREF_KEY);
    if (langEl && savedLang && ['eng', 'mar', 'hin'].includes(savedLang)) {
      langEl.value = savedLang;
    }
    const savedSpeed = localStorage.getItem(PASSAGE_SPEED_PREF_KEY);
    if (speedEl && savedSpeed && ['30', '40', '50', '60'].includes(savedSpeed)) {
      speedEl.value = savedSpeed;
    }
  } catch {
    // ignore storage errors
  }
}

document.getElementById('pLang')?.addEventListener('change', (e) => {
  savePassageSelectionPrefs(e.target.value, document.getElementById('pSpeed')?.value);
});
document.getElementById('pSpeed')?.addEventListener('change', (e) => {
  savePassageSelectionPrefs(document.getElementById('pLang')?.value, e.target.value);
});
applySavedPassageSelectionPrefs();

function resetPassageForm() {
  const currentLang = document.getElementById('pLang')?.value;
  const currentSpeed = document.getElementById('pSpeed')?.value;
  document.getElementById('editPassageId').value = '';
  document.getElementById('passageForm').reset();
  // Keep Admin's selected Language & Speed locked for the next passage
  applySavedPassageSelectionPrefs();
  if (currentLang && !localStorage.getItem(PASSAGE_LANG_PREF_KEY)) {
    document.getElementById('pLang').value = currentLang;
  }
  if (currentSpeed && !localStorage.getItem(PASSAGE_SPEED_PREF_KEY)) {
    document.getElementById('pSpeed').value = currentSpeed;
  }
  document.getElementById('pActive').checked = true;
  document.getElementById('formModeHeading').textContent = 'Add New Passage';
  document.getElementById('savePassageBtn').textContent = 'Save Passage';
  document.getElementById('cancelEditBtn').style.display = 'none';
  updateWordPreview();
}

function updateWordPreview() {
  const txt = document.getElementById('pContent').value.trim();
  const words = txt ? txt.split(/\s+/).length : 0;
  document.getElementById('pWordCountPreview').textContent = `(${words} words)`;
}

function enableTabInsert(textareaEl, onAfterInsert) {
  if (!textareaEl) return;
  textareaEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const start = textareaEl.selectionStart ?? textareaEl.value.length;
    const end = textareaEl.selectionEnd ?? start;
    const val = textareaEl.value;
    textareaEl.value = val.slice(0, start) + '\t' + val.slice(end);
    textareaEl.selectionStart = textareaEl.selectionEnd = start + 1;
    if (typeof onAfterInsert === 'function') onAfterInsert();
  });
}

enableTabInsert(document.getElementById('pContent'), updateWordPreview);
enableTabInsert(document.getElementById('editImportTextInput'));

document.getElementById('pContent').addEventListener('input', updateWordPreview);
document.getElementById('cancelEditBtn').addEventListener('click', () => {
  resetPassageForm();
  document.getElementById('pTitle')?.focus();
  if (new URLSearchParams(window.location.search).has('editPassageId')) {
    window.history.replaceState(null, '', window.location.pathname);
    document.title = 'Admin Portal — Developer by SURAJ PRAJAPATI';
  }
});

document.getElementById('passageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const saveBtn = document.getElementById('savePassageBtn');
  if (saveBtn?.disabled) return;
  const editId = document.getElementById('editPassageId').value;
  const payload = {
    title: document.getElementById('pTitle').value.trim(),
    language: document.getElementById('pLang').value,
    speed: Number(document.getElementById('pSpeed').value),
    content: document.getElementById('pContent').value,
    isActive: document.getElementById('pActive').checked
  };

  if (saveBtn) saveBtn.disabled = true;
  try {
    if (editId) {
      await apiJson(`/api/admin/passages/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      savePassageSelectionPrefs(payload.language, payload.speed);
      showAlert('Passage updated successfully! (Aap isi tab par hain)');
      if (new URLSearchParams(window.location.search).has('editPassageId')) {
        window.history.replaceState(null, '', window.location.pathname);
        document.title = 'Admin Portal — Developer by SURAJ PRAJAPATI';
      }
    } else {
      await apiJson('/api/admin/passages', { method: 'POST', body: JSON.stringify(payload) });
      savePassageSelectionPrefs(payload.language, payload.speed);
      showAlert('New passage added successfully! (Naya passage add karne ke liye ready)');
    }
    resetPassageForm();
    await Promise.all([loadPassages(), loadCloudStatus()]);
    // Stay strictly on the current tab — never auto-switch away from + Add / Edit Passage
    document.getElementById('pTitle')?.focus();
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
});

// Backup, Restore & Bulk Import / Export
document.getElementById('restoreMode').addEventListener('change', () => {
  const isReplace = document.getElementById('restoreMode').value === 'replace';
  document.getElementById('restoreReplaceConfirmWrap').style.display = isReplace ? 'block' : 'none';
  if (!isReplace) document.getElementById('restoreReplaceConfirm').checked = false;
});

document.getElementById('exportFullBackupBtn').addEventListener('click', async () => {
  try {
    const backup = await apiJson('/api/admin/backup');
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = `gcctbc-full-backup-suraj-prajapati-${dateStr}.json`;
    a.click();
    showAlert(`Full backup downloaded (${(backup.passages || []).length} passages, ${(backup.students || []).length} students).`);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('restoreBackupBtn').addEventListener('click', async () => {
  const fileInput = document.getElementById('restoreBackupFile');
  const file = fileInput.files && fileInput.files[0];
  if (!file) {
    showAlert('Pehle backup .json file select karein.', 'error');
    return;
  }
  const mode = document.getElementById('restoreMode').value;
  if (mode === 'replace' && !document.getElementById('restoreReplaceConfirm').checked) {
    showAlert('Replace All restore ke liye confirmation checkbox tick karein.', 'error');
    return;
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await apiJson('/api/admin/restore', {
      method: 'POST',
      body: JSON.stringify({ mode, backup: parsed })
    });
    fileInput.value = '';
    document.getElementById('restoreReplaceConfirm').checked = false;
    await Promise.all([loadPassages(), loadStudents(), loadPortalStatus(), loadCloudStatus()]);
    const c = res.counts || {};
    const syncNote = res.cloudPublished ? ' aur online publish ho gaya hai!' : '';
    showAlert(
      `Backup restored (${mode}): ${c.passages || 0} passages, ${c.students || 0} students, ${c.institutes || 0} institutes${syncNote}`
    );
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('importFileBtn').addEventListener('click', async () => {
  const fileInput = document.getElementById('bulkFile');
  const file = fileInput.files && fileInput.files[0];
  if (!file) {
    showAlert('Please choose a .json or .txt file first.', 'error');
    return;
  }
  try {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.json')) {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed.passages;
      const res = await apiJson('/api/admin/passages/bulk', {
        method: 'POST',
        body: JSON.stringify({ passages: list })
      });
      showAlert(`Imported ${res.inserted} passage(s).`);
    } else {
      const title = file.name.replace(/\.[^.]+$/, '');
      await apiJson('/api/admin/passages', {
        method: 'POST',
        body: JSON.stringify({
          title,
          language: document.getElementById('txtDefaultLang').value,
          speed: Number(document.getElementById('txtDefaultSpeed').value),
          content: text,
          isActive: true
        })
      });
      showAlert(`Imported "${title}" from TXT file.`);
    }
    fileInput.value = '';
    await Promise.all([loadPassages(), loadCloudStatus()]);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('exportJsonBtn').addEventListener('click', () => {
  const exportData = cachedPassages.map(({ title, language, speed, content, isActive }) => ({
    title,
    language,
    speed,
    content,
    isActive: Boolean(isActive)
  }));
  const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `gcctbc-passages-suraj-prajapati.json`;
  a.click();
});

// --- Fees Report, Installments & Official Receipts ---
function renderFeesReport() {
  const q = (document.getElementById('filterFeeQuery')?.value || '').trim().toLowerCase();
  const instFilter = document.getElementById('filterFeeInst')?.value || '';
  const statusFilter = document.getElementById('filterFeeStatus')?.value || '';

  let sumTotal = 0;
  let sumPaid = 0;
  let sumRemaining = 0;
  let receiptsCount = 0;

  const filtered = cachedStudents.filter((s) => {
    const f = s.fees || {};
    if (instFilter && s.instituteId !== instFilter) return false;
    if (statusFilter && f.feeStatus !== statusFilter) return false;
    if (q) {
      const hay = `${s.studentId} ${s.fullName} ${f.receiptNumber || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  for (const s of filtered) {
    const f = s.fees || {};
    sumTotal += Number(f.totalFees) || 0;
    sumPaid += Number(f.paidFees) || 0;
    sumRemaining += Number(f.remainingFees) || 0;
    if (f.receiptNumber) receiptsCount++;
  }

  document.getElementById('kpiTotalFees').textContent = formatInr(sumTotal);
  document.getElementById('kpiPaidFees').textContent = formatInr(sumPaid);
  document.getElementById('kpiRemainingFees').textContent = formatInr(sumRemaining);
  document.getElementById('kpiReceiptsCount').textContent = String(receiptsCount);

  const tbody = document.getElementById('feesTableBody');
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No student fee records match this filter.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((s) => {
      const f = s.fees || {};
      const statusBadge =
        f.feeStatus === 'PAID'
          ? `<div><span class="badge badge-pass">PAID IN FULL</span><div style="font-size:12px;margin-top:3px;">Receipt: <code>${escapeHtml(f.receiptNumber || '-')}</code></div></div>`
          : f.feeStatus === 'PENDING'
          ? '<span class="badge badge-fail">PENDING</span>'
          : '<span class="badge badge-info">NOT SET</span>';
      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              ${s.photoData ? `<img class="student-thumb" src="${escapeHtml(s.photoData)}" alt="" />` : ''}
              <div><strong>${escapeHtml(s.fullName)}</strong><div style="font-size:11px;color:var(--muted);">${escapeHtml(s.studentId)}</div></div>
            </div>
          </td>
          <td><span class="badge badge-info">${escapeHtml(s.instituteId)}</span></td>
          <td><strong>${formatInr(f.totalFees)}</strong></td>
          <td>${formatInr(f.paidFees)} <small style="color:var(--muted);">(${f.installmentCount || 0}/5)</small></td>
          <td style="font-weight:700;color:${(f.remainingFees || 0) > 0 ? '#b45309' : '#15803d'};">${formatInr(f.remainingFees)}</td>
          <td>${statusBadge}</td>
          <td style="white-space:nowrap;">
            <button type="button" class="btn btn-sm btn-primary manage-fee-btn" data-id="${s.id}">Manage Fees</button>
            ${f.feeStatus === 'PAID' ? `<button type="button" class="btn btn-sm btn-success view-receipt-btn" data-id="${s.id}">🧾 Receipt</button>` : ''}
          </td>
        </tr>
      `;
    })
    .join('');
}

document.getElementById('filterFeeQuery').addEventListener('input', renderFeesReport);
document.getElementById('filterFeeInst').addEventListener('change', renderFeesReport);
document.getElementById('filterFeeStatus').addEventListener('change', renderFeesReport);

function findInstituteInfo(instituteId) {
  return cachedInstitutes.find((i) => i.id === instituteId) || { id: instituteId, name: instituteId, address: '' };
}

function openReceiptModalForStudent(student) {
  if (!student) return;
  activeReceiptStudent = student;
  document.getElementById('receiptModalBody').innerHTML = buildOfficialReceiptHtml(
    student,
    findInstituteInfo(student.instituteId)
  );
  document.getElementById('receiptModal').classList.remove('hidden');
}

document.getElementById('closeReceiptModalBtn').addEventListener('click', () => {
  document.getElementById('receiptModal').classList.add('hidden');
});
document.getElementById('printReceiptBtn').addEventListener('click', () => {
  window.print();
});
document.getElementById('downloadReceiptBtn').addEventListener('click', () => {
  if (!activeReceiptStudent) return;
  downloadOfficialReceiptHtml(activeReceiptStudent, findInstituteInfo(activeReceiptStudent.instituteId));
});

function renderInstallmentModalBody(student) {
  const f = student.fees || {};
  document.getElementById('instModalTitle').textContent = `Fees & Installments — ${student.fullName} (${student.studentId})`;
  document.getElementById('modalTotalFeesInput').value = String(Number(f.totalFees) || 0);
  document.getElementById('instModalSummary').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
      <div>
        <div><strong>Total Fees:</strong> ${formatInr(f.totalFees)} &nbsp;|&nbsp; <strong>Paid:</strong> <span style="color:#15803d;font-weight:700;">${formatInr(f.paidFees)}</span> &nbsp;|&nbsp; <strong>Remaining:</strong> <span style="color:${(f.remainingFees || 0) > 0 ? '#b45309' : '#15803d'};font-weight:700;">${formatInr(f.remainingFees)}</span></div>
        <div style="font-size:12px;color:var(--muted);margin-top:4px;">Installments: <strong>${f.installmentCount || 0} / 5</strong> ${f.receiptNumber ? `• Receipt No: <code>${escapeHtml(f.receiptNumber)}</code>` : ''}</div>
      </div>
      ${f.feeStatus === 'PAID' ? `<button type="button" id="modalOpenReceiptBtn" class="btn btn-sm btn-success">🧾 View / Download Receipt</button>` : ''}
    </div>
  `;

  const tbody = document.getElementById('instModalHistoryBody');
  const installments = f.installments || [];
  if (installments.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--muted);">Abhi koi installment add nahi hui hai.</td></tr>';
  } else {
    tbody.innerHTML = installments
      .map(
        (inst) => `
        <tr>
          <td>#${inst.installmentNo}</td>
          <td><strong>${formatInr(inst.amount)}</strong></td>
          <td>${escapeHtml(inst.paymentMode)}</td>
          <td>${escapeHtml(inst.note || '-')}</td>
          <td>${new Date(inst.paidAt).toLocaleDateString('en-IN')}</td>
          <td><button type="button" class="btn btn-sm btn-danger del-inst-btn" data-inst-id="${inst.id}">Delete</button></td>
        </tr>
      `
      )
      .join('');
  }

  const addForm = document.getElementById('addInstallmentForm');
  const submitBtn = document.getElementById('submitNewInstBtn');
  const hint = document.getElementById('newInstLimitHint');
  if ((f.totalFees || 0) <= 0) {
    submitBtn.disabled = true;
    hint.textContent = 'Pehle upar Total Course Fees set karein.';
  } else if ((f.installmentCount || 0) >= 5) {
    submitBtn.disabled = true;
    hint.textContent = 'Maximum 5 installments complete ho chuki hain.';
  } else if ((f.remainingFees || 0) <= 0) {
    submitBtn.disabled = true;
    hint.textContent = 'Poori fees jama ho chuki hai! Official Receipt ready hai.';
  } else {
    submitBtn.disabled = false;
    hint.textContent = `Remaining: ${formatInr(f.remainingFees)} • Installment #${(f.installmentCount || 0) + 1} of 5`;
    document.getElementById('newInstAmount').max = String(f.remainingFees);
    addForm.querySelector('#newInstAmount').value = '';
    addForm.querySelector('#newInstNote').value = `${(f.installmentCount || 0) + 1} Installment`;
  }
}

function openInstallmentModal(studentDbId) {
  const s = cachedStudents.find((item) => item.id === studentDbId);
  if (!s) return;
  activeInstallmentStudentId = s.id;
  renderInstallmentModalBody(s);
  document.getElementById('installmentModal').classList.remove('hidden');
}

document.getElementById('closeInstModalBtn').addEventListener('click', () => {
  document.getElementById('installmentModal').classList.add('hidden');
  activeInstallmentStudentId = null;
});

document.getElementById('instModalSummary').addEventListener('click', (e) => {
  if (e.target.closest('#modalOpenReceiptBtn')) {
    const s = cachedStudents.find((item) => item.id === activeInstallmentStudentId);
    if (s) openReceiptModalForStudent(s);
  }
});

document.getElementById('totalFeesQuickForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeInstallmentStudentId) return;
  const totalFees = Math.max(0, Math.round(Number(document.getElementById('modalTotalFeesInput').value || 0)));
  try {
    const res = await apiJson(`/api/admin/students/${activeInstallmentStudentId}`, {
      method: 'PUT',
      body: JSON.stringify({ totalFees })
    });
    await loadStudents();
    renderInstallmentModalBody(res.student);
    showAlert('Total Fees updated!');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('addInstallmentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeInstallmentStudentId) return;
  const amount = Math.round(Number(document.getElementById('newInstAmount').value || 0));
  const paymentMode = document.getElementById('newInstMode').value;
  const note = document.getElementById('newInstNote').value.trim();
  try {
    const res = await apiJson(`/api/admin/students/${activeInstallmentStudentId}/installments`, {
      method: 'POST',
      body: JSON.stringify({ amount, paymentMode, note })
    });
    await loadStudents();
    renderInstallmentModalBody(res.student);
    showAlert(
      res.student.fees?.receiptNumber
        ? `Installment added & Receipt ${res.student.fees.receiptNumber} generated!`
        : 'Installment recorded!'
    );
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('instModalHistoryBody').addEventListener('click', async (e) => {
  const delBtn = e.target.closest('.del-inst-btn');
  if (!delBtn) return;
  try {
    const res = await apiJson(`/api/admin/installments/${Number(delBtn.dataset.instId)}`, { method: 'DELETE' });
    await loadStudents();
    if (res.student) renderInstallmentModalBody(res.student);
    showAlert('Installment removed.');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('feesTableBody').addEventListener('click', (e) => {
  const manageBtn = e.target.closest('.manage-fee-btn');
  if (manageBtn) {
    openInstallmentModal(Number(manageBtn.dataset.id));
    return;
  }
  const receiptBtn = e.target.closest('.view-receipt-btn');
  if (receiptBtn) {
    const s = cachedStudents.find((item) => item.id === Number(receiptBtn.dataset.id));
    if (s) openReceiptModalForStudent(s);
  }
});

// --- Student Automatic Attendance Management & Reports (Excel XLSX / PDF) ---
function formatAttDuration(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

function formatAttTime(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

function formatAttDateDisplay(ymd) {
  if (!ymd) return '-';
  const parts = String(ymd).split('-');
  if (parts.length !== 3) return ymd;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

function getTodayIstYmd() {
  return new Date(Date.now() + 19800000).toISOString().slice(0, 10);
}

function populateAttendanceStudentDropdown() {
  const sel = document.getElementById('filterAttStudent');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML =
    '<option value="">All Students</option>' +
    cachedStudents
      .map((s) => `<option value="${escapeHtml(s.studentId)}">${escapeHtml(s.fullName)} (${escapeHtml(s.studentId)})</option>`)
      .join('');
  if (prev && Array.from(sel.options).some((o) => o.value === prev)) sel.value = prev;
}

async function loadAttendance() {
  const params = new URLSearchParams();
  const q = (document.getElementById('filterAttQuery')?.value || '').trim();
  const studentId = document.getElementById('filterAttStudent')?.value || '';
  const instituteId = document.getElementById('filterAttInst')?.value || '';
  const fromDate = document.getElementById('filterAttFromDate')?.value || '';
  const toDate = document.getElementById('filterAttToDate')?.value || '';
  const month = document.getElementById('filterAttMonth')?.value || '';
  if (q) params.set('q', q);
  if (studentId) params.set('studentId', studentId);
  if (instituteId) params.set('instituteId', instituteId);
  if (month) {
    params.set('month', month);
  } else {
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
  }

  try {
    const data = await apiJson(`/api/admin/attendance?${params.toString()}`);
    cachedAttendanceRecords = data.records || [];
    cachedAttendanceTotals = data.studentTotals || [];
    const sum = data.summary || {};

    document.getElementById('kpiAttSessions').textContent = String(sum.totalSessions || 0);
    document.getElementById('kpiAttStudents').textContent = String(sum.uniqueStudents || 0);
    document.getElementById('kpiAttActive').textContent = String(sum.activeNow || 0);
    document.getElementById('kpiAttDuration').textContent = formatAttDuration(sum.totalDurationSeconds || 0);

    const recBody = document.getElementById('attendanceRecordsBody');
    if (cachedAttendanceRecords.length === 0) {
      recBody.innerHTML =
        '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No attendance records found for the selected filter.</td></tr>';
    } else {
      recBody.innerHTML = cachedAttendanceRecords
        .map((r) => {
          const statusBadge =
            r.status === 'ACTIVE'
              ? '<span class="badge badge-pass">ACTIVE</span>'
              : r.status === 'AUTO_CLOSED'
              ? '<span class="badge badge-fail">AUTO CLOSED</span>'
              : '<span class="badge badge-info">LOGGED OUT</span>';
          return `
            <tr>
              <td><strong>${escapeHtml(r.fullName)}</strong><div style="font-size:11px;color:var(--muted);">${escapeHtml(r.studentId)}</div></td>
              <td><span class="badge badge-info">${escapeHtml(r.instituteId)}</span></td>
              <td>${escapeHtml(formatAttDateDisplay(r.loginDate))}</td>
              <td>${escapeHtml(formatAttTime(r.loginAt))}</td>
              <td>${r.logoutAt ? escapeHtml(formatAttTime(r.logoutAt)) : '<span style="color:#15803d;font-weight:600;">Active Now</span>'}</td>
              <td><strong>${escapeHtml(formatAttDuration(r.durationSeconds))}</strong></td>
              <td>${statusBadge}</td>
            </tr>
          `;
        })
        .join('');
    }

    const sumBody = document.getElementById('attendanceSummaryBody');
    if (cachedAttendanceTotals.length === 0) {
      sumBody.innerHTML =
        '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No student summary available yet.</td></tr>';
    } else {
      sumBody.innerHTML = cachedAttendanceTotals
        .map(
          (st) => `
          <tr>
            <td><strong>${escapeHtml(st.fullName)}</strong></td>
            <td><code>${escapeHtml(st.studentId)}</code></td>
            <td><span class="badge badge-info">${escapeHtml(st.instituteId)}</span></td>
            <td><strong>${st.daysPresent}</strong></td>
            <td>${st.sessionCount}</td>
            <td><strong>${escapeHtml(formatAttDuration(st.totalDurationSeconds))}</strong></td>
            <td style="font-size:12px;">${st.lastLoginAt ? escapeHtml(`${formatAttDateDisplay(st.lastLoginAt.slice(0, 10))} ${formatAttTime(st.lastLoginAt)}`) : '-'}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-sm btn-success att-stu-xlsx-btn" data-sid="${escapeHtml(st.studentId)}">Excel</button>
              <button type="button" class="btn btn-sm btn-primary att-stu-pdf-btn" data-sid="${escapeHtml(st.studentId)}">PDF</button>
            </td>
          </tr>
        `
        )
        .join('');
    }
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

function buildAttendanceReportDataset(reportType, overrideStudentId = '') {
  const todayIst = getTodayIstYmd();
  const selStudent = overrideStudentId || document.getElementById('filterAttStudent')?.value || '';
  const fromDate = document.getElementById('filterAttFromDate')?.value || '';
  const toDate = document.getElementById('filterAttToDate')?.value || '';
  const monthVal = document.getElementById('filterAttMonth')?.value || todayIst.slice(0, 7);

  let records = [...cachedAttendanceRecords];
  let title = 'All Students Attendance Report';
  let subtitle = 'Complete Login & Logout Attendance Log';
  let fileSlug = `attendance-all-${todayIst}`;

  if (reportType === 'individual') {
    if (selStudent) {
      records = records.filter((r) => String(r.studentId).toUpperCase() === selStudent.toUpperCase());
      const name = records[0]?.fullName || cachedStudents.find((s) => s.studentId === selStudent)?.fullName || selStudent;
      title = `Individual Attendance Report — ${name} (${selStudent})`;
      fileSlug = `attendance-${selStudent.toLowerCase()}-${todayIst}`;
    } else {
      title = 'Individual Student Attendance Report';
    }
    subtitle = 'Student-specific login, logout & total software usage';
  } else if (reportType === 'daily') {
    const targetDay = fromDate || todayIst;
    records = records.filter((r) => r.loginDate === targetDay);
    title = `Daily Attendance Report — ${formatAttDateDisplay(targetDay)}`;
    subtitle = `Date: ${formatAttDateDisplay(targetDay)}`;
    fileSlug = `attendance-daily-${targetDay}`;
  } else if (reportType === 'monthly') {
    records = records.filter((r) => String(r.loginDate || '').startsWith(monthVal));
    title = `Monthly Attendance Report — ${monthVal}`;
    subtitle = `Month: ${monthVal}`;
    fileSlug = `attendance-monthly-${monthVal}`;
  } else if (reportType === 'datewise') {
    if (fromDate) records = records.filter((r) => r.loginDate >= fromDate);
    if (toDate) records = records.filter((r) => r.loginDate <= toDate);
    const rangeLabel = `${fromDate ? formatAttDateDisplay(fromDate) : 'Start'} to ${toDate ? formatAttDateDisplay(toDate) : 'Today'}`;
    title = `Date-wise Attendance Report (${rangeLabel})`;
    subtitle = `Date Range: ${rangeLabel}`;
    fileSlug = `attendance-datewise-${fromDate || 'start'}-to-${toDate || todayIst}`;
  }

  const totalSec = records.reduce((acc, r) => acc + (Number(r.durationSeconds) || 0), 0);
  const uniqStu = new Set(records.map((r) => r.studentId)).size;
  const uniqDays = new Set(records.map((r) => r.loginDate)).size;

  const rows = [
    ['Student Name', 'Student ID', 'Institute', 'Login Date', 'Login Time', 'Logout Time', 'Total Time Spent', 'Status']
  ];
  for (const r of records) {
    rows.push([
      r.fullName || '',
      r.studentId || '',
      r.instituteId || '',
      formatAttDateDisplay(r.loginDate),
      formatAttTime(r.loginAt),
      r.logoutAt ? formatAttTime(r.logoutAt) : 'Active Now',
      formatAttDuration(r.durationSeconds),
      r.status || 'ACTIVE'
    ]);
  }
  rows.push(['', '', '', '', '', 'TOTAL TIME', formatAttDuration(totalSec), `${records.length} Sessions`]);

  return { title, subtitle, fileSlug, records, rows, totalSec, uniqStu, uniqDays };
}

function downloadAttendanceXlsx(reportType, overrideStudentId = '') {
  if (reportType === 'individual' && !overrideStudentId && !document.getElementById('filterAttStudent').value) {
    showAlert('Individual Student report ke liye pehle student select karein (ya table mein student ke Excel button par click karein).', 'error');
    return;
  }
  const ds = buildAttendanceReportDataset(reportType, overrideStudentId);
  if (ds.records.length === 0) {
    showAlert('Is filter ke liye koi attendance record nahi mila.', 'error');
    return;
  }
  const bytes = buildSampleXlsxUint8Array(ds.rows);
  const blob = new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${ds.fileSlug}.xlsx`;
  a.click();
  showAlert(`Excel report "${ds.fileSlug}.xlsx" downloaded!`);
}

function buildAttendancePdfHtmlDocument(ds) {
  const trs = ds.records
    .map(
      (r, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(r.fullName)}</strong></td>
        <td>${escapeHtml(r.studentId)}</td>
        <td>${escapeHtml(r.instituteId)}</td>
        <td>${escapeHtml(formatAttDateDisplay(r.loginDate))}</td>
        <td>${escapeHtml(formatAttTime(r.loginAt))}</td>
        <td>${r.logoutAt ? escapeHtml(formatAttTime(r.logoutAt)) : 'Active Now'}</td>
        <td><strong>${escapeHtml(formatAttDuration(r.durationSeconds))}</strong></td>
        <td>${escapeHtml(r.status || 'ACTIVE')}</td>
      </tr>`
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(ds.title)}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #1f2937; margin: 20px; }
    .hdr { border-bottom: 2px solid #1d4ed8; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr h2 { margin: 0 0 4px; color: #1e3a8a; font-size: 20px; }
    .hdr p { margin: 2px 0; font-size: 12px; color: #475569; }
    .kpis { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 14px; }
    .kpi { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
    th { background: #1e3a8a; color: #ffffff; }
    tr:nth-child(even) { background: #f8fafc; }
    .ftr { margin-top: 14px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <div class="hdr">
    <h2>${escapeHtml(ds.title)}</h2>
    <p><strong>Samarth Computer Typing Institute</strong> (Ashoknagar, Satpur, Nashik) &amp; <strong>Sumit Computer Typing Institute</strong> (Pawan Nagar, Nashik)</p>
    <p>${escapeHtml(ds.subtitle)} &nbsp;|&nbsp; Generated: ${escapeHtml(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))}</p>
  </div>
  <div class="kpis">
    <div class="kpi">Total Sessions: <strong>${ds.records.length}</strong></div>
    <div class="kpi">Unique Students: <strong>${ds.uniqStu}</strong></div>
    <div class="kpi">Total Days: <strong>${ds.uniqDays}</strong></div>
    <div class="kpi">Total Time Spent: <strong>${escapeHtml(formatAttDuration(ds.totalSec))}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Student Name</th>
        <th>Student ID</th>
        <th>Institute</th>
        <th>Login Date</th>
        <th>Login Time</th>
        <th>Logout Time</th>
        <th>Total Time</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>${trs}</tbody>
  </table>
  <div class="ftr">
    <span>Developer by <strong>SURAJ PRAJAPATI</strong></span>
    <span>GCC-TBC Typing Speed Practice Portal</span>
  </div>
</body>
</html>`;
}

function openAttendancePdfModal(reportType, overrideStudentId = '') {
  if (reportType === 'individual' && !overrideStudentId && !document.getElementById('filterAttStudent').value) {
    showAlert('Individual Student report ke liye pehle student select karein (ya table mein student ke PDF button par click karein).', 'error');
    return;
  }
  const ds = buildAttendanceReportDataset(reportType, overrideStudentId);
  if (ds.records.length === 0) {
    showAlert('Is filter ke liye koi attendance record nahi mila.', 'error');
    return;
  }
  lastAttendanceReportFile = ds.fileSlug;
  lastAttendanceReportHtml = buildAttendancePdfHtmlDocument(ds);
  const body = document.getElementById('attendancePdfBody');
  const docBody = lastAttendanceReportHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  const docStyle = lastAttendanceReportHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i)?.[1] || '';
  body.innerHTML = `<style>${docStyle}</style><div class="att-preview">${docBody}</div>`;
  document.getElementById('attendancePdfModal').classList.remove('hidden');
}

['filterAttQuery', 'filterAttStudent', 'filterAttInst', 'filterAttFromDate', 'filterAttToDate', 'filterAttMonth'].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener(id === 'filterAttQuery' ? 'input' : 'change', () => {
    if (id === 'filterAttMonth' && el.value) {
      document.getElementById('filterAttFromDate').value = '';
      document.getElementById('filterAttToDate').value = '';
    }
    if ((id === 'filterAttFromDate' || id === 'filterAttToDate') && el.value) {
      document.getElementById('filterAttMonth').value = '';
    }
    loadAttendance();
  });
});

document.getElementById('refreshAttBtn')?.addEventListener('click', loadAttendance);
document.getElementById('clearAttFiltersBtn')?.addEventListener('click', () => {
  document.getElementById('filterAttQuery').value = '';
  document.getElementById('filterAttStudent').value = '';
  document.getElementById('filterAttInst').value = '';
  document.getElementById('filterAttFromDate').value = '';
  document.getElementById('filterAttToDate').value = '';
  document.getElementById('filterAttMonth').value = '';
  loadAttendance();
});

document.getElementById('downloadAttXlsxBtn')?.addEventListener('click', () => {
  downloadAttendanceXlsx(document.getElementById('attReportType').value);
});
document.getElementById('downloadAttPdfBtn')?.addEventListener('click', () => {
  openAttendancePdfModal(document.getElementById('attReportType').value);
});

document.getElementById('attendanceSummaryBody')?.addEventListener('click', (e) => {
  const xlsxBtn = e.target.closest('.att-stu-xlsx-btn');
  if (xlsxBtn) {
    downloadAttendanceXlsx('individual', xlsxBtn.dataset.sid);
    return;
  }
  const pdfBtn = e.target.closest('.att-stu-pdf-btn');
  if (pdfBtn) {
    openAttendancePdfModal('individual', pdfBtn.dataset.sid);
  }
});

document.getElementById('closeAttPdfModalBtn')?.addEventListener('click', () => {
  document.getElementById('attendancePdfModal').classList.add('hidden');
});

document.getElementById('downloadAttHtmlBtn')?.addEventListener('click', () => {
  if (!lastAttendanceReportHtml) return;
  const blob = new Blob([lastAttendanceReportHtml], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${lastAttendanceReportFile}.html`;
  a.click();
});

document.getElementById('printAttPdfBtn')?.addEventListener('click', () => {
  if (!lastAttendanceReportHtml) return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(lastAttendanceReportHtml);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
    setTimeout(() => iframe.remove(), 1500);
  }, 150);
});

// --- Class Notifications CRUD (Old General Panel + Dedicated Samarth & Sumit Panels) ---
function renderDedicatedNoticeRows(tbodyId, list, emptyMsg) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">${escapeHtml(emptyMsg)}</td></tr>`;
    return;
  }
  tbody.innerHTML = list
    .map(
      (n) => `
      <tr>
        <td><strong>${escapeHtml(n.title)}</strong></td>
        <td style="max-width:340px;white-space:pre-wrap;font-size:13px;">${escapeHtml(n.message)}</td>
        <td><span class="badge ${n.isActive ? 'badge-pass' : 'badge-fail'}">${n.isActive ? 'Active' : 'Hidden'}</span></td>
        <td style="font-size:12px;">${new Date(n.updatedAt || n.createdAt || Date.now()).toLocaleDateString('en-IN')}</td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-sm btn-ghost toggle-notice-btn" data-id="${n.id}" data-active="${n.isActive ? '1' : '0'}">${n.isActive ? 'Hide' : 'Show'}</button>
          <button type="button" class="btn btn-sm btn-primary edit-notice-btn" data-id="${n.id}">Edit</button>
          <button type="button" class="btn btn-sm btn-danger del-notice-btn" data-id="${n.id}">Delete</button>
        </td>
      </tr>
    `
    )
    .join('');
}

// --- Unified Dynamic Notifications Hub (All / General + Auto Sub-Tab for Every Institute) ---
let activeNoticeScope = 'ALL_HUB';

function resetDynNoticeForm() {
  const editEl = document.getElementById('editDynNoticeId');
  const form = document.getElementById('dynNoticeForm');
  const activeEl = document.getElementById('dynNoticeActive');
  const cancelBtn = document.getElementById('cancelDynNoticeEditBtn');
  if (editEl) editEl.value = '';
  if (form) form.reset();
  if (activeEl) activeEl.checked = true;
  if (cancelBtn) cancelBtn.style.display = 'none';
  const inst = cachedInstitutes.find((i) => i.id === activeNoticeScope);
  const saveBtn = document.getElementById('saveDynNoticeBtn');
  const heading = document.getElementById('dynNoticeFormHeading');
  if (inst && heading) heading.textContent = `📢 ${inst.name} — Dedicated Notice Panel`;
  if (inst && saveBtn) saveBtn.textContent = `Send to All ${inst.id} Students`;
}

function getNoticeCountsFor(scopeKey) {
  const list =
    scopeKey === 'ALL_HUB'
      ? cachedNotifications
      : cachedNotifications.filter((n) => String(n.instituteId || '').toUpperCase() === scopeKey);
  const active = list.filter((n) => Boolean(n.isActive)).length;
  return { total: list.length, active, hidden: list.length - active, list };
}

function renderNoticeHubUi() {
  if (activeNoticeScope !== 'ALL_HUB' && !cachedInstitutes.some((i) => i.id === activeNoticeScope)) {
    activeNoticeScope = 'ALL_HUB';
  }

  const totalBadge = document.getElementById('totalNoticesCountBadge');
  if (totalBadge) totalBadge.textContent = String(cachedNotifications.length);

  // 1. Tracker Summary Cards (All + every institute dynamically)
  const trackerGrid = document.getElementById('noticeTrackerGrid');
  if (trackerGrid) {
    const allStats = getNoticeCountsFor('ALL_HUB');
    const allCard = `
      <button type="button" class="notice-tracker-card ${activeNoticeScope === 'ALL_HUB' ? 'active' : ''}" data-scope="ALL_HUB">
        <div class="nt-card-title">🌐 All / General</div>
        <div class="nt-card-counts">
          <span class="badge badge-pass">Active: ${allStats.active}</span>
          <span class="badge badge-fail">Hidden: ${allStats.hidden}</span>
        </div>
        <div class="nt-card-total">Total: ${allStats.total}</div>
      </button>
    `;
    const instCards = cachedInstitutes
      .map((inst) => {
        const st = getNoticeCountsFor(inst.id);
        return `
          <button type="button" class="notice-tracker-card ${activeNoticeScope === inst.id ? 'active' : ''}" data-scope="${escapeHtml(inst.id)}">
            <div class="nt-card-title">📢 ${escapeHtml(inst.name)}</div>
            <div class="nt-card-counts">
              <span class="badge badge-pass">Active: ${st.active}</span>
              <span class="badge badge-fail">Hidden: ${st.hidden}</span>
            </div>
            <div class="nt-card-total">ID: ${escapeHtml(inst.id)} • Total: ${st.total}</div>
          </button>
        `;
      })
      .join('');
    trackerGrid.innerHTML = allCard + instCards;
  }

  // 2. Dynamic Sub-Tabs Bar
  const subTabs = document.getElementById('noticeSubTabs');
  if (subTabs) {
    const allCount = cachedNotifications.length;
    const allTab = `<button type="button" class="notice-subtab ${activeNoticeScope === 'ALL_HUB' ? 'active' : ''}" data-scope="ALL_HUB">🌐 All / General (${allCount})</button>`;
    const instTabs = cachedInstitutes
      .map((inst) => {
        const cnt = getNoticeCountsFor(inst.id).total;
        const accentCls =
          inst.id === 'SUMIT' ? 'accent-sumit' : inst.id === 'SAMARTH' ? 'accent-samarth' : 'accent-custom';
        return `<button type="button" class="notice-subtab ${accentCls} ${activeNoticeScope === inst.id ? 'active' : ''}" data-scope="${escapeHtml(inst.id)}">📢 ${escapeHtml(inst.name)} (${cnt})</button>`;
      })
      .join('');
    subTabs.innerHTML = allTab + instTabs;
  }

  // 3. Toggle General vs Dynamic Institute Panel
  const genPanel = document.getElementById('generalNoticePanel');
  const dynPanel = document.getElementById('dynamicInstNoticePanel');
  if (activeNoticeScope === 'ALL_HUB') {
    if (genPanel) genPanel.style.display = 'block';
    if (dynPanel) dynPanel.style.display = 'none';
  } else {
    if (genPanel) genPanel.style.display = 'none';
    if (dynPanel) dynPanel.style.display = 'block';
    const inst = cachedInstitutes.find((i) => i.id === activeNoticeScope);
    if (inst) {
      const card = document.getElementById('dynNoticeCard');
      const header = document.getElementById('dynNoticeHeader');
      const badge = document.getElementById('dynNoticeOnlyBadge');
      const sub = document.getElementById('dynNoticeSub');
      const msgLabel = document.getElementById('dynNoticeMsgLabel');
      const actLabel = document.getElementById('dynNoticeActiveLabel');
      const privacyNote = document.getElementById('dynNoticePrivacyNote');
      const isSumit = inst.id === 'SUMIT';
      if (card) card.className = `portlet inst-notice-panel ${isSumit ? 'inst-notice-panel-sumit' : 'inst-notice-panel-samarth'}`;
      if (header) header.className = `inst-notice-header ${isSumit ? 'inst-notice-header-sumit' : 'inst-notice-header-samarth'}`;
      if (badge) {
        badge.className = `badge ${isSumit ? 'inst-only-badge-sumit' : 'inst-only-badge-samarth'}`;
        badge.textContent = `${inst.id} STUDENTS ONLY`;
      }
      if (sub) {
        sub.innerHTML = `${escapeHtml(inst.address)} • Yahan se bheja gaya notice <strong>sirf ${escapeHtml(inst.name)}</strong> ke sabhi students ki ID par ek sath dikhega.`;
      }
      if (msgLabel) msgLabel.textContent = `Message (Sirf ${inst.id} students ke liye)`;
      if (actLabel) actLabel.textContent = `Show on ${inst.id} Student Login (Active)`;
      if (privacyNote) {
        privacyNote.innerHTML = `<strong>Privacy Guarantee:</strong> Is panel se publish kiye gaye notices <strong>sirf ${escapeHtml(inst.name)} (${escapeHtml(inst.id)})</strong> ke students ko dikhenge — kisi dusre institute ke students ko nahi dikhenge.`;
      }
      const editVal = document.getElementById('editDynNoticeId')?.value;
      if (!editVal) {
        document.getElementById('dynNoticeFormHeading').textContent = `📢 ${inst.name} — Dedicated Notice Panel`;
        document.getElementById('saveDynNoticeBtn').textContent = `Send to All ${inst.id} Students`;
      }
      const list = getNoticeCountsFor(inst.id).list;
      renderDedicatedNoticeRows(
        'dynNoticesBody',
        list,
        `Abhi ${inst.name} ke liye koi alag notification nahi hai.`
      );
    }
  }

  // 4. General Table (all notices across every institute)
  const tbody = document.getElementById('noticesTableBody');
  if (tbody) {
    if (cachedNotifications.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--muted);">Abhi koi class notification nahi hai.</td></tr>';
    } else {
      tbody.innerHTML = cachedNotifications
        .map(
          (n) => `
          <tr>
            <td><span class="badge badge-info">${escapeHtml(n.instituteId)}</span></td>
            <td><strong>${escapeHtml(n.title)}</strong></td>
            <td style="max-width:260px;white-space:pre-wrap;font-size:13px;">${escapeHtml(n.message)}</td>
            <td><span class="badge ${n.isActive ? 'badge-pass' : 'badge-fail'}">${n.isActive ? 'Active' : 'Hidden'}</span></td>
            <td style="font-size:12px;">${new Date(n.updatedAt || n.createdAt || Date.now()).toLocaleDateString('en-IN')}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-sm btn-ghost toggle-notice-btn" data-id="${n.id}" data-active="${n.isActive ? '1' : '0'}">${n.isActive ? 'Hide' : 'Show'}</button>
              <button type="button" class="btn btn-sm btn-primary edit-notice-btn" data-id="${n.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger del-notice-btn" data-id="${n.id}">Delete</button>
            </td>
          </tr>
        `
        )
        .join('');
    }
  }
}

function selectNoticeScope(scope) {
  activeNoticeScope = scope || 'ALL_HUB';
  resetDynNoticeForm();
  renderNoticeHubUi();
}

document.getElementById('noticeSubTabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.notice-subtab');
  if (btn) selectNoticeScope(btn.dataset.scope);
});

document.getElementById('noticeTrackerGrid')?.addEventListener('click', (e) => {
  const card = e.target.closest('.notice-tracker-card');
  if (card) selectNoticeScope(card.dataset.scope);
});

async function loadNotifications() {
  try {
    const data = await apiJson('/api/admin/notifications');
    cachedNotifications = data.notifications || [];
    renderNoticeHubUi();
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.getElementById('cancelDynNoticeEditBtn')?.addEventListener('click', resetDynNoticeForm);

document.getElementById('dynNoticeForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (activeNoticeScope === 'ALL_HUB') return;
  const editId = document.getElementById('editDynNoticeId').value;
  const inst = cachedInstitutes.find((i) => i.id === activeNoticeScope);
  const label = inst ? inst.name : activeNoticeScope;
  const payload = {
    instituteId: activeNoticeScope,
    title: document.getElementById('dynNoticeTitle').value.trim(),
    message: document.getElementById('dynNoticeMessage').value.trim(),
    isActive: document.getElementById('dynNoticeActive').checked
  };
  try {
    if (editId) {
      await apiJson(`/api/admin/notifications/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      showAlert(`${label} notification updated!`);
    } else {
      await apiJson('/api/admin/notifications', { method: 'POST', body: JSON.stringify(payload) });
      showAlert(`Notification published! Sirf ${label} ke sabhi students ko dikhega.`);
    }
    resetDynNoticeForm();
    await loadNotifications();
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('dynNoticesBody')?.addEventListener('click', async (e) => {
  const toggleBtn = e.target.closest('.toggle-notice-btn');
  if (toggleBtn) {
    try {
      await apiJson(`/api/admin/notifications/${Number(toggleBtn.dataset.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: toggleBtn.dataset.active !== '1' })
      });
      await loadNotifications();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }
  const editBtn = e.target.closest('.edit-notice-btn');
  if (editBtn) {
    const n = cachedNotifications.find((item) => item.id === Number(editBtn.dataset.id));
    if (!n) return;
    document.getElementById('editDynNoticeId').value = String(n.id);
    document.getElementById('dynNoticeTitle').value = n.title;
    document.getElementById('dynNoticeMessage').value = n.message;
    document.getElementById('dynNoticeActive').checked = Boolean(n.isActive);
    document.getElementById('dynNoticeFormHeading').textContent = `Edit ${n.instituteId} Notification #${n.id}`;
    document.getElementById('saveDynNoticeBtn').textContent = 'Update Notice';
    document.getElementById('cancelDynNoticeEditBtn').style.display = 'inline-flex';
    document.getElementById('dynNoticeForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const delBtn = e.target.closest('.del-notice-btn');
  if (delBtn) {
    try {
      await apiJson(`/api/admin/notifications/${Number(delBtn.dataset.id)}`, { method: 'DELETE' });
      showAlert('Notification deleted.');
      await loadNotifications();
    } catch (err) {
      showAlert(err.message, 'error');
    }
  }
});

function resetNoticeForm() {
  document.getElementById('editNoticeId').value = '';
  document.getElementById('noticeForm').reset();
  document.getElementById('noticeInstitute').value = 'ALL';
  document.getElementById('noticeActive').checked = true;
  document.getElementById('noticeFormHeading').textContent = '📢 Add Class Notification (Student Login par dikhega)';
  document.getElementById('saveNoticeBtn').textContent = 'Publish Notice';
  document.getElementById('cancelNoticeEditBtn').style.display = 'none';
}

document.getElementById('cancelNoticeEditBtn').addEventListener('click', resetNoticeForm);

document.getElementById('noticeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('editNoticeId').value;
  const payload = {
    instituteId: document.getElementById('noticeInstitute').value,
    title: document.getElementById('noticeTitle').value.trim(),
    message: document.getElementById('noticeMessage').value.trim(),
    isActive: document.getElementById('noticeActive').checked
  };
  try {
    if (editId) {
      await apiJson(`/api/admin/notifications/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      showAlert('Notification updated!');
    } else {
      await apiJson('/api/admin/notifications', { method: 'POST', body: JSON.stringify(payload) });
      showAlert('Class Notification published! Students ko login karte hi dikhega.');
    }
    resetNoticeForm();
    await loadNotifications();
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('noticesTableBody').addEventListener('click', async (e) => {
  const toggleBtn = e.target.closest('.toggle-notice-btn');
  if (toggleBtn) {
    try {
      await apiJson(`/api/admin/notifications/${Number(toggleBtn.dataset.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: toggleBtn.dataset.active !== '1' })
      });
      await loadNotifications();
    } catch (err) {
      showAlert(err.message, 'error');
    }
    return;
  }
  const editBtn = e.target.closest('.edit-notice-btn');
  if (editBtn) {
    const n = cachedNotifications.find((item) => item.id === Number(editBtn.dataset.id));
    if (!n) return;
    document.getElementById('editNoticeId').value = String(n.id);
    document.getElementById('noticeInstitute').value = n.instituteId;
    document.getElementById('noticeTitle').value = n.title;
    document.getElementById('noticeMessage').value = n.message;
    document.getElementById('noticeActive').checked = Boolean(n.isActive);
    document.getElementById('noticeFormHeading').textContent = `Edit Notification #${n.id}`;
    document.getElementById('saveNoticeBtn').textContent = 'Update Notice';
    document.getElementById('cancelNoticeEditBtn').style.display = 'inline-flex';
    return;
  }
  const delBtn = e.target.closest('.del-notice-btn');
  if (delBtn) {
    try {
      await apiJson(`/api/admin/notifications/${Number(delBtn.dataset.id)}`, { method: 'DELETE' });
      showAlert('Notification deleted.');
      await loadNotifications();
    } catch (err) {
      showAlert(err.message, 'error');
    }
  }
});

// --- Results (Search, Filter, Single Delete & Bulk Delete with Confirmation) ---
let cachedResults = [];
const selectedResultIds = new Set();
let pendingDeleteResultIds = [];

function updateResultSelectionUi() {
  const validIds = new Set(cachedResults.map((r) => r.id));
  for (const id of Array.from(selectedResultIds)) {
    if (!validIds.has(id)) selectedResultIds.delete(id);
  }
  const count = selectedResultIds.size;
  const selBadge = document.getElementById('selectedResultsBadge');
  const totBadge = document.getElementById('totalResultsBadge');
  const bulkBtn = document.getElementById('bulkDeleteResultsBtn');
  const selAllCb = document.getElementById('selectAllResultsCb');
  if (selBadge) selBadge.textContent = `Selected: ${count}`;
  if (totBadge) totBadge.textContent = `Showing: ${cachedResults.length} results`;
  if (bulkBtn) {
    bulkBtn.disabled = count === 0;
    bulkBtn.textContent = `🗑 Bulk Delete (${count})`;
  }
  if (selAllCb) {
    selAllCb.disabled = cachedResults.length === 0;
    selAllCb.checked = cachedResults.length > 0 && count === cachedResults.length;
    selAllCb.indeterminate = count > 0 && count < cachedResults.length;
  }
}

async function loadResults() {
  try {
    const params = new URLSearchParams();
    const q = (document.getElementById('filterResultsQuery')?.value || '').trim();
    const passageId = (document.getElementById('filterResultsPassageId')?.value || '').trim();
    const inst = document.getElementById('filterResultsInst')?.value || '';
    const lang = document.getElementById('filterResultsLang')?.value || '';
    const speed = document.getElementById('filterResultsSpeed')?.value || '';
    const fromDate = document.getElementById('filterResultsFromDate')?.value || '';
    const toDate = document.getElementById('filterResultsToDate')?.value || '';
    if (q) params.set('q', q);
    if (passageId) params.set('passageId', passageId);
    if (inst) params.set('instituteId', inst);
    if (lang) params.set('language', lang);
    if (speed) params.set('speed', speed);
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);

    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await apiJson(`/api/admin/attempts${qs}`);
    cachedResults = data.attempts || [];
    selectedResultIds.clear();
    updateResultSelectionUi();

    const tbody = document.getElementById('resultsTableBody');
    if (cachedResults.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;color:var(--muted);">No test attempts match this filter.</td></tr>';
      return;
    }
    tbody.innerHTML = cachedResults
      .map(
        (r) => `
        <tr>
          <td><input type="checkbox" class="result-row-cb" data-id="${r.id}" aria-label="Select result ${r.id}" /></td>
          <td><span class="badge badge-info">${escapeHtml(r.institute)}</span></td>
          <td><strong>${escapeHtml(r.studentName)}</strong> ${r.studentId ? `<small style="color:var(--muted)">(${escapeHtml(r.studentId)})</small>` : ''}</td>
          <td style="white-space:nowrap;">${r.passageId ? `<span class="badge badge-info" title="Passage ID">#${escapeHtml(String(r.passageId))}</span>` : '<span style="color:var(--muted);">—</span>'}</td>
          <td>${escapeHtml(r.passageTitle)}</td>
          <td>${escapeHtml(LANGUAGE_LABELS[r.language] || r.language)} ${r.speed} WPM</td>
          <td><strong>${r.marks}</strong> / ${r.totalMarks}</td>
          <td>${r.netWpm} WPM</td>
          <td><span class="badge ${r.resultLabel === 'PASS' ? 'badge-pass' : 'badge-fail'}">${r.resultLabel}</span></td>
          <td style="font-size:12px;">${new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</td>
          <td style="white-space:nowrap;">
            <a class="btn btn-sm btn-ghost" href="result.html?id=${r.id}" target="_blank">Open</a>
            <button type="button" class="btn btn-sm btn-danger del-result-btn" data-id="${r.id}">Delete</button>
          </td>
        </tr>
      `
      )
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

function openDeleteResultsConfirm(ids) {
  const cleanIds = Array.from(new Set(ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)));
  if (cleanIds.length === 0) return;
  pendingDeleteResultIds = cleanIds;
  const idSet = new Set(cleanIds);
  const chosen = cachedResults.filter((r) => idSet.has(r.id));
  const titleEl = document.getElementById('delResultsModalTitle');
  const bodyEl = document.getElementById('delResultsModalBody');
  const confirmBtn = document.getElementById('confirmDeleteResultsBtn');

  if (cleanIds.length === 1 && chosen[0]) {
    const r = chosen[0];
    titleEl.textContent = 'Confirm Delete Result';
    bodyEl.innerHTML =
      `<p style="margin-top:0;">Kya aap is student result ko permanently delete karna chahte hain?</p>` +
      `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:10px 12px;font-size:13px;">` +
      `<strong>${escapeHtml(r.studentName)}</strong>${r.studentId ? ` (${escapeHtml(r.studentId)})` : ''}<br />` +
      `Passage: ${r.passageId ? `<strong>#${r.passageId}</strong> — ` : ''}${escapeHtml(r.passageTitle)}<br />` +
      `Marks: <strong>${r.marks}/${r.totalMarks}</strong> (${escapeHtml(r.resultLabel)}) &nbsp;|&nbsp; ${escapeHtml(LANGUAGE_LABELS[r.language] || r.language)} ${r.speed} WPM` +
      `</div>`;
    confirmBtn.textContent = 'Confirm Delete (1)';
  } else {
    titleEl.textContent = `Confirm Bulk Delete (${cleanIds.length} Results)`;
    const preview = chosen
      .slice(0, 6)
      .map(
        (r) =>
          `<li><strong>${escapeHtml(r.studentName)}</strong>${r.studentId ? ` (${escapeHtml(r.studentId)})` : ''} — ${escapeHtml(r.passageTitle)} (${r.marks}/${r.totalMarks})</li>`
      )
      .join('');
    const more = chosen.length > 6 ? `<div style="font-size:12px;color:var(--muted);margin-top:4px;">...aur ${chosen.length - 6} aur results.</div>` : '';
    bodyEl.innerHTML =
      `<p style="margin-top:0;"><strong>${cleanIds.length} रिजल्ट (results)</strong> permanently delete hone wale hain. Kya aap confirm karte hain?</p>` +
      `<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:10px 12px;font-size:12px;">` +
      `<ul style="margin:0;padding-left:18px;">${preview}</ul>${more}` +
      `</div>` +
      `<p style="margin-bottom:0;font-size:12px;color:#b42318;">Dhyan dein: Delete hone ke baad ye results wapas recover nahi honge. Sirf chune hue results hi delete honge.</p>`;
    confirmBtn.textContent = `Confirm Delete (${cleanIds.length})`;
  }
  document.getElementById('deleteResultsConfirmModal').classList.remove('hidden');
}

function closeDeleteResultsConfirm() {
  pendingDeleteResultIds = [];
  document.getElementById('deleteResultsConfirmModal').classList.add('hidden');
}

document.getElementById('resultsTableBody')?.addEventListener('change', (e) => {
  const cb = e.target.closest('.result-row-cb');
  if (!cb) return;
  const id = Number(cb.dataset.id);
  if (cb.checked) selectedResultIds.add(id);
  else selectedResultIds.delete(id);
  updateResultSelectionUi();
});

document.getElementById('resultsTableBody')?.addEventListener('click', (e) => {
  const delBtn = e.target.closest('.del-result-btn');
  if (!delBtn) return;
  openDeleteResultsConfirm([Number(delBtn.dataset.id)]);
});

document.getElementById('selectAllResultsCb')?.addEventListener('change', (e) => {
  const checked = e.target.checked;
  selectedResultIds.clear();
  document.querySelectorAll('.result-row-cb').forEach((cb) => {
    cb.checked = checked;
    if (checked) selectedResultIds.add(Number(cb.dataset.id));
  });
  updateResultSelectionUi();
});

document.getElementById('bulkDeleteResultsBtn')?.addEventListener('click', () => {
  if (selectedResultIds.size === 0) return;
  openDeleteResultsConfirm(Array.from(selectedResultIds));
});

document.getElementById('cancelDeleteResultsBtn')?.addEventListener('click', closeDeleteResultsConfirm);
document.getElementById('closeDelResultsModalBtn')?.addEventListener('click', closeDeleteResultsConfirm);

document.getElementById('confirmDeleteResultsBtn')?.addEventListener('click', async () => {
  if (pendingDeleteResultIds.length === 0) return;
  const ids = [...pendingDeleteResultIds];
  const btn = document.getElementById('confirmDeleteResultsBtn');
  btn.disabled = true;
  try {
    if (ids.length === 1) {
      await apiJson(`/api/admin/attempts/${ids[0]}`, { method: 'DELETE' });
      showAlert('1 student result deleted successfully.');
    } else {
      const res = await apiJson('/api/admin/attempts/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids })
      });
      showAlert(`${res.deletedCount ?? ids.length} student results deleted successfully.`);
    }
    closeDeleteResultsConfirm();
    await loadResults();
  } catch (err) {
    showAlert(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
});

['filterResultsQuery', 'filterResultsPassageId', 'filterResultsInst', 'filterResultsLang', 'filterResultsSpeed', 'filterResultsFromDate', 'filterResultsToDate'].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener(id === 'filterResultsQuery' || id === 'filterResultsPassageId' ? 'input' : 'change', loadResults);
});

document.getElementById('refreshResultsBtn').addEventListener('click', loadResults);
document.getElementById('clearResultsFiltersBtn')?.addEventListener('click', () => {
  document.getElementById('filterResultsQuery').value = '';
  const pidEl = document.getElementById('filterResultsPassageId');
  if (pidEl) pidEl.value = '';
  document.getElementById('filterResultsInst').value = '';
  document.getElementById('filterResultsLang').value = '';
  document.getElementById('filterResultsSpeed').value = '';
  document.getElementById('filterResultsFromDate').value = '';
  document.getElementById('filterResultsToDate').value = '';
  loadResults();
});

// --- Student Login & Time Management (Single PC Lock + Force Logout) ---
let cachedLoginTimeRows = [];

function fmtSecondsCompact(sec) {
  if (sec === null || sec === undefined) return 'Unlimited';
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function fmtIstTimeOnly(isoStr) {
  if (!isoStr) return '—';
  const ms = Date.parse(isoStr);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true
  });
}

function fmtIstDateOnly(isoStr, fallbackDate = '') {
  if (isoStr) {
    const ms = Date.parse(isoStr);
    if (Number.isFinite(ms)) {
      return new Date(ms).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });
    }
  }
  return fallbackDate || '—';
}

function renderLoginTimeTable() {
  const tbody = document.getElementById('loginTimeTableBody');
  if (!tbody) return;
  const q = (document.getElementById('ltSearchInput')?.value || '').trim().toLowerCase();
  const inst = document.getElementById('ltInstFilter')?.value || '';
  const st = document.getElementById('ltStatusFilter')?.value || '';

  const filtered = cachedLoginTimeRows.filter((r) => {
    if (inst && String(r.instituteId).toUpperCase() !== inst) return false;
    if (st) {
      if (st === 'LOGGED_IN' && !r.isLoggedIn) return false;
      else if (st === 'TIME_EXPIRED' && !r.limitReached) return false;
      else if (st === 'AVAILABLE' && (r.isLoggedIn || r.limitReached || !r.isActive)) return false;
      else if (st === 'UNLIMITED' && r.dailyAccessMinutes !== 0) return false;
      else if (st === 'BLOCKED' && r.isActive) return false;
    }
    if (q) {
      const hay = [
        r.fullName,
        r.studentId,
        r.activeSession?.ipAddress,
        r.activeSession?.deviceInfo,
        r.lastSession?.ipAddress,
        r.lastSession?.deviceInfo
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="12" style="text-align:center;color:var(--muted);">No matching student sessions found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((r) => {
      const sess = r.activeSession || r.lastSession || null;
      const loginDate = sess ? fmtIstDateOnly(sess.loginAt, sess.loginDate) : '—';
      const loginTime = sess?.loginAt ? fmtIstTimeOnly(sess.loginAt) : '—';
      const logoutTime = r.isLoggedIn ? '<span class="badge badge-pass">Active Now</span>' : sess?.logoutAt ? fmtIstTimeOnly(sess.logoutAt) : '—';
      const device = sess?.deviceInfo || '—';
      const ip = sess?.ipAddress || '—';
      const allowedTxt = r.dailyAccessMinutes > 0 ? `${Math.floor(r.dailyAccessMinutes / 60) > 0 ? `${Math.floor(r.dailyAccessMinutes / 60)}h ` : ''}${r.dailyAccessMinutes % 60 > 0 ? `${r.dailyAccessMinutes % 60}m` : ''}`.trim() : 'Full Day';
      const usedTxt = fmtSecondsCompact(r.dailyUsedSeconds);
      const remTxt = r.dailyAccessMinutes > 0 ? fmtSecondsCompact(r.remainingSeconds) : 'Unlimited';

      let statusBadge = '<span class="badge badge-info">Offline</span>';
      if (!r.isActive) statusBadge = '<span class="badge badge-fail">Blocked</span>';
      else if (r.isLoggedIn) statusBadge = '<span class="badge badge-pass">Logged In</span>';

      let dailyBadge = '<span class="badge badge-info">Available</span>';
      if (!r.isActive) dailyBadge = '<span class="badge badge-fail">Blocked</span>';
      else if (r.limitReached) dailyBadge = '<span class="badge badge-fail">Expired (Locked till tomorrow)</span>';
      else if (r.dailyAccessMinutes === 0) dailyBadge = '<span class="badge badge-pass">Unlimited</span>';
      else if (r.isLoggedIn) dailyBadge = '<span class="badge badge-pass">Active</span>';

      return `
        <tr>
          <td><strong>${escapeHtml(r.fullName)}</strong><br /><small style="color:var(--muted)">${escapeHtml(r.studentId)} (${escapeHtml(r.instituteId)})</small></td>
          <td>${statusBadge}</td>
          <td style="white-space:nowrap;">${escapeHtml(loginDate)}</td>
          <td style="white-space:nowrap;">${escapeHtml(loginTime)}</td>
          <td style="white-space:nowrap;">${logoutTime}</td>
          <td style="font-size:12px;">${escapeHtml(device)}</td>
          <td style="font-size:12px;font-family:monospace;">${escapeHtml(ip)}</td>
          <td style="white-space:nowrap;"><strong>${escapeHtml(allowedTxt)}</strong></td>
          <td style="white-space:nowrap;">${escapeHtml(usedTxt)}</td>
          <td style="white-space:nowrap;"><strong>${escapeHtml(remTxt)}</strong></td>
          <td>${dailyBadge}</td>
          <td style="white-space:nowrap;">
            ${r.isLoggedIn ? `<button type="button" class="btn btn-sm btn-danger lt-force-logout-btn" data-sid="${escapeHtml(r.studentId)}">Force Logout</button>` : ''}
            <button type="button" class="btn btn-sm btn-primary lt-edit-time-btn" data-dbid="${r.id}" data-sid="${escapeHtml(r.studentId)}" data-mins="${r.dailyAccessMinutes}">Time</button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function loadLoginTimeTab() {
  try {
    const data = await apiJson('/api/admin/sessions');
    cachedLoginTimeRows = data.students || [];
    const sum = data.summary || {};
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v ?? 0);
    };
    setTxt('ltTotalStudents', sum.totalStudents);
    setTxt('ltActiveNow', sum.activeNow);
    setTxt('ltExpiredToday', sum.expiredToday);
    setTxt('ltUnlimitedCount', sum.unlimitedCount);
    const clockEl = document.getElementById('ltServerClockBadge');
    if (clockEl && data.serverTimeIso) {
      clockEl.textContent = `Server IST: ${fmtIstDateOnly(data.serverTimeIso, data.serverDateIst)} ${fmtIstTimeOnly(data.serverTimeIso)}`;
    }
    renderLoginTimeTable();
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.getElementById('refreshLoginTimeBtn')?.addEventListener('click', loadLoginTimeTab);
['ltSearchInput', 'ltInstFilter', 'ltStatusFilter'].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener(id === 'ltSearchInput' ? 'input' : 'change', renderLoginTimeTable);
});

document.getElementById('loginTimeTableBody')?.addEventListener('click', async (e) => {
  const forceBtn = e.target.closest('.lt-force-logout-btn');
  if (forceBtn) {
    const sid = forceBtn.dataset.sid;
    forceBtn.disabled = true;
    try {
      await apiJson('/api/admin/sessions/force-logout', {
        method: 'POST',
        body: JSON.stringify({ studentId: sid })
      });
      showAlert(`Student ${sid} has been force logged out. Ab woh dusre PC par login kar sakte hain.`);
      await Promise.all([loadLoginTimeTab(), loadStudents()]);
    } catch (err) {
      showAlert(err.message, 'error');
      forceBtn.disabled = false;
    }
    return;
  }

  const timeBtn = e.target.closest('.lt-edit-time-btn');
  if (timeBtn) {
    document.getElementById('quickTimeStudentDbId').value = timeBtn.dataset.dbid || '';
    document.getElementById('quickTimeModalTitle').textContent = `Daily Login Time — ${timeBtn.dataset.sid}`;
    const sel = document.getElementById('quickTimeMinutesSelect');
    const mins = String(timeBtn.dataset.mins || '0');
    sel.value = Array.from(sel.options).some((o) => o.value === mins) ? mins : '0';
    document.getElementById('quickTimeResetCb').checked = false;
    document.getElementById('quickTimeModal').classList.remove('hidden');
  }
});

function closeQuickTimeModal() {
  document.getElementById('quickTimeModal')?.classList.add('hidden');
}
document.getElementById('closeQuickTimeModalBtn')?.addEventListener('click', closeQuickTimeModal);
document.getElementById('cancelQuickTimeBtn')?.addEventListener('click', closeQuickTimeModal);

document.getElementById('quickTimeForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const dbId = document.getElementById('quickTimeStudentDbId').value;
  if (!dbId) return;
  try {
    await apiJson(`/api/admin/students/${dbId}`, {
      method: 'PUT',
      body: JSON.stringify({
        dailyAccessMinutes: Number(document.getElementById('quickTimeMinutesSelect').value || 0),
        resetDailyUsage: document.getElementById('quickTimeResetCb').checked
      })
    });
    showAlert('Daily login time updated successfully.');
    closeQuickTimeModal();
    await Promise.all([loadLoginTimeTab(), loadStudents()]);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// --- Change Admin Password ---
document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await apiJson('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('curPwd').value,
        newUsername: document.getElementById('newAdminUser').value.trim(),
        newPassword: document.getElementById('newPwd').value
      })
    });
    document.getElementById('passwordForm').reset();
    document.getElementById('currentAdminUserLabel').textContent = res.username || 'admin';
    showAlert(`Admin password updated! User ID: "${res.username}"`);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

checkAuth();
