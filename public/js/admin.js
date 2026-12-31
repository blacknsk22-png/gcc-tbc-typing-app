import { LANGUAGE_LABELS, escapeHtml, apiJson } from './common.js?v=5';

const loginView = document.getElementById('loginView');
const dashboardView = document.getElementById('dashboardView');
const logoutBtn = document.getElementById('logoutBtn');
const loginError = document.getElementById('loginError');
const loginSuccess = document.getElementById('loginSuccess');
const adminAlert = document.getElementById('adminAlert');

let cachedPassages = [];
let cachedStudents = [];
let portalOnlineState = true;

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
  if (tabId === 'settingsTab') loadEmailSettings();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// --- Portal ON/OFF ---
async function loadPortalStatus() {
  try {
    const status = await apiJson('/api/portal-status');
    portalOnlineState = Boolean(status.online);
    const badge = document.getElementById('portalStatusBadge');
    const btn = document.getElementById('togglePortalBtn');
    const msgInput = document.getElementById('portalOfflineMsg');
    if (status.message && !msgInput.value) msgInput.value = status.message;
    if (portalOnlineState) {
      badge.textContent = 'ONLINE';
      badge.className = 'badge badge-pass';
      btn.textContent = 'Turn Portal OFF (Band)';
      btn.className = 'btn btn-sm btn-danger';
    } else {
      badge.textContent = 'BAND (OFFLINE)';
      badge.className = 'badge badge-fail';
      btn.textContent = 'Turn Portal ON (Online)';
      btn.className = 'btn btn-sm btn-success';
    }
  } catch {
    // ignore
  }
}

document.getElementById('togglePortalBtn').addEventListener('click', async () => {
  try {
    const nextState = !portalOnlineState;
    const message = document.getElementById('portalOfflineMsg').value.trim();
    await apiJson('/api/admin/portal-status', {
      method: 'POST',
      body: JSON.stringify({ online: nextState, message })
    });
    await loadPortalStatus();
    showAlert(nextState ? 'Student Portal ab ONLINE hai!' : 'Student Portal ab BAND (Offline) kar diya gaya hai.');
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
    document.getElementById('currentAdminEmailLabel').textContent = me.email || 'Not Set';
    await Promise.all([loadPortalStatus(), loadStudents(), loadPassages()]);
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

document.getElementById('showForgotBtn').addEventListener('click', () => {
  document.getElementById('forgotBox').style.display = 'block';
});
document.getElementById('cancelForgotBtn').addEventListener('click', () => {
  document.getElementById('forgotBox').style.display = 'none';
});

document.getElementById('forgotSendOtpBtn').addEventListener('click', async () => {
  loginError.style.display = 'none';
  loginSuccess.style.display = 'none';
  try {
    const res = await apiJson('/api/admin/forgot-password/send-otp', {
      method: 'POST',
      body: JSON.stringify({ email: document.getElementById('forgotEmail').value.trim() })
    });
    loginSuccess.textContent = res.message || 'Verification OTP sent to your email.';
    loginSuccess.style.display = 'block';
  } catch (err) {
    loginError.textContent = err.message;
    loginError.style.display = 'block';
  }
});

document.getElementById('forgotResetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.style.display = 'none';
  loginSuccess.style.display = 'none';
  try {
    const res = await apiJson('/api/admin/forgot-password/reset', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('forgotEmail').value.trim(),
        otp: document.getElementById('forgotOtp').value.trim(),
        newUsername: document.getElementById('forgotNewUser').value.trim(),
        newPassword: document.getElementById('forgotNewPwd').value
      })
    });
    document.getElementById('forgotBox').style.display = 'none';
    document.getElementById('loginUsername').value = res.username || 'admin';
    loginSuccess.textContent = `Updated! Now sign in with User ID "${res.username}" and your new password.`;
    loginSuccess.style.display = 'block';
  } catch (err) {
    loginError.textContent = err.message;
    loginError.style.display = 'block';
  }
});

