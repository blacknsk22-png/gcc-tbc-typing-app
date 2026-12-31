import { LANGUAGE_LABELS, SUBJECT_OPTIONS, formatSubjectLabel, escapeHtml, apiJson } from './common.js?v=12';

const loginView = document.getElementById('loginView');
const dashboardView = document.getElementById('dashboardView');
const logoutBtn = document.getElementById('logoutBtn');
const loginError = document.getElementById('loginError');
const loginSuccess = document.getElementById('loginSuccess');
const adminAlert = document.getElementById('adminAlert');

let cachedPassages = [];
let cachedStudents = [];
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

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach((pane) => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
  if (tabId === 'resultsTab') loadResults();
  if (tabId === 'institutesTab') loadInstitutes();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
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
    dashboardView.style.display = 'block';
    logoutBtn.style.display = 'inline-flex';
    document.getElementById('currentAdminUserLabel').textContent = me.username || 'admin';
    await Promise.all([loadPortalStatus(), loadCloudStatus(), loadStudents(), loadPassages()]);
  } catch {
    loginView.style.display = 'block';
    dashboardView.style.display = 'none';
    logoutBtn.style.display = 'none';
  }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.style.display = 'none';
  loginSuccess.style.display = 'none';
  try {
    await apiJson('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        username: document.getElementById('loginUsername').value.trim(),
        password: document.getElementById('loginPassword').value
      })
    });
    await checkAuth();
  } catch (err) {
    loginError.textContent = err.message;
    loginError.style.display = 'block';
  }
});

