import { LANGUAGE_LABELS, formatTime, escapeHtml, apiJson } from './common.js?v=19';
import { RemingtonGailEngine, CdacIsmMarathiEngine, CDAC_KEYBOARD_ROWS } from './remington.js?v=19';
import { ATTACHMENT_FILES, evaluateEmail, isEmail40Format } from './email-data.js?v=2';

const qs = new URLSearchParams(window.location.search);
let currentLang = ['eng', 'mar', 'hin'].includes(qs.get('language')) ? qs.get('language') : 'hin';
let currentSpeed = [30, 40].includes(Number(qs.get('speed'))) ? Number(qs.get('speed')) : 30;
let currentStudent = null;
let studentBackspaceAllowed = true;
let examMinutes = 7;
let questions = [];
let currentIndex = 0;
let selectedAttachment = '';
let selectedAttachment2 = '';
let activeAttachSlot = 1;
let tempPickerAttachment = '';
let pendingResult = null;
let activeTargetInput = null;
let vkbdShift = false;
let elapsedSeconds = 0;
let timerInterval = null;
let timerStarted = false;

const remingtonEngine = new RemingtonGailEngine();
const cdacIsmEngine = new CdacIsmMarathiEngine();

// DOM refs
const elLang = document.getElementById('emLangSelect');
const elSpeed = document.getElementById('emSpeedSelect');
const elKb = document.getElementById('emKbSelect');
const elToggleVkbd = document.getElementById('emToggleVkbdBtn');
const elTimerPill = document.getElementById('emTimerPill');
const elBkspBadge = document.getElementById('emBkspBadge');
const elErrorBox = document.getElementById('emErrorBox');
const elQStrip = document.getElementById('emQuestionStrip');
const elImeHint = document.getElementById('emImeHint');
const elImeModeTag = document.getElementById('emImeModeTag');
const elLangSpeedBadge = document.getElementById('emLangSpeedBadge');

const elPracticeView = document.getElementById('emPracticeView');
const elResultView = document.getElementById('emResultView');

const elQNumInput = document.getElementById('emQNumberInput');
const elQTo = document.getElementById('emQTo');
const elQCc = document.getElementById('emQCc');
const elQBcc = document.getElementById('emQBcc');
const elQSubject = document.getElementById('emQSubject');
const elQMessage = document.getElementById('emQMessage');
const elQAttachment = document.getElementById('emQAttachment');
const elQAttachment2 = document.getElementById('emQAttachment2');

const elATo = document.getElementById('emATo');
const elACc = document.getElementById('emACc');
const elABcc = document.getElementById('emABcc');
const elASubject = document.getElementById('emASubject');
const elAMessage = document.getElementById('emAMessage');
const elAAttachment = document.getElementById('emAAttachment');
const elAAttachment2 = document.getElementById('emAAttachment2');
const elSendBtn = document.getElementById('emSendBtn');

const elAttachModal = document.getElementById('emAttachModal');
const elAttachList = document.getElementById('emAttachList');
const elConfirmModal = document.getElementById('emConfirmModal');
const elSuccessModal = document.getElementById('emSuccessModal');

const elFloatingKbd = document.getElementById('emFloatingKeyboard');
const elVkbdRows = document.getElementById('emVkbdRows');
const elVkbdShift = document.getElementById('emVkbdShiftToggle');

function isDevanagariLang() {
  return currentLang === 'mar' || currentLang === 'hin';
}

function isBuiltInImeActive() {
  return isDevanagariLang() && (elKb.value === 'cdac-ism' || elKb.value === 'remington');
}

function activeEngine() {
  return elKb.value === 'cdac-ism' ? cdacIsmEngine : remingtonEngine;
}

function resetEngines() {
  remingtonEngine.reset();
  cdacIsmEngine.reset();
}

function showError(msg) {
  if (!msg) {
    elErrorBox.style.display = 'none';
    elErrorBox.textContent = '';
    return;
  }
  elErrorBox.textContent = msg;
  elErrorBox.style.display = 'block';
}

