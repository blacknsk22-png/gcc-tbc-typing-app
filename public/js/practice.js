import { LANGUAGE_LABELS, formatTime, escapeHtml, apiJson } from './common.js?v=19';
import { RemingtonGailEngine, CdacIsmMarathiEngine, CDAC_KEYBOARD_ROWS } from './remington.js?v=19';

let examMinutes = 7;
let examSeconds = examMinutes * 60;

function parseRouteParams() {
  const qs = new URLSearchParams(window.location.search);
  const parts = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/');
  if (parts.length === 3 && ['eng', 'mar', 'hin'].includes(parts[0])) {
    return {
      language: parts[0],
      timed: parts[1] === 'no' ? 'no' : 'yes',
      speed: Number(parts[2]) || 30,
      passageId: qs.get('passageId') || '',
      student: qs.get('student') || localStorage.getItem('gcctbc_student_name') || 'Guest'
    };
  }
  return {
    language: qs.get('language') || 'eng',
    timed: qs.get('timed') === 'no' ? 'no' : 'yes',
    speed: Number(qs.get('speed')) || 30,
    passageId: qs.get('passageId') || '',
    student: qs.get('student') || localStorage.getItem('gcctbc_student_name') || 'Guest'
  };
}

const config = parseRouteParams();
let currentPassage = null;
let countdownTimer = null;
let examTimer = null;
let elapsedSeconds = 0;
let examStarted = false;
let submitted = false;

const overlay = document.getElementById('countdownOverlay');
const countdownNumber = document.getElementById('countdownNumber');
const skipWaitBtn = document.getElementById('skipWaitBtn');
const questionBox = document.getElementById('questionBox');
const typingTest = document.getElementById('typingTest');
const timerDisplay = document.getElementById('timerDisplay');
const submitBtn = document.getElementById('submitBtn');
const errorBox = document.getElementById('errorBox');
const timeUpModal = document.getElementById('timeUpModal');
const confirmTimeUpBtn = document.getElementById('confirmTimeUpBtn');
const imeControls = document.getElementById('imeControls');
const keyboardLayoutSelect = document.getElementById('keyboardLayoutSelect');
const remingtonHelpBtn = document.getElementById('remingtonHelpBtn');
const remingtonHelpModal = document.getElementById('remingtonHelpModal');
const closeRemingtonHelpBtn = document.getElementById('closeRemingtonHelpBtn');
const floatingKeyboardPanel = document.getElementById('floatingKeyboardPanel');
const vkbdRows = document.getElementById('vkbdRows');
const vkbdShiftToggle = document.getElementById('vkbdShiftToggle');
const vkbdCloseBtn = document.getElementById('vkbdCloseBtn');

const remingtonEngine = new RemingtonGailEngine();
const cdacIsmEngine = new CdacIsmMarathiEngine();
const isDevanagari = config.language === 'mar' || config.language === 'hin';
let vkbdShift = false;
let studentBackspaceAllowed = true;

function activeEngine() {
  return keyboardLayoutSelect.value === 'cdac-ism' ? cdacIsmEngine : remingtonEngine;
}

function resetEngines() {
  remingtonEngine.reset();
  cdacIsmEngine.reset();
}