logoutBtn.addEventListener('click', async () => {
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

async function loadStudents() {
  const q = document.getElementById('filterStuQuery').value.trim();
  const instituteId = document.getElementById('filterStuInst').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (instituteId) params.set('instituteId', instituteId);

  const data = await apiJson(`/api/admin/students?${params.toString()}`);
  cachedStudents = data.students || [];
  document.getElementById('studentCountBadge').textContent = String(cachedStudents.length);

  const tbody = document.getElementById('studentsTableBody');
  if (cachedStudents.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No students found.</td></tr>';
    return;
  }

  tbody.innerHTML = cachedStudents
    .map(
      (s) => `
      <tr>
        <td><strong>${escapeHtml(s.studentId)}</strong></td>
        <td>${escapeHtml(s.fullName)}</td>
        <td><span class="badge badge-info">${escapeHtml(s.instituteId)}</span></td>
        <td>
          <div class="subject-badges-row" style="margin-top:0;">
            ${(s.subjects || [])
              .map((code) => `<span class="badge badge-info" style="font-size:11px;">${escapeHtml(formatSubjectLabel(code))}</span>`)
              .join('')}
          </div>
        </td>
        <td>${formatDailyLimitCell(s)}</td>
        <td>
          <span class="badge ${s.isActive ? 'badge-pass' : 'badge-fail'}">
            ${s.isActive ? 'Active' : 'Blocked'}
          </span>
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-sm ${s.isActive ? 'btn-ghost' : 'btn-success'} toggle-stu-btn" data-id="${s.id}" data-active="${s.isActive ? '1' : '0'}">
            ${s.isActive ? 'Block' : 'Unblock'}
          </button>
          ${Number(s.dailyUsedSeconds) > 0 && Number(s.dailyAccessMinutes) > 0 ? `<button type="button" class="btn btn-sm btn-ghost reset-time-btn" data-id="${s.id}" title="Aaj ka time reset karein">↻ Reset Time</button>` : ''}
          <button type="button" class="btn btn-sm btn-primary edit-stu-btn" data-id="${s.id}">Edit</button>
          <button type="button" class="btn btn-sm btn-danger del-stu-btn" data-id="${s.id}">Delete</button>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('filterStuQuery').addEventListener('input', loadStudents);
document.getElementById('filterStuInst').addEventListener('change', loadStudents);

function resetStudentForm() {
  document.getElementById('editStudentDbId').value = '';
  document.getElementById('studentForm').reset();
  document.getElementById('stuId').disabled = false;
  document.getElementById('stuDailyMinutes').value = '0';
  document.getElementById('stuActive').checked = true;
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
    subjects,
    isActive: document.getElementById('stuActive').checked
  };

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

// --- Institutes & Photo Upload ---
function compressImageToDataUrl(file, maxDim = 240) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function loadInstitutes() {
  const data = await apiJson('/api/admin/institutes');
  const grid = document.getElementById('institutesEditorGrid');
  grid.innerHTML = (data.institutes || [])
    .map(
      (inst) => `
      <div class="portlet" style="padding:16px;" data-inst-card="${escapeHtml(inst.id)}">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
          <img id="preview-${escapeHtml(inst.id)}" class="institute-avatar" src="${escapeHtml(inst.photoData)}" alt="${escapeHtml(inst.name)}" />
          <div>
            <strong>${escapeHtml(inst.id)}</strong>
            <div style="font-size:12px;color:var(--muted);">Upload custom Photo / Logo</div>
          </div>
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
        <button type="button" class="btn btn-primary save-inst-btn" data-inst="${escapeHtml(inst.id)}">Save ${escapeHtml(inst.id)} Details</button>
      </div>
    `
    )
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
    await loadCloudStatus();
    showAlert(`${instId} Institute details & photo updated!`);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// --- Passages CRUD ---
async function loadPassages() {
  const q = document.getElementById('filterQuery').value.trim();
  const language = document.getElementById('filterLang').value;
  const speed = document.getElementById('filterSpeed').value;
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (language) params.set('language', language);
  if (speed) params.set('speed', speed);

  const data = await apiJson(`/api/admin/passages?${params.toString()}`);
  cachedPassages = data.passages || [];
  document.getElementById('passageCountBadge').textContent = String(cachedPassages.length);

  const tbody = document.getElementById('passagesTableBody');
  if (cachedPassages.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No passages found.</td></tr>';
    return;
  }

  tbody.innerHTML = cachedPassages
    .map(
      (p) => `
      <tr>
        <td>#${p.id}</td>
        <td><strong>${escapeHtml(p.title)}</strong></td>
        <td>${escapeHtml(LANGUAGE_LABELS[p.language] || p.language)}</td>
        <td>${p.speed} WPM</td>
        <td>${p.wordCount}</td>
        <td>
          <span class="badge ${p.isActive ? 'badge-pass' : 'badge-fail'}">
            ${p.isActive ? 'Active' : 'Hidden'}
          </span>
        </td>
        <td style="white-space:nowrap;">
          <a class="btn btn-sm btn-ghost" href="/${p.language}/yes/${p.speed}/?passageId=${p.id}" target="_blank">Test</a>
          <button type="button" class="btn btn-sm btn-primary edit-btn" data-id="${p.id}">Edit</button>
          <button type="button" class="btn btn-sm btn-danger delete-btn" data-id="${p.id}">Delete</button>
        </td>
      </tr>
    `
    )
    .join('');
}

document.getElementById('filterQuery').addEventListener('input', loadPassages);
document.getElementById('filterLang').addEventListener('change', loadPassages);
document.getElementById('filterSpeed').addEventListener('change', loadPassages);

document.getElementById('passagesTableBody').addEventListener('click', async (e) => {
  const editBtn = e.target.closest('.edit-btn');
  if (editBtn) {
    const p = cachedPassages.find((item) => item.id === Number(editBtn.dataset.id));
    if (!p) return;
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

function resetPassageForm() {
  document.getElementById('editPassageId').value = '';
  document.getElementById('passageForm').reset();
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

document.getElementById('pContent').addEventListener('input', updateWordPreview);
document.getElementById('cancelEditBtn').addEventListener('click', () => {
  resetPassageForm();
  switchTab('passagesTab');
});

document.getElementById('passageForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('editPassageId').value;
  const payload = {
    title: document.getElementById('pTitle').value.trim(),
    language: document.getElementById('pLang').value,
    speed: Number(document.getElementById('pSpeed').value),
    content: document.getElementById('pContent').value,
    isActive: document.getElementById('pActive').checked
  };

  try {
    if (editId) {
      await apiJson(`/api/admin/passages/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      showAlert('Passage updated successfully!');
    } else {
      await apiJson('/api/admin/passages', { method: 'POST', body: JSON.stringify(payload) });
      showAlert('New passage added successfully!');
    }
    resetPassageForm();
    await Promise.all([loadPassages(), loadCloudStatus()]);
    switchTab('passagesTab');
  } catch (err) {
    showAlert(err.message, 'error');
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
    switchTab('passagesTab');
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

// --- Results ---
async function loadResults() {
  try {
    const inst = document.getElementById('filterResultsInst').value;
    const qs = inst ? `?instituteId=${encodeURIComponent(inst)}` : '';
    const data = await apiJson(`/api/admin/attempts${qs}`);
    const tbody = document.getElementById('resultsTableBody');
    const rows = data.attempts || [];
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted);">No test attempts recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td><span class="badge badge-info">${escapeHtml(r.institute)}</span></td>
          <td><strong>${escapeHtml(r.studentName)}</strong> ${r.studentId ? `<small style="color:var(--muted)">(${escapeHtml(r.studentId)})</small>` : ''}</td>
          <td>${escapeHtml(r.passageTitle)}</td>
          <td>${escapeHtml(LANGUAGE_LABELS[r.language] || r.language)} ${r.speed} WPM</td>
          <td><strong>${r.marks}</strong> / ${r.totalMarks}</td>
          <td>${r.netWpm} WPM</td>
          <td><span class="badge ${r.resultLabel === 'PASS' ? 'badge-pass' : 'badge-fail'}">${r.resultLabel}</span></td>
          <td>${new Date(r.createdAt).toLocaleString()}</td>
          <td><a class="btn btn-sm btn-ghost" href="/result/?id=${r.id}" target="_blank">Open</a></td>
        </tr>
      `
      )
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.getElementById('refreshResultsBtn').addEventListener('click', loadResults);
document.getElementById('filterResultsInst').addEventListener('change', loadResults);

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