function startTimerIfNeeded() {
  if (timerStarted) return;
  timerStarted = true;
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    elapsedSeconds++;
    elTimerPill.textContent = formatTime(elapsedSeconds);
  }, 1000);
}

function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  timerStarted = false;
  elapsedSeconds = 0;
  elTimerPill.textContent = '00:00';
}

function updateImeControlsUI() {
  const show = isDevanagariLang();
  elKb.style.display = show ? 'inline-block' : 'none';
  elToggleVkbd.style.display = show ? 'inline-flex' : 'none';
  elImeHint.style.display = show ? 'flex' : 'none';
  if (show) {
    const saved = localStorage.getItem(`gcctbc_kb_layout_${currentLang}`);
    if (saved && ['cdac-ism', 'remington', 'system'].includes(saved)) {
      elKb.value = saved;
    } else {
      elKb.value = currentLang === 'mar' ? 'cdac-ism' : 'remington';
    }
    const label =
      elKb.value === 'cdac-ism'
        ? 'C-DAC GIST Marathi (ISM)'
        : elKb.value === 'remington'
          ? 'Remington GAIL (Built-in)'
          : 'System / External Keyboard';
    elImeModeTag.textContent = `Layout: ${label}`;
  } else {
    elFloatingKbd.classList.add('hidden');
  }
  elLangSpeedBadge.textContent = `${LANGUAGE_LABELS[currentLang] || currentLang} ${currentSpeed} WPM`;
}

function renderFloatingKeyboard() {
  elVkbdRows.innerHTML =
    CDAC_KEYBOARD_ROWS.map((row, idx) => {
      const keysHtml = row
        .map(
          (k) => `
          <button type="button" class="vkey" data-key="${escapeHtml(k.key)}" data-shift-key="${escapeHtml(k.shiftKey)}">
            <span class="vkey-en">${escapeHtml(k.key.toUpperCase())}</span>
            <span class="vkey-red">${escapeHtml(k.red)}</span>
            <span class="vkey-blue">${escapeHtml(k.blue)}</span>
          </button>`
        )
        .join('');
      if (idx === 0) {
        const bkspDisabledAttr = studentBackspaceAllowed ? '' : ' disabled title="Backspace Admin ne OFF rakha hai" style="opacity:0.45;cursor:not-allowed;"';
        return `<div class="vkbd-row">${keysHtml}<button type="button" class="vkey vkey-special" data-action="bksp"${bkspDisabledAttr}>Bksp</button></div>`;
      }
      if (idx === 3) {
        return `<div class="vkbd-row"><button type="button" class="vkey vkey-special ${vkbdShift ? 'shift-on' : ''}" data-action="shift">⇧ Shift</button>${keysHtml}</div>`;
      }
      return `<div class="vkbd-row">${keysHtml}</div>`;
    }).join('') +
    `<div class="vkbd-row">
      <button type="button" class="vkey vkey-special" data-action="space">Space Bar</button>
      <button type="button" class="vkey vkey-special" data-action="enter">Enter</button>
    </div>`;
}

function flashVirtualKey(rawKey) {
  if (elFloatingKbd.classList.contains('hidden')) return;
  const lower = rawKey.toLowerCase();
  const btn =
    elVkbdRows.querySelector(`.vkey[data-key="${CSS.escape(lower)}"]`) ||
    elVkbdRows.querySelector(`.vkey[data-shift-key="${CSS.escape(rawKey)}"]`);
  if (!btn) return;
  btn.classList.add('active-key');
  setTimeout(() => btn.classList.remove('active-key'), 140);
}

function insertPlainInto(inputEl, str) {
  const start = inputEl.selectionStart ?? inputEl.value.length;
  const end = inputEl.selectionEnd ?? inputEl.value.length;
  inputEl.value = `${inputEl.value.slice(0, start)}${str}${inputEl.value.slice(end)}`;
  inputEl.selectionStart = inputEl.selectionEnd = start + str.length;
  startTimerIfNeeded();
}

