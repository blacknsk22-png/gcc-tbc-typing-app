import { LANGUAGE_LABELS, escapeHtml, apiJson } from './common.js';

const loginView = document.getElementById('loginView');
const dashboardView = document.getElementById('dashboardView');
const logoutBtn = document.getElementById('logoutBtn');
const loginError = document.getElementById('loginError');
const adminAlert = document.getElementById('adminAlert');

let cachedPassages = [];

function showAlert(msg, type = 'success') {
  adminAlert.textContent = msg;
  adminAlert.className = `alert alert-${type}`;
  adminAlert.style.display = 'block';
  setTimeout(() => {
    adminAlert.style.display = 'none';
  }, 4500);
}

function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });
  document.querySelectorAll('.tab-pane').forEach((pane) => {
    pane.style.display = pane.id === tabId ? 'block' : 'none';
  });
  if (tabId === 'resultsTab') loadResults();
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

let portalOnlineState = true;

async function loadPortalStatus() {
  try {
    const status = await apiJson('/api/portal-status');
    portalOnlineState = Boolean(status.online);
    const badge = document.getElementById('portalStatusBadge');
    const btn = document.getElementById('togglePortalBtn');
    const msgInput = document.getElementById('portalOfflineMsg');
    if (status.message && !msgInput.value) {
      msgInput.value = status.message;
    }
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

async function checkAuth() {
  try {
    await apiJson('/api/admin/me');
    loginView.style.display = 'none';
    dashboardView.style.display = 'block';
    logoutBtn.style.display = 'inline-flex';
    await Promise.all([loadPortalStatus(), loadPassages()]);
  } catch {
    loginView.style.display = 'block';
    dashboardView.style.display = 'none';
    logoutBtn.style.display = 'none';
  }
}

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.style.display = 'none';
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
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);">No passages found. Click "+ Add / Edit Passage" to create one.</td></tr>';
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
    const id = Number(editBtn.dataset.id);
    const p = cachedPassages.find((item) => item.id === id);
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
      await apiJson(`/api/admin/passages/${editId}`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      showAlert('Passage updated successfully!');
    } else {
      await apiJson('/api/admin/passages', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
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

async function loadResults() {
  try {
    const data = await apiJson('/api/admin/attempts');
    const tbody = document.getElementById('resultsTableBody');
    const rows = data.attempts || [];
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--muted);">No test attempts recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows
      .map(
        (r) => `
        <tr>
          <td><strong>${escapeHtml(r.studentName)}</strong></td>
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

document.getElementById('passwordForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiJson('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({
        currentPassword: document.getElementById('curPwd').value,
        newPassword: document.getElementById('newPwd').value
      })
    });
    document.getElementById('passwordForm').reset();
    showAlert('Password updated successfully!');
  } catch (err) {
    showAlert(err.message, 'error');
  }
});

checkAuth();
