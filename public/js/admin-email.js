import { escapeHtml, apiJson, LANGUAGE_LABELS } from './common.js?v=19';
import { ATTACHMENT_FILES } from './email-data.js?v=2';

function initEmailAdmin() {
  const tabBtn = document.querySelector('[data-tab="emailAdminTab"]');
  const tabPane = document.getElementById('emailAdminTab');
  const form = document.getElementById('adminEmailForm');
  const speedInput = document.getElementById('adminEmailSpeed');
  const fields40 = document.getElementById('adminEmail40Fields');
  const filterLang = document.getElementById('adminEmailFilterLang');
  const filterSpeed = document.getElementById('adminEmailFilterSpeed');
  const tableBody = document.getElementById('adminEmailTableBody');
  const attSelect = document.getElementById('adminEmailAttachment');
  const att2Select = document.getElementById('adminEmailAttachment2');
  const attemptsBody = document.getElementById('adminEmailAttemptsBody');
  const msgBox = document.getElementById('adminEmailMsg');
  const countBadge = document.getElementById('emailCountBadge');
  const resetBtn = document.getElementById('adminEmailResetBtn');
  if (!tabBtn || !form || !tableBody) return;

  const attOptions =
    '<option value="">(No Attachment)</option>' +
    ATTACHMENT_FILES.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
  if (attSelect) attSelect.innerHTML = attOptions;
  if (att2Select) att2Select.innerHTML = attOptions;

  let cachedQuestions = [];

  function sync40FieldsVisibility() {
    if (!fields40 || !speedInput) return;
    fields40.style.display = Number(speedInput.value) === 40 ? 'grid' : 'none';
  }

  function flash(text, isErr = false) {
    if (!msgBox) return;
    msgBox.textContent = text;
    msgBox.className = isErr ? 'alert alert-error' : 'alert alert-success';
    msgBox.style.display = 'block';
    setTimeout(() => {
      msgBox.style.display = 'none';
    }, 3500);
  }

  async function loadEmailQuestions() {
    const lang = filterLang?.value || '';
    const spd = filterSpeed?.value || '';
    const params = new URLSearchParams();
    if (lang) params.set('language', lang);
    if (spd) params.set('speed', spd);
    try {
      const data = await apiJson(`/api/admin/emails?${params.toString()}`);
      cachedQuestions = data.questions || [];
      if (countBadge) countBadge.textContent = String(cachedQuestions.length);
      if (!cachedQuestions.length) {
        tableBody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#64748b;">No email questions found.</td></tr>';
        return;
      }
      tableBody.innerHTML = cachedQuestions
        .map((q) => {
          const attLabel = [q.attachment, q.attachment2].filter(Boolean).join(', ') || '-';
          const ccTag = q.ccEmail || q.bccEmail ? `<br><small style="color:#64748b;">CC: ${escapeHtml(q.ccEmail || '-')} | BCC: ${escapeHtml(q.bccEmail || '-')}</small>` : '';
          return `
          <tr>
            <td><strong>#${q.id}</strong></td>
            <td>${escapeHtml(LANGUAGE_LABELS[q.language] || q.language)} ${q.speed}</td>
            <td>${escapeHtml(q.toEmail)}${ccTag}</td>
            <td>${escapeHtml(q.subject)}</td>
            <td><code>${escapeHtml(attLabel)}</code></td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-sm btn-ghost" data-em-edit="${q.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger" data-em-del="${q.id}">Delete</button>
            </td>
          </tr>`;
        })
        .join('');
    } catch (err) {
      flash(err.message || 'Could not load email questions.', true);
    }
  }

  async function loadEmailAttempts() {
    if (!attemptsBody) return;
    try {
      const data = await apiJson('/api/admin/email-attempts');
      const attempts = data.attempts || [];
      if (!attempts.length) {
        attemptsBody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;">No email practice attempts yet.</td></tr>';
        return;
      }
      attemptsBody.innerHTML = attempts
        .slice(0, 100)
        .map(
          (a) => `
          <tr>
            <td>${escapeHtml(a.studentName || 'Guest')}${a.studentId ? ` <small>(${escapeHtml(a.studentId)})</small>` : ''}</td>
            <td>${escapeHtml(a.institute || '-')}</td>
            <td>${escapeHtml(LANGUAGE_LABELS[a.language] || a.language)} ${a.speed}</td>
            <td><strong>${a.marks} / ${a.totalMarks}</strong></td>
            <td><span class="badge ${a.resultLabel === 'PASS' ? 'badge-pass' : 'badge-fail'}">${escapeHtml(a.resultLabel)}</span></td>
            <td>${escapeHtml(a.createdAt ? new Date(a.createdAt).toLocaleString('en-IN') : '-')}</td>
            <td><button type="button" class="btn btn-sm btn-danger" data-em-att-del="${a.id}">Delete</button></td>
          </tr>`
        )
        .join('');
    } catch {
      // ignore
    }
  }

  function resetForm() {
    document.getElementById('adminEmailEditId').value = '';
    document.getElementById('adminEmailHeading').textContent = 'Add New Email Practice Question';
    document.getElementById('adminEmailSaveBtn').textContent = 'Save Email Question';
    form.reset();
    sync40FieldsVisibility();
  }

  speedInput?.addEventListener('change', sync40FieldsVisibility);
  tabBtn.addEventListener('click', () => {
    loadEmailQuestions();
    loadEmailAttempts();
  });
  filterLang?.addEventListener('change', loadEmailQuestions);
  filterSpeed?.addEventListener('change', loadEmailQuestions);
  resetBtn?.addEventListener('click', resetForm);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('adminEmailEditId').value;
    const speedVal = Number(document.getElementById('adminEmailSpeed').value);
    const payload = {
      language: document.getElementById('adminEmailLang').value,
      speed: speedVal,
      toEmail: document.getElementById('adminEmailTo').value.trim(),
      ccEmail: speedVal === 40 ? (document.getElementById('adminEmailCc')?.value.trim() || '') : '',
      bccEmail: speedVal === 40 ? (document.getElementById('adminEmailBcc')?.value.trim() || '') : '',
      subject: document.getElementById('adminEmailSubject').value.trim(),
      message: document.getElementById('adminEmailMessage').value.trim(),
      attachment: attSelect?.value || '',
      attachment2: speedVal === 40 ? (att2Select?.value || '') : ''
    };
    try {
      if (editId) {
        await apiJson(`/api/admin/emails/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
        flash(`Email question #${editId} updated!`);
      } else {
        await apiJson('/api/admin/emails', { method: 'POST', body: JSON.stringify(payload) });
        flash('New email practice question added!');
      }
      resetForm();
      loadEmailQuestions();
    } catch (err) {
      flash(err.message || 'Could not save email question.', true);
    }
  });

  tableBody.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-em-edit]');
    if (editBtn) {
      const q = cachedQuestions.find((x) => Number(x.id) === Number(editBtn.dataset.emEdit));
      if (!q) return;
      document.getElementById('adminEmailEditId').value = String(q.id);
      document.getElementById('adminEmailLang').value = q.language;
      document.getElementById('adminEmailSpeed').value = String(q.speed);
      sync40FieldsVisibility();
      document.getElementById('adminEmailTo').value = q.toEmail;
      if (document.getElementById('adminEmailCc')) document.getElementById('adminEmailCc').value = q.ccEmail || '';
      if (document.getElementById('adminEmailBcc')) document.getElementById('adminEmailBcc').value = q.bccEmail || '';
      document.getElementById('adminEmailSubject').value = q.subject;
      document.getElementById('adminEmailMessage').value = q.message;
      if (attSelect) attSelect.value = q.attachment || '';
      if (att2Select) att2Select.value = q.attachment2 || '';
      document.getElementById('adminEmailHeading').textContent = `Edit Email Question #${q.id}`;
      document.getElementById('adminEmailSaveBtn').textContent = 'Update Email Question';
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const delBtn = e.target.closest('[data-em-del]');
    if (delBtn) {
      const id = Number(delBtn.dataset.emDel);
      try {
        await apiJson(`/api/admin/emails/${id}`, { method: 'DELETE' });
        flash(`Deleted email question #${id}.`);
        loadEmailQuestions();
      } catch (err) {
        flash(err.message || 'Delete failed.', true);
      }
    }
  });

  attemptsBody?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-em-att-del]');
    if (!delBtn) return;
    const id = Number(delBtn.dataset.emAttDel);
    try {
      await apiJson(`/api/admin/email-attempts/${id}`, { method: 'DELETE' });
      flash(`Deleted email attempt #${id}.`);
      loadEmailAttempts();
    } catch (err) {
      flash(err.message || 'Could not delete email attempt.', true);
    }
  });

  sync40FieldsVisibility();
  // Auto-load badge count and tab data if refreshed directly on Email tab
  if (tabPane && getComputedStyle(tabPane).display !== 'none') {
    loadEmailQuestions();
    loadEmailAttempts();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initEmailAdmin);
} else {
  initEmailAdmin();
}
