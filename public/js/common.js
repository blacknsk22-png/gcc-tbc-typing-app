export const LANGUAGE_LABELS = {
  eng: 'English',
  mar: 'Marathi',
  hin: 'Hindi'
};

export const SPEEDS_BY_LANGUAGE = {
  eng: [30, 40, 50, 60],
  mar: [30, 40],
  hin: [30, 40]
};

export const SUBJECT_OPTIONS = [
  { code: 'eng-30', language: 'eng', speed: 30, label: 'English 30 WPM' },
  { code: 'eng-40', language: 'eng', speed: 40, label: 'English 40 WPM' },
  { code: 'eng-50', language: 'eng', speed: 50, label: 'English 50 WPM' },
  { code: 'eng-60', language: 'eng', speed: 60, label: 'English 60 WPM' },
  { code: 'mar-30', language: 'mar', speed: 30, label: 'Marathi 30 WPM' },
  { code: 'mar-40', language: 'mar', speed: 40, label: 'Marathi 40 WPM' },
  { code: 'hin-30', language: 'hin', speed: 30, label: 'Hindi 30 WPM' },
  { code: 'hin-40', language: 'hin', speed: 40, label: 'Hindi 40 WPM' }
];

export function formatSubjectLabel(code) {
  const found = SUBJECT_OPTIONS.find((s) => s.code === code);
  return found ? found.label : code;
}

export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = String(Math.floor(s / 60)).padStart(2, '0');
  const secs = String(s % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function formatInr(amount) {
  const num = Math.max(0, Math.round(Number(amount) || 0));
  return `₹${num.toLocaleString('en-IN')}`;
}

export function compressImageToDataUrl(file, maxDim = 240) {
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

export function buildOfficialReceiptHtml(student, institute = {}) {
  const fees = student.fees || {};
  const instName = institute.name || student.instituteName || student.instituteId || 'Typing Institute';
  const instAddr = institute.address || student.instituteAddress || '';
  const instLogo = institute.photoData || student.institutePhoto || '';
  const stuPhoto = student.photoData || '';
  const receiptDate = fees.receiptDate
    ? new Date(fees.receiptDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const installments = Array.isArray(fees.installments) ? fees.installments : [];
  const rowsHtml =
    installments.length > 0
      ? installments
          .map(
            (inst) => `
          <tr>
            <td>Installment #${inst.installmentNo}</td>
            <td>${escapeHtml(new Date(inst.paidAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }))}</td>
            <td>${escapeHtml(inst.paymentMode || 'Cash')}</td>
            <td>${escapeHtml(inst.note || '-')}</td>
            <td style="text-align:right;font-weight:700;">${formatInr(inst.amount)}</td>
          </tr>
        `
          )
          .join('')
      : '<tr><td colspan="5" style="text-align:center;color:#64748b;">No installment records.</td></tr>';

  return `
    <div class="receipt-paper">
      <div class="receipt-header">
        <div style="display:flex;align-items:center;gap:12px;">
          ${instLogo ? `<img src="${escapeHtml(instLogo)}" alt="Institute Logo" style="width:58px;height:58px;border-radius:10px;object-fit:cover;border:1px solid #cbd5e1;" />` : ''}
          <div>
            <div style="font-size:18px;font-weight:800;color:#1e3a8a;">${escapeHtml(instName)}</div>
            <div style="font-size:12px;color:#475569;">${escapeHtml(instAddr)}</div>
            <div style="font-size:11px;color:#64748b;margin-top:2px;">OFFICIAL CLASS FEES RECEIPT • Developer by SURAJ PRAJAPATI</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div class="receipt-badge-paid">PAID IN FULL</div>
          <div style="font-size:13px;font-weight:700;margin-top:6px;">Receipt No: <code>${escapeHtml(fees.receiptNumber || '-')}</code></div>
          <div style="font-size:12px;color:#475569;">Receipt Date: ${escapeHtml(receiptDate)}</div>
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;margin-bottom:14px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${stuPhoto ? `<img src="${escapeHtml(stuPhoto)}" alt="Student Photo" style="width:56px;height:56px;border-radius:50%;object-fit:cover;border:2px solid #93c5fd;" />` : ''}
          <div>
            <div style="font-size:12px;color:#64748b;">Received with thanks from</div>
            <div style="font-size:16px;font-weight:800;">${escapeHtml(student.fullName)} <span style="font-size:13px;font-weight:600;color:#475569;">(${escapeHtml(student.studentId)})</span></div>
            <div style="font-size:12px;color:#475569;margin-top:2px;">Subjects: ${escapeHtml((student.subjects || []).map(formatSubjectLabel).join(', '))}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:12px;color:#64748b;">Total Fees Paid</div>
          <div style="font-size:22px;font-weight:800;color:#15803d;">${formatInr(fees.paidFees)}</div>
        </div>
      </div>

      <div class="result-table-wrap">
        <table class="table table-left" style="font-size:13px;">
          <thead>
            <tr>
              <th>Installment</th>
              <th>Date</th>
              <th>Mode</th>
              <th>Note</th>
              <th style="text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr style="background:#f8fafc;font-weight:700;">
              <td colspan="4" style="text-align:right;">Total Course Fees: ${formatInr(fees.totalFees)} &nbsp;|&nbsp; Remaining: ₹0 &nbsp;|&nbsp; Total Paid:</td>
              <td style="text-align:right;color:#15803d;">${formatInr(fees.paidFees)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:18px;font-size:12px;color:#475569;flex-wrap:wrap;gap:12px;">
        <div>Installments Recorded: <strong>${fees.installmentCount || installments.length}</strong> / ${fees.maxInstallments || 5}</div>
        <div style="text-align:right;">
          <div style="font-weight:700;color:#0f172a;">Authorized Signatory — ${escapeHtml(instName)}</div>
          <div>SURAJ PRAJAPATI • GCC-TBC Typing Institute Portal</div>
        </div>
      </div>
    </div>
  `;
}

export function downloadOfficialReceiptHtml(student, institute = {}) {
  const receiptNo = student.fees?.receiptNumber || student.studentId || 'receipt';
  const htmlDoc = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Fees Receipt ${escapeHtml(receiptNo)}</title>
<style>
  body { font-family: Arial, sans-serif; margin: 24px; color: #0f172a; }
  .receipt-paper { border: 2px solid #1e3a8a; border-radius: 10px; padding: 20px; max-width: 780px; margin: 0 auto; }
  .receipt-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 14px; }
  .receipt-badge-paid { display: inline-block; border: 2px solid #15803d; color: #15803d; background: #dcfce7; padding: 4px 12px; border-radius: 999px; font-weight: 800; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
</style></head><body>${buildOfficialReceiptHtml(student, institute)}</body></html>`;
  const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Fees-Receipt-${receiptNo}.html`;
  a.click();
}