function renderFloatingKeyboard() {
  vkbdRows.innerHTML = CDAC_KEYBOARD_ROWS.map((row, idx) => {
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
      <button type="button" class="vkey vkey-special" data-action="tab">Tab</button>
      <button type="button" class="vkey vkey-special vkey-space" data-action="space">Space Bar</button>
      <button type="button" class="vkey vkey-special" data-action="enter">Enter</button>
    </div>`;
}

if (isDevanagari) {
  imeControls.style.display = 'flex';
  const savedLayout = localStorage.getItem(`gcctbc_kb_layout_${config.language}`);
  if (savedLayout && ['cdac-ism', 'remington', 'system'].includes(savedLayout)) {
    keyboardLayoutSelect.value = savedLayout;
  } else {
    keyboardLayoutSelect.value = config.language === 'mar' ? 'cdac-ism' : 'remington';
  }
  renderFloatingKeyboard();
  if (config.language === 'mar') {
    floatingKeyboardPanel.classList.remove('hidden');
  }
}

function isBuiltInImeActive() {
  return isDevanagari && (keyboardLayoutSelect.value === 'cdac-ism' || keyboardLayoutSelect.value === 'remington');
}

keyboardLayoutSelect.addEventListener('change', () => {
  localStorage.setItem(`gcctbc_kb_layout_${config.language}`, keyboardLayoutSelect.value);
  resetEngines();
  typingTest.focus();
});

remingtonHelpBtn.addEventListener('click', () => {
  if (keyboardLayoutSelect.value === 'remington') {
    remingtonHelpModal.classList.remove('hidden');
  } else {
    floatingKeyboardPanel.classList.toggle('hidden');
  }
  typingTest.focus();
});

vkbdCloseBtn.addEventListener('click', () => {
  floatingKeyboardPanel.classList.add('hidden');
  typingTest.focus();
});

vkbdShiftToggle.addEventListener('click', () => {
  vkbdShift = !vkbdShift;
  vkbdShiftToggle.textContent = vkbdShift ? '⇧ Shift: ON' : '⇧ Shift: OFF';
  renderFloatingKeyboard();
  typingTest.focus();
});

vkbdRows.addEventListener('mousedown', (e) => {
  const btn = e.target.closest('.vkey');
  if (!btn) return;
  e.preventDefault(); // keep focus and cursor inside typingTest
});

vkbdRows.addEventListener('click', (e) => {
  const btn = e.target.closest('.vkey');
  if (!btn || typingTest.hasAttribute('readonly')) return;
  const action = btn.dataset.action;
  if (action === 'shift') {
    vkbdShift = !vkbdShift;
    vkbdShiftToggle.textContent = vkbdShift ? '⇧ Shift: ON' : '⇧ Shift: OFF';
    renderFloatingKeyboard();
    return;
  }
  if (action === 'space') {
    resetEngines();
    insertPlainAtCaret(' ');
    return;
  }
  if (action === 'tab') {
    resetEngines();
    insertPlainAtCaret('\t');
    return;
  }
  if (action === 'enter') {
    resetEngines();
    insertPlainAtCaret('\n');
    return;
  }
  if (action === 'bksp') {
    if (!studentBackspaceAllowed) return;
    resetEngines();
    const start = typingTest.selectionStart;
    const end = typingTest.selectionEnd;
    if (start !== end) {
      typingTest.value = typingTest.value.slice(0, start) + typingTest.value.slice(end);
      typingTest.selectionStart = typingTest.selectionEnd = start;
    } else if (start > 0) {
      typingTest.value = typingTest.value.slice(0, start - 1) + typingTest.value.slice(start);
      typingTest.selectionStart = typingTest.selectionEnd = start - 1;
    }
    updateLiveStats();
    return;
  }

  const ch = vkbdShift ? btn.dataset.shiftKey : btn.dataset.key;
  if (ch) {
    if (!applyBuiltInImeChar(ch, false)) {
      insertPlainAtCaret(ch);
    }
    if (vkbdShift) {
      vkbdShift = false;
      vkbdShiftToggle.textContent = '⇧ Shift: OFF';
      renderFloatingKeyboard();
    }
  }
});

closeRemingtonHelpBtn.addEventListener('click', () => {
  remingtonHelpModal.classList.add('hidden');
  typingTest.focus();
});

function updateModeBadgeAndTimer() {
  document.getElementById('modeBadge').textContent =
    `${LANGUAGE_LABELS[config.language] || 'English'} • ${config.speed} WPM • ${
      config.timed === 'yes' ? `${examMinutes} Min Timed` : 'Stopwatch'
    }`;
  if (!examStarted) {
    if (config.timed === 'no') {
      timerDisplay.classList.add('stopwatch');
      timerDisplay.textContent = '00:00';
    } else {
      timerDisplay.textContent = formatTime(examSeconds);
    }
  }
}

updateModeBadgeAndTimer();

async function fetchPassage(excludeId = 0) {
  errorBox.style.display = 'none';
  const params = new URLSearchParams({
    language: config.language,
    speed: String(config.speed)
  });
  if (config.passageId && !excludeId) params.set('passageId', config.passageId);
  if (excludeId) params.set('excludeId', String(excludeId));

  try {
    const data = await apiJson(`/api/passages/random?${params.toString()}`);
    currentPassage = data.passage;
    questionBox.value = currentPassage.content;
    const qCap = document.getElementById('practiceQuestionCaption');
    if (qCap && currentPassage.id) {
      qCap.textContent = `Speed Practice Question (Passage ID: ${currentPassage.id})`;
    }
    document.getElementById('passageTitleText').textContent = `Passage: ${currentPassage.title} (ID: ${currentPassage.id})`;
    document.getElementById('passageMeta').textContent =
      `${LANGUAGE_LABELS[currentPassage.language]} • ${currentPassage.speed} WPM`;
    document.getElementById('expectedWordsText').textContent = `Words: ${currentPassage.wordCount}`;
    return true;
  } catch (err) {
    overlay.classList.add('hidden');
    errorBox.textContent = `${err.message} Go to Admin to add a passage for this language/speed.`;
    errorBox.style.display = 'block';
    submitBtn.disabled = true;
    return false;
  }
}

function startExamClock() {
  if (examStarted) return;
  examStarted = true;
  overlay.classList.add('hidden');
  typingTest.removeAttribute('readonly');
  typingTest.focus();

  examTimer = setInterval(() => {
    elapsedSeconds++;
    updateLiveStats();
    if (config.timed === 'yes') {
      const remaining = examSeconds - elapsedSeconds;
      timerDisplay.textContent = formatTime(remaining);
      if (remaining <= 0) {
        clearInterval(examTimer);
        typingTest.setAttribute('readonly', 'readonly');
        timeUpModal.classList.remove('hidden');
      }
    } else {
      timerDisplay.textContent = formatTime(elapsedSeconds);
    }
  }, 1000);
}

function startFiveSecondCountdown() {
  let sec = 5;
  countdownNumber.textContent = String(sec);
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    sec--;
    if (sec <= 0) {
      clearInterval(countdownTimer);
      startExamClock();
    } else {
      countdownNumber.textContent = String(sec);
    }
  }, 1000);
}

function updateLiveStats() {
  const txt = typingTest.value.trim();
  const words = txt ? txt.split(/\s+/).length : 0;
  document.getElementById('typedWordsCount').textContent = String(words);
  const mins = elapsedSeconds > 0 ? elapsedSeconds / 60 : 0;
  const wpm = mins > 0 ? Math.round(words / mins) : 0;
  document.getElementById('liveWpm').textContent = `${wpm} WPM`;
}

async function submitPractice() {
  if (submitted || !currentPassage) return;
  submitted = true;
  clearInterval(examTimer);
  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting...';

  try {
    const res = await apiJson('/api/attempts', {
      method: 'POST',
      body: JSON.stringify({
        passageId: currentPassage.id,
        typedText: typingTest.value,
        timed: config.timed,
        elapsedSeconds: Math.max(1, elapsedSeconds),
        studentName: config.student
      })
    });
    window.location.href = `result.html?id=${res.attemptId}`;
  } catch (err) {
    submitted = false;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit Test';
    errorBox.textContent = err.message;
    errorBox.style.display = 'block';
  }
}

function insertPlainAtCaret(str) {
  const start = typingTest.selectionStart;
  const end = typingTest.selectionEnd;
  typingTest.value = `${typingTest.value.slice(0, start)}${str}${typingTest.value.slice(end)}`;
  typingTest.selectionStart = typingTest.selectionEnd = start + str.length;
  updateLiveStats();
}

function flashVirtualKey(rawKey) {
  const lower = rawKey.toLowerCase();
  const btn =
    vkbdRows.querySelector(`.vkey[data-key="${CSS.escape(lower)}"]`) ||
    vkbdRows.querySelector(`.vkey[data-shift-key="${CSS.escape(rawKey)}"]`);
  if (!btn) return;
  btn.classList.add('active-key');
  setTimeout(() => btn.classList.remove('active-key'), 140);
}

function applyBuiltInImeChar(ch, altGr = false) {
  if (typingTest.hasAttribute('readonly')) return false;
  if (isBuiltInImeActive()) {
    flashVirtualKey(ch);
  }
  const start = typingTest.selectionStart;
  const end = typingTest.selectionEnd;
  const before = typingTest.value.slice(0, start);
  const after = typingTest.value.slice(end);
  const res = activeEngine().processKey(ch, before, after, { altGr });
  if (!res.handled) return false;
  typingTest.value = res.before + res.after;
  const caret = res.before.length;
  typingTest.selectionStart = typingTest.selectionEnd = caret;
  updateLiveStats();
  return true;
}

// Tab key inserts \t inside typing textarea (like GCC-TBC .tabkey), plus built-in Marathi/Hindi IME
typingTest.addEventListener('keydown', (e) => {
  if (!studentBackspaceAllowed && (e.key === 'Backspace' || e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && ['z', 'y', 'x'].includes(e.key.toLowerCase())))) {
    e.preventDefault();
    resetEngines();
    return;
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    resetEngines();
    insertPlainAtCaret('\t');
    return;
  }

  if (!isBuiltInImeActive()) return;

  if (
    ['Backspace', 'Delete', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
  ) {
    resetEngines();
    return;
  }

  if (e.isComposing || e.key === 'Process' || e.metaKey) return;
  const altGr = e.getModifierState('AltGraph') || (e.ctrlKey && e.altKey);
  if ((e.ctrlKey || e.altKey) && !altGr) return;

  if (e.key.length === 1 && /^[\x20-\x7e]$/.test(e.key)) {
    if (applyBuiltInImeChar(e.key, altGr)) {
      e.preventDefault();
    }
  }
});

// Fallback for Android virtual keyboards that report 'Unidentified' on keydown
typingTest.addEventListener('beforeinput', (e) => {
  if (
    !studentBackspaceAllowed &&
    !typingTest.hasAttribute('readonly') &&
    e.inputType &&
    (e.inputType.startsWith('delete') || e.inputType === 'historyUndo' || e.inputType === 'insertReplacementText')
  ) {
    e.preventDefault();
    resetEngines();
    return;
  }
  if (!isBuiltInImeActive() || typingTest.hasAttribute('readonly')) return;
  if (e.inputType === 'insertText' && e.data && e.data.length === 1 && /^[\x20-\x7e]$/.test(e.data)) {
    if (applyBuiltInImeChar(e.data, false)) {
      e.preventDefault();
    }
  } else if (e.inputType && e.inputType.startsWith('delete')) {
    resetEngines();
  }
});

typingTest.addEventListener('mousedown', resetEngines);
typingTest.addEventListener('blur', resetEngines);

// Block copy/paste/cut/right-click inside typing boxes for genuine exam practice
[questionBox, typingTest].forEach((el) => {
  el.addEventListener('paste', (e) => e.preventDefault());
  el.addEventListener('copy', (e) => e.preventDefault());
  el.addEventListener('cut', (e) => e.preventDefault());
  el.addEventListener('drop', (e) => e.preventDefault());
  el.addEventListener('contextmenu', (e) => e.preventDefault());
});

typingTest.addEventListener('input', updateLiveStats);
skipWaitBtn.addEventListener('click', () => {
  clearInterval(countdownTimer);
  startExamClock();
});
submitBtn.addEventListener('click', submitPractice);
confirmTimeUpBtn.addEventListener('click', () => {
  timeUpModal.classList.add('hidden');
  submitPractice();
});

document.getElementById('changePassageBtn').addEventListener('click', async () => {
  const prevId = currentPassage ? currentPassage.id : 0;
  clearInterval(examTimer);
  clearInterval(countdownTimer);
  elapsedSeconds = 0;
  examStarted = false;
  typingTest.value = '';
  typingTest.setAttribute('readonly', 'readonly');
  timerDisplay.textContent = config.timed === 'yes' ? formatTime(examSeconds) : '00:00';
  updateLiveStats();
  const ok = await fetchPassage(prevId);
  if (ok) {
    overlay.classList.remove('hidden');
    startFiveSecondCountdown();
  }
});

async function ensurePracticeAuth() {
  try {
    const me = await apiJson('/api/student/me');
    if (me.authenticated && me.student) {
      const s = me.student;
      const isHandicap = Boolean(s.isHandicap);
      examMinutes = isHandicap ? 10 : Number(s.practiceMinutes) === 10 ? 10 : 7;
      examSeconds = examMinutes * 60;
      updateModeBadgeAndTimer();
      const handicapBadge = document.getElementById('handicapStatusBadge');
      if (handicapBadge) {
        if (isHandicap) {
          handicapBadge.textContent = 'Handicap: 10 Min';
          handicapBadge.style.display = 'inline-block';
        } else {
          handicapBadge.style.display = 'none';
        }
      }
      studentBackspaceAllowed = s.backspaceAllowed !== false;
      const bkspBadge = document.getElementById('backspaceStatusBadge');
      if (bkspBadge) {
        bkspBadge.textContent = studentBackspaceAllowed ? 'Backspace: ON' : 'Backspace: OFF';
        bkspBadge.className = `badge ${studentBackspaceAllowed ? 'badge-pass' : 'badge-fail'}`;
        bkspBadge.style.display = 'inline-block';
      }
      if (isDevanagari) {
        renderFloatingKeyboard();
      }
      let lastPing = Date.now();
      setInterval(async () => {
        if (document.visibilityState !== 'visible') {
          lastPing = Date.now();
          return;
        }
        const delta = Math.max(1, Math.min(45, Math.round((Date.now() - lastPing) / 1000)));
        lastPing = Date.now();
        try {
          await apiJson('/api/student/ping', {
            method: 'POST',
            body: JSON.stringify({ deltaSeconds: delta })
          });
        } catch (err) {
          const isAuthLost = err?.status === 401 || /logged out|login required/i.test(String(err?.message || ''));
          if (Number(s.dailyAccessMinutes) > 0 || err?.status === 403 || isAuthLost) {
            clearInterval(examTimer);
            clearInterval(countdownTimer);
            typingTest.setAttribute('readonly', 'readonly');
            errorBox.style.whiteSpace = 'pre-line';
            errorBox.textContent =
              err.message ||
              'Your Daily Login Time Has Expired! You Have Used Your Allowed Time for Today. Please Login Again Tomorrow.';
            errorBox.style.display = 'block';
            if (examStarted && !submitted && currentPassage && !isAuthLost) {
              submitPractice();
            }
          }
        }
      }, 30000);
      const photo = document.getElementById('practiceInstPhoto');
      if (s.institutePhoto) {
        photo.src = s.institutePhoto;
        photo.style.display = 'block';
      }
      document.getElementById('practiceBrandTitle').textContent =
        `${s.instituteName} (${s.studentId}) — Developer by SURAJ PRAJAPATI`;
      document.getElementById('countdownInstLabel').innerHTML =
        `${escapeHtml(s.instituteName)} (${escapeHtml(s.instituteAddress)}) • <strong>Developer by SURAJ PRAJAPATI</strong>`;
      const requestedSubject = `${config.language}-${config.speed}`;
      if (Array.isArray(s.subjects) && !s.subjects.includes(requestedSubject)) {
        overlay.classList.add('hidden');
        submitBtn.disabled = true;
        errorBox.innerHTML = `Subject <strong>${escapeHtml(LANGUAGE_LABELS[config.language] || config.language)} ${config.speed} WPM</strong> is not assigned to your Student ID (<strong>${escapeHtml(s.studentId)}</strong>). <a href="index.html">Go back to Home</a>`;
        errorBox.style.display = 'block';
        return false;
      }
      return true;
    }
  } catch {
    // check admin fallback
  }
  try {
    const admin = await apiJson('/api/admin/me');
    if (admin.authenticated) return true;
  } catch {
    // not logged in
  }
  window.location.replace('index.html');
  return false;
}

ensurePracticeAuth().then((allowed) => {
  if (!allowed) return;
  fetchPassage().then((ok) => {
    if (ok) startFiveSecondCountdown();
  });
});