function applyImeCharTo(inputEl, ch, altGr = false) {
  flashVirtualKey(ch);
  const start = inputEl.selectionStart ?? inputEl.value.length;
  const end = inputEl.selectionEnd ?? inputEl.value.length;
  const before = inputEl.value.slice(0, start);
  const after = inputEl.value.slice(end);
  const res = activeEngine().processKey(ch, before, after, { altGr });
  if (!res.handled) return false;
  inputEl.value = res.before + res.after;
  const caret = res.before.length;
  inputEl.selectionStart = inputEl.selectionEnd = caret;
  startTimerIfNeeded();
  return true;
}

function enforceBackspacePolicy(e) {
  if (!studentBackspaceAllowed && (e.key === 'Backspace' || e.key === 'Delete')) {
    e.preventDefault();
    return true;
  }
  return false;
}

function wireImeField(inputEl) {
  inputEl.addEventListener('focus', () => {
    activeTargetInput = inputEl;
  });
  inputEl.addEventListener('mousedown', resetEngines);
  inputEl.addEventListener('blur', resetEngines);
  inputEl.addEventListener('input', startTimerIfNeeded);

  inputEl.addEventListener('keydown', (e) => {
    if (enforceBackspacePolicy(e)) return;
    if (!isBuiltInImeActive()) return;
    if (
      ['Backspace', 'Delete', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
    ) {
      resetEngines();
      return;
    }
    if (e.isComposing || e.key === 'Process' || e.metaKey) return;
    const altGr = e.getModifierState('AltGraph') || (e.ctrlKey && e.altKey);
    if ((e.ctrlKey || e.altKey) && !altGr) return;
    if (e.key.length === 1 && /^[\x20-\x7e]$/.test(e.key)) {
      if (applyImeCharTo(inputEl, e.key, altGr)) {
        e.preventDefault();
      }
    }
  });

  // Android virtual keyboard fallback
  inputEl.addEventListener('beforeinput', (e) => {
    if (!studentBackspaceAllowed && e.inputType && e.inputType.startsWith('delete')) {
      e.preventDefault();
      return;
    }
    if (!isBuiltInImeActive()) return;
    if (e.inputType === 'insertText' && e.data && e.data.length === 1 && /^[\x20-\x7e]$/.test(e.data)) {
      if (applyImeCharTo(inputEl, e.data, false)) {
        e.preventDefault();
      }
    } else if (e.inputType && e.inputType.startsWith('delete')) {
      resetEngines();
    }
  });

  // Exam discipline: block paste/drop
  inputEl.addEventListener('paste', (e) => e.preventDefault());
  inputEl.addEventListener('drop', (e) => e.preventDefault());
}

// TO / CC / BCC fields are always plain English/ASCII (never converted to Devanagari)
[elATo, elACc, elABcc].forEach((fieldEl) => {
  if (!fieldEl) return;
  fieldEl.addEventListener('focus', () => {
    activeTargetInput = fieldEl;
  });
  fieldEl.addEventListener('keydown', enforceBackspacePolicy);
  fieldEl.addEventListener('beforeinput', (e) => {
    if (!studentBackspaceAllowed && e.inputType && e.inputType.startsWith('delete')) {
      e.preventDefault();
    }
  });
  fieldEl.addEventListener('input', startTimerIfNeeded);
  fieldEl.addEventListener('paste', (e) => e.preventDefault());
  fieldEl.addEventListener('drop', (e) => e.preventDefault());
});

// Block copying from question pane
[elQTo, elQCc, elQBcc, elQSubject, elQMessage, elQAttachment, elQAttachment2].forEach((el) => {
  if (!el) return;
  el.addEventListener('copy', (e) => e.preventDefault());
  el.addEventListener('contextmenu', (e) => e.preventDefault());
});

wireImeField(elASubject);
wireImeField(elAMessage);

// Floating keyboard handlers
elVkbdRows.addEventListener('mousedown', (e) => {
  if (e.target.closest('.vkey')) e.preventDefault();
});

elVkbdRows.addEventListener('click', (e) => {
  const btn = e.target.closest('.vkey');
  if (!btn) return;
  const target = activeTargetInput || elAMessage;
  const action = btn.dataset.action;
  if (action === 'shift') {
    vkbdShift = !vkbdShift;
    elVkbdShift.textContent = vkbdShift ? '⇧ Shift: ON' : '⇧ Shift: OFF';
    renderFloatingKeyboard();
    return;
  }
  if (action === 'space') {
    resetEngines();
    insertPlainInto(target, ' ');
    return;
  }
  if (action === 'enter') {
    if (target === elAMessage) {
      resetEngines();
      insertPlainInto(target, '\n');
    }
    return;
  }
  if (action === 'bksp') {
    if (!studentBackspaceAllowed) return;
    resetEngines();
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? target.value.length;
    if (start !== end) {
      target.value = target.value.slice(0, start) + target.value.slice(end);
      target.selectionStart = target.selectionEnd = start;
    } else if (start > 0) {
      target.value = target.value.slice(0, start - 1) + target.value.slice(start);
      target.selectionStart = target.selectionEnd = start - 1;
    }
    return;
  }
  const ch = vkbdShift ? btn.dataset.shiftKey : btn.dataset.key;
  if (!ch) return;
  if (target === elATo || target === elACc || target === elABcc || !isBuiltInImeActive()) {
    insertPlainInto(target, ch);
  } else if (!applyImeCharTo(target, ch, false)) {
    insertPlainInto(target, ch);
  }
  if (vkbdShift) {
    vkbdShift = false;
    elVkbdShift.textContent = '⇧ Shift: OFF';
    renderFloatingKeyboard();
  }
});

elVkbdShift.addEventListener('click', () => {
  vkbdShift = !vkbdShift;
  elVkbdShift.textContent = vkbdShift ? '⇧ Shift: ON' : '⇧ Shift: OFF';
  renderFloatingKeyboard();
});

document.getElementById('emVkbdCloseBtn').addEventListener('click', () => {
  elFloatingKbd.classList.add('hidden');
});

elToggleVkbd.addEventListener('click', () => {
  elFloatingKbd.classList.toggle('hidden');
  (activeTargetInput || elAMessage).focus();
});

elKb.addEventListener('change', () => {
  localStorage.setItem(`gcctbc_kb_layout_${currentLang}`, elKb.value);
  resetEngines();
  const label =
    elKb.value === 'cdac-ism'
      ? 'C-DAC GIST Marathi (ISM)'
      : elKb.value === 'remington'
        ? 'Remington GAIL (Built-in)'
        : 'System / External Keyboard';
  elImeModeTag.textContent = `Layout: ${label}`;
  (activeTargetInput || elAMessage).focus();
});

function renderAttachmentList() {
  elAttachList.innerHTML = ATTACHMENT_FILES.map((file) => {
    const sel = file === tempPickerAttachment ? 'selected' : '';
    return `<button type="button" class="em-att-item ${sel}" data-file="${escapeHtml(file)}">${escapeHtml(file)}</button>`;
  }).join('');
}

function openAttachmentModal(slot = 1) {
  activeAttachSlot = slot === 2 ? 2 : 1;
  tempPickerAttachment = activeAttachSlot === 2 ? selectedAttachment2 : selectedAttachment;
  document.getElementById('emAttModalTitle').textContent =
    activeAttachSlot === 2 ? 'Select Attachment File 2' : 'Select Attachment File';
  renderAttachmentList();
  elAttachModal.classList.remove('hidden');
}

function closeAttachmentModal() {
  elAttachModal.classList.add('hidden');
}

function updateSelectedAttachmentUI() {
  if (selectedAttachment) {
    elAAttachment.textContent = selectedAttachment;
    elAAttachment.classList.remove('empty');
  } else {
    elAAttachment.textContent = 'No file attached';
    elAAttachment.classList.add('empty');
  }
  if (elAAttachment2) {
    if (selectedAttachment2) {
      elAAttachment2.textContent = selectedAttachment2;
      elAAttachment2.classList.remove('empty');
    } else {
      elAAttachment2.textContent = 'No file attached';
      elAAttachment2.classList.add('empty');
    }
  }
}

document.getElementById('emOpenAttachBtn').addEventListener('click', () => openAttachmentModal(1));
document.getElementById('emOpenAttach2Btn')?.addEventListener('click', () => openAttachmentModal(2));
document.getElementById('railAttachBtn').addEventListener('click', () => openAttachmentModal(1));
document.getElementById('emCloseAttachModalBtn').addEventListener('click', closeAttachmentModal);

elAttachList.addEventListener('click', (e) => {
  const item = e.target.closest('.em-att-item');
  if (!item) return;
  tempPickerAttachment = item.dataset.file || '';
  elAttachList.querySelectorAll('.em-att-item').forEach((b) => {
    b.classList.toggle('selected', b === item);
  });
});

document.getElementById('emConfirmAttachBtn').addEventListener('click', () => {
  if (tempPickerAttachment) {
    if (activeAttachSlot === 2) {
      selectedAttachment2 = tempPickerAttachment;
    } else {
      selectedAttachment = tempPickerAttachment;
    }
    updateSelectedAttachmentUI();
    startTimerIfNeeded();
  }
  closeAttachmentModal();
});

function renderQuestionStrip() {
  if (!questions.length) {
    elQStrip.innerHTML = '';
    return;
  }
  elQStrip.innerHTML = questions
    .map((q, idx) => {
      const st = String(q.attemptStatus || '').toUpperCase();
      const cls = ['em-q-pill'];
      if (idx === currentIndex) cls.push('active');
      if (st === 'PASS') cls.push('pass');
      if (st === 'FAIL') cls.push('fail');
      const icon = st === 'PASS' ? '✓ ' : st === 'FAIL' ? '✗ ' : '';
      return `<button type="button" class="${cls.join(' ')}" data-idx="${idx}">${icon}Email ${idx + 1}</button>`;
    })
    .join('');
}

function clearAnswerForm() {
  elATo.value = '';
  if (elACc) elACc.value = '';
  if (elABcc) elABcc.value = '';
  elASubject.value = '';
  elAMessage.value = '';
  selectedAttachment = '';
  selectedAttachment2 = '';
  updateSelectedAttachmentUI();
  resetEngines();
  resetTimer();
}

function showPracticeView() {
  elPracticeView.style.display = 'block';
  elResultView.style.display = 'none';
  document.getElementById('railPracticeBtn')?.classList.add('active');
}

function toggle40PracticeFields(show) {
  document.querySelectorAll('.em-40-only').forEach((el) => {
    if (el.classList.contains('em-field-row')) {
      el.style.display = show ? 'flex' : 'none';
    } else {
      el.style.display = show ? 'block' : 'none';
    }
  });
}

function renderCurrentQuestion() {
  if (!questions.length) {
    elQTo.textContent = '—';
    if (elQCc) elQCc.textContent = '—';
    if (elQBcc) elQBcc.textContent = '—';
    elQSubject.textContent = '—';
    elQMessage.textContent = 'No email questions available for this Language/Speed yet. Admin can add questions from Admin Panel.';
    elQAttachment.textContent = '—';
    if (elQAttachment2) elQAttachment2.textContent = '—';
    toggle40PracticeFields(currentSpeed === 40);
    elSendBtn.disabled = true;
    renderQuestionStrip();
    return;
  }
  const q = questions[currentIndex];
  const ext = isEmail40Format(q);
  toggle40PracticeFields(ext);
  elQNumInput.value = String(currentIndex + 1);
  elQNumInput.max = String(questions.length);
  elQTo.textContent = q.toEmail;
  if (elQCc) elQCc.textContent = q.ccEmail || '';
  if (elQBcc) elQBcc.textContent = q.bccEmail || '';
  elQSubject.textContent = q.subject;
  elQMessage.textContent = q.message;
  elQAttachment.textContent = q.attachment || 'None';
  if (elQAttachment2) elQAttachment2.textContent = q.attachment2 || 'None';
  elSendBtn.disabled = false;
  clearAnswerForm();
  showPracticeView();
  renderQuestionStrip();
}

async function loadQuestions() {
  showError('');
  try {
    const data = await apiJson(`/api/emails?language=${encodeURIComponent(currentLang)}&speed=${encodeURIComponent(currentSpeed)}`);
    questions = Array.isArray(data.questions) ? data.questions : [];
    currentIndex = 0;
    renderCurrentQuestion();
  } catch (err) {
    questions = [];
    renderCurrentQuestion();
    showError(err.message || 'Could not load email questions.');
  }
}

elQStrip.addEventListener('click', (e) => {
  const pill = e.target.closest('.em-q-pill');
  if (!pill) return;
  const idx = Number(pill.dataset.idx);
  if (Number.isInteger(idx) && idx >= 0 && idx < questions.length) {
    currentIndex = idx;
    renderCurrentQuestion();
  }
});

function stepQuestion(delta) {
  if (!questions.length) return;
  currentIndex = (currentIndex + delta + questions.length) % questions.length;
  renderCurrentQuestion();
}

document.getElementById('emPrevQBtn').addEventListener('click', () => stepQuestion(-1));
document.getElementById('emNextQBtn').addEventListener('click', () => stepQuestion(1));
document.getElementById('railPrevBtn').addEventListener('click', () => stepQuestion(-1));
document.getElementById('railNextBtn').addEventListener('click', () => stepQuestion(1));
document.getElementById('railPracticeBtn').addEventListener('click', showPracticeView);
document.getElementById('railPrintBtn').addEventListener('click', () => window.print());

elQNumInput.addEventListener('change', () => {
  const num = Number(elQNumInput.value);
  if (Number.isInteger(num) && num >= 1 && num <= questions.length) {
    currentIndex = num - 1;
    renderCurrentQuestion();
  } else {
    elQNumInput.value = String(currentIndex + 1);
  }
});

// Send -> Confirm Modal -> Submit -> Success Modal -> Result View
elSendBtn.addEventListener('click', () => {
  if (!questions.length) return;
  elConfirmModal.classList.remove('hidden');
});

document.getElementById('emConfirmCancelBtn').addEventListener('click', () => {
  elConfirmModal.classList.add('hidden');
});

document.getElementById('emConfirmOkBtn').addEventListener('click', async () => {
  elConfirmModal.classList.add('hidden');
  clearInterval(timerInterval);
  const q = questions[currentIndex];
  const answer = {
    toEmail: elATo.value,
    ccEmail: elACc ? elACc.value : '',
    bccEmail: elABcc ? elABcc.value : '',
    subject: elASubject.value,
    message: elAMessage.value,
    attachment: selectedAttachment,
    attachment2: selectedAttachment2
  };

  elSendBtn.disabled = true;
  elSendBtn.textContent = 'SENDING...';
  try {
    const res = await apiJson('/api/emails/submit', {
      method: 'POST',
      body: JSON.stringify({
        questionId: q.id,
        toEmail: answer.toEmail,
        ccEmail: answer.ccEmail,
        bccEmail: answer.bccEmail,
        subject: answer.subject,
        message: answer.message,
        attachment: answer.attachment,
        attachment2: answer.attachment2,
        sendConfirmed: true
      })
    });
    pendingResult = { question: q, evaluation: res.evaluation };
    q.attemptStatus = res.evaluation.resultLabel;
    elSuccessModal.classList.remove('hidden');
  } catch (err) {
    // Graceful local evaluation fallback if API is unreachable
    const localEval = evaluateEmail(q, answer, { sendConfirmed: true });
    pendingResult = { question: q, evaluation: localEval };
    q.attemptStatus = localEval.resultLabel;
    showError(err.message ? `Note: Evaluated locally (${err.message})` : '');
    elSuccessModal.classList.remove('hidden');
  } finally {
    elSendBtn.disabled = false;
    elSendBtn.textContent = 'SEND';
  }
});

function formatMark(n) {
  const num = Number(n) || 0;
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
}

function renderResultView() {
  if (!pendingResult) return;
  const { question, evaluation } = pendingResult;
  const bk = evaluation.breakdown;
  const ext = Boolean(evaluation.extended || isEmail40Format(question));

  document.getElementById('emResTotal').textContent = String(evaluation.totalMarks).padStart(2, '0');
  document.getElementById('emResObtained').textContent = formatMark(evaluation.marks);
  const badge = document.getElementById('emResBadge');
  badge.textContent = evaluation.resultLabel;
  badge.className = evaluation.passed ? 'em-badge-pass' : 'em-badge-fail';

  const sendPill = bk.send
    ? `<span class="em-bk-pill ${bk.send.correct ? 'ok' : 'bad'}">SEND: ${formatMark(bk.send.marks)}/1 ${bk.send.correct ? '✓' : '✗'}</span>`
    : '';

  if (ext && bk.cc && bk.bcc && bk.attachment2) {
    document.getElementById('emBreakdownStrip').innerHTML = `
      <span class="em-bk-pill ${bk.to.correct ? 'ok' : 'bad'}">TO: ${formatMark(bk.to.marks)}/0.5 ${bk.to.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.cc.correct ? 'ok' : 'bad'}">CC: ${formatMark(bk.cc.marks)}/0.5 ${bk.cc.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.bcc.correct ? 'ok' : 'bad'}">BCC: ${formatMark(bk.bcc.marks)}/0.5 ${bk.bcc.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.subject.correct ? 'ok' : 'bad'}">Subject: ${formatMark(bk.subject.marks)}/0.5 ${bk.subject.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.message.mistakes === 0 ? 'ok' : 'bad'}">Message: ${formatMark(bk.message.marks)}/1 (${bk.message.mistakes} ${bk.message.mistakes === 1 ? 'mistake' : 'mistakes'})</span>
      <span class="em-bk-pill ${bk.attachment.correct ? 'ok' : 'bad'}">Attach 1: ${formatMark(bk.attachment.marks)}/0.5 ${bk.attachment.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.attachment2.correct ? 'ok' : 'bad'}">Attach 2: ${formatMark(bk.attachment2.marks)}/0.5 ${bk.attachment2.correct ? '✓' : '✗'}</span>
      ${sendPill}
    `;
  } else {
    document.getElementById('emBreakdownStrip').innerHTML = `
      <span class="em-bk-pill ${bk.to.correct ? 'ok' : 'bad'}">TO: ${formatMark(bk.to.marks)}/${formatMark(bk.to.max)} ${bk.to.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.subject.correct ? 'ok' : 'bad'}">Subject: ${formatMark(bk.subject.marks)}/${formatMark(bk.subject.max)} ${bk.subject.correct ? '✓' : '✗'}</span>
      <span class="em-bk-pill ${bk.message.mistakes === 0 ? 'ok' : 'bad'}">Message: ${formatMark(bk.message.marks)}/${formatMark(bk.message.max)} (${bk.message.mistakes} ${bk.message.mistakes === 1 ? 'mistake' : 'mistakes'})</span>
      <span class="em-bk-pill ${bk.attachment.correct ? 'ok' : 'bad'}">Attachment: ${formatMark(bk.attachment.marks)}/${formatMark(bk.attachment.max)} ${bk.attachment.correct ? '✓' : '✗'}</span>
      ${sendPill}
    `;
  }

  document.querySelectorAll('.em-res-40').forEach((el) => {
    el.style.display = ext ? 'block' : 'none';
  });

  // Question side
  document.getElementById('emResQTo').textContent = question.toEmail;
  if (document.getElementById('emResQCc')) document.getElementById('emResQCc').textContent = question.ccEmail || '';
  if (document.getElementById('emResQBcc')) document.getElementById('emResQBcc').textContent = question.bccEmail || '';
  document.getElementById('emResQSubject').textContent = question.subject;
  document.getElementById('emResQMessage').textContent = question.message;
  document.getElementById('emResQAttachment').textContent = question.attachment || 'None';
  if (document.getElementById('emResQAttachment2')) document.getElementById('emResQAttachment2').textContent = question.attachment2 || 'None';

  // Evaluated Answer side with red/green diff highlighting
  document.getElementById('emResATo').innerHTML = bk.to.diffHtml;
  if (document.getElementById('emResACc') && bk.cc) document.getElementById('emResACc').innerHTML = bk.cc.diffHtml;
  if (document.getElementById('emResABcc') && bk.bcc) document.getElementById('emResABcc').innerHTML = bk.bcc.diffHtml;
  document.getElementById('emResASubject').innerHTML = bk.subject.diffHtml;
  document.getElementById('emResAMessage').innerHTML = bk.message.diffHtml;
  document.getElementById('emResAAttachment').innerHTML = bk.attachment.diffHtml;
  if (document.getElementById('emResAAttachment2') && bk.attachment2) document.getElementById('emResAAttachment2').innerHTML = bk.attachment2.diffHtml;

  elPracticeView.style.display = 'none';
  elResultView.style.display = 'block';
  elFloatingKbd.classList.add('hidden');
  renderQuestionStrip();
}

document.getElementById('emSuccessOkBtn').addEventListener('click', () => {
  elSuccessModal.classList.add('hidden');
  renderResultView();
});

document.getElementById('emRestartBtn').addEventListener('click', () => {
  clearAnswerForm();
  showPracticeView();
  elATo.focus();
});

document.getElementById('emNextAfterResBtn').addEventListener('click', () => {
  stepQuestion(1);
});

elLang.addEventListener('change', () => {
  currentLang = elLang.value;
  updateImeControlsUI();
  loadQuestions();
});

elSpeed.addEventListener('change', () => {
  currentSpeed = Number(elSpeed.value) === 40 ? 40 : 30;
  updateImeControlsUI();
  loadQuestions();
});

async function applyBrandingFromAuth() {
  try {
    const me = await apiJson('/api/student/me');
    if (me.authenticated && me.student) {
      currentStudent = me.student;
      const instPhoto = document.getElementById('emInstPhoto');
      const logoBadge = document.getElementById('emLogoBadge');
      if (currentStudent.institutePhoto) {
        instPhoto.src = currentStudent.institutePhoto;
        instPhoto.style.display = 'block';
        logoBadge.style.display = 'none';
      }
      document.getElementById('emBrandTitle').textContent = `${currentStudent.instituteName} — Email Practice`;
      document.getElementById('emBrandSub').textContent = `${currentStudent.instituteAddress} • Student: ${currentStudent.fullName} (${currentStudent.studentId})`;
      document.getElementById('emFooterInst').innerHTML = `&copy; <strong>${escapeHtml(currentStudent.instituteName)}</strong> (${escapeHtml(currentStudent.instituteAddress)})`;
      studentBackspaceAllowed = currentStudent.backspaceAllowed !== false;
      examMinutes = currentStudent.isHandicap ? 10 : Number(currentStudent.practiceMinutes) || 7;
      if (elBkspBadge) {
        elBkspBadge.style.display = 'inline-flex';
        elBkspBadge.textContent = studentBackspaceAllowed ? 'Backspace: ON' : 'Backspace: OFF';
        elBkspBadge.className = studentBackspaceAllowed ? 'em-bksp-pill' : 'em-bksp-pill off';
      }
      elTimerPill.title = `Elapsed Time (Exam Limit: ${examMinutes} Min${currentStudent.isHandicap ? ' Handicap' : ''})`;
      renderFloatingKeyboard();
    }
  } catch {
    // Allow guest practice gracefully when not authenticated
  }
}

async function init() {
  elLang.value = currentLang;
  elSpeed.value = String(currentSpeed);
  renderFloatingKeyboard();
  updateImeControlsUI();
  await applyBrandingFromAuth();
  await loadQuestions();
}

init();
