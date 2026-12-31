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