// --- Students CRUD ---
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
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);">No students found.</td></tr>';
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
          <span class="badge ${s.isActive ? 'badge-pass' : 'badge-fail'}">
            ${s.isActive ? 'Active' : 'Blocked'}
          </span>
        </td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-sm btn-primary edit-stu-btn" data-id="${s.id}">Edit / Password</button>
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
  document.getElementById('stuActive').checked = true;
  document.getElementById('studentFormHeading').textContent = 'Add New Student ID & Password';
  document.getElementById('stuPwdHint').textContent = '';
  document.getElementById('saveStudentBtn').textContent = 'Save Student';
  document.getElementById('cancelStudentEditBtn').style.display = 'none';
}

document.getElementById('cancelStudentEditBtn').addEventListener('click', resetStudentForm);

document.getElementById('studentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('editStudentDbId').value;
  const payload = {
    instituteId: document.getElementById('stuInstitute').value,
    studentId: document.getElementById('stuId').value.trim(),
    fullName: document.getElementById('stuName').value.trim(),
    password: document.getElementById('stuPwd').value,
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
    await loadStudents();
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('studentsTableBody').addEventListener('click', async (e) => {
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
    document.getElementById('stuActive').checked = Boolean(s.isActive);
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
      await loadStudents();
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
      await loadPassages();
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
    await loadPassages();
    switchTab('passagesTab');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

// Bulk Import / Export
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
    await loadPassages();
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

// --- Account & Email OTP ---
function syncProviderFields() {
  const provider = document.getElementById('emailProviderSelect').value;
  document.getElementById('emailjsFields').style.display = provider === 'emailjs' ? 'block' : 'none';
  document.getElementById('resendFields').style.display = provider === 'resend' ? 'block' : 'none';
}
document.getElementById('emailProviderSelect').addEventListener('change', syncProviderFields);

async function loadEmailSettings() {
  try {
    const data = await apiJson('/api/admin/email-settings');
    document.getElementById('currentAdminUserLabel').textContent = data.username || 'admin';
    document.getElementById('currentAdminEmailLabel').textContent = data.email || 'Not Set';
    document.getElementById('adminEmailInput').value = data.email || '';
    document.getElementById('emailProviderSelect').value = data.provider || 'emailjs';
    document.getElementById('ejsServiceId').value = data.emailjsServiceId || '';
    document.getElementById('ejsTemplateId').value = data.emailjsTemplateId || '';
    document.getElementById('ejsPublicKey').value = data.emailjsPublicKey || '';
    document.getElementById('resendFrom').value = data.resendFrom || '';
    syncProviderFields();
  } catch {
    // ignore
  }
}

document.getElementById('emailSettingsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await apiJson('/api/admin/email-settings', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('adminEmailInput').value.trim(),
        provider: document.getElementById('emailProviderSelect').value,
        emailjsServiceId: document.getElementById('ejsServiceId').value.trim(),
        emailjsTemplateId: document.getElementById('ejsTemplateId').value.trim(),
        emailjsPublicKey: document.getElementById('ejsPublicKey').value.trim(),
        resendApiKey: document.getElementById('resendApiKey').value.trim(),
        resendFrom: document.getElementById('resendFrom').value.trim(),
        currentPassword: document.getElementById('emailSaveCurPwd').value
      })
    });
    document.getElementById('emailSaveCurPwd').value = '';
    document.getElementById('currentAdminEmailLabel').textContent = res.email;
    showAlert(
      res.configured
        ? 'Admin Email & OTP service saved! Ab aap Email OTP bhej sakte hain.'
        : 'Email saved! OTP bhejne ke liye EmailJS/Resend keys bhi enter karein.'
    );
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('sendChangeOtpBtn').addEventListener('click', async () => {
  try {
    const res = await apiJson('/api/admin/send-otp', { method: 'POST' });
    showAlert(res.message || 'Verification OTP sent to your registered email!');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

document.getElementById('credentialsForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await apiJson('/api/admin/change-credentials', {
      method: 'POST',
      body: JSON.stringify({
        otp: document.getElementById('credOtp').value.trim(),
        newUsername: document.getElementById('credNewUser').value.trim(),
        newPassword: document.getElementById('credNewPwd').value
      })
    });
    document.getElementById('credentialsForm').reset();
    document.getElementById('currentAdminUserLabel').textContent = res.username;
    showAlert(`Admin credentials updated! Current User ID: "${res.username}"`);
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

checkAuth();
