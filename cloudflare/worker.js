import { evaluatePassage } from '../src/diff.js';
import { STARTER_EMAIL_QUESTIONS, evaluateEmail } from '../src/email-data.js';
import {
  STARTER_PASSAGES,
  ENGLISH_STORY_PASSAGES_50,
  ENGLISH_PASSAGES_30_ADV_100,
  ENGLISH_PASSAGES_30_ADV_150_50,
  ENGLISH_PASSAGES_40_280,
  ENGLISH_PASSAGES_40_ADV_100,
  ENGLISH_PASSAGES_50_350,
  ENGLISH_PASSAGES_50_ADV_100,
  ENGLISH_PASSAGES_60_450,
  MARATHI_STORY_PASSAGES_50,
  MARATHI_PASSAGES_30_ADV_100,
  MARATHI_PASSAGES_40_280,
  MARATHI_PASSAGES_40_ADV_100,
  HINDI_STORY_PASSAGES_50,
  HINDI_PASSAGES_30_ADV_200,
  HINDI_PASSAGES_40_280,
  HINDI_PASSAGES_40_ADV_250,
  ALL_SUBJECTS,
  normalizeSubjects,
  parseSubjects,
  countWords,
  getIstDateStr,
  computeDailyAccessState,
  formatDailyHoursLabel,
  MAX_FEE_INSTALLMENTS,
  formatReceiptNumber,
  computeFeeSummary,
  parseBackspaceAllowed,
  parseHandicapStatus,
  examMinutesForHandicap,
  summarizeAttendanceRecords,
  STALE_SESSION_TIMEOUT_MS,
  ALREADY_LOGGED_IN_ERROR,
  DAILY_TIME_EXPIRED_ERROR,
  parseDeviceInfo,
  extractClientIp,
  DEFAULT_PASSAGE_GROUPS,
  normalizePassageFingerprint,
  DEFAULT_SAMARTH_PHOTO,
  DEFAULT_SUMIT_PHOTO
} from '../src/seed.js';

const VALID_LANGUAGES = new Set(['eng', 'mar', 'hin']);
const VALID_SPEEDS = new Set([30, 40, 50, 60]);
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token, X-Student-Token',
  'Access-Control-Max-Age': '86400'
};

function jsonRes(status, data, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(len = 24) {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return bytesToHex(new Uint8Array(digest));
}

async function pbkdf2Hex(password, saltHex, iterations = 100000) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

async function hashPassword(password) {
  const saltHex = randomHex(16);
  const hashHex = await pbkdf2Hex(password, saltHex, 100000);
  return `pbkdf2$100000$${saltHex}$${hashHex}`;
}

async function verifyPassword(password, storedHash) {
  const s = String(storedHash || '');
  if (s.startsWith('pbkdf2$')) {
    const [, iterStr, saltHex, expectedHex] = s.split('$');
    const actualHex = await pbkdf2Hex(password, saltHex, Number(iterStr) || 100000);
    return actualHex === expectedHex;
  }
  if (s.startsWith('sha256$')) {
    return (await sha256Hex(password)) === s.slice('sha256$'.length);
  }
  return false;
}

function validatePassageInput(body) {
  const title = String(body.title ?? '').trim();
  const language = String(body.language ?? '').trim().toLowerCase();
  const speed = Number(body.speed);
  const content = String(body.content ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const isActive = body.isActive === undefined ? 1 : body.isActive ? 1 : 0;

  if (!title) return { error: 'Passage title is required.' };
  if (!VALID_LANGUAGES.has(language)) return { error: 'Language must be eng, mar, or hin.' };
  if (!VALID_SPEEDS.has(speed)) return { error: 'Speed must be 30, 40, 50, or 60 WPM.' };
  if (!content.trim()) return { error: 'Passage content cannot be empty.' };

  return {
    data: {
      title,
      language,
      speed,
      content,
      wordCount: countWords(content),
      isActive
    }
  };
}

const CREATE_TABLE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, display_name TEXT NOT NULL, email TEXT NOT NULL DEFAULT '', otp_hash TEXT NOT NULL DEFAULT '', otp_expires_at INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS institutes (id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, photo_data TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS students (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL, institute_id TEXT NOT NULL REFERENCES institutes(id), password_hash TEXT NOT NULL, subjects TEXT NOT NULL DEFAULT '["eng-30","eng-40","eng-50","eng-60","mar-30","mar-40","hin-30","hin-40"]', practice_minutes INTEGER NOT NULL DEFAULT 7, daily_access_minutes INTEGER NOT NULL DEFAULT 0, daily_used_seconds INTEGER NOT NULL DEFAULT 0, usage_date TEXT NOT NULL DEFAULT '', photo_data TEXT NOT NULL DEFAULT '', total_fees INTEGER NOT NULL DEFAULT 0, receipt_number TEXT NOT NULL DEFAULT '', receipt_date TEXT NOT NULL DEFAULT '', backspace_allowed INTEGER NOT NULL DEFAULT 0, is_handicap INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS student_sessions (token TEXT PRIMARY KEY, student_id TEXT NOT NULL, institute_id TEXT NOT NULL, expires_at INTEGER NOT NULL, ip_address TEXT NOT NULL DEFAULT '', device_info TEXT NOT NULL DEFAULT '', last_seen_at INTEGER NOT NULL DEFAULT 0, login_at TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS attendance_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, session_token TEXT UNIQUE NOT NULL, student_id TEXT NOT NULL, full_name TEXT NOT NULL, institute_id TEXT NOT NULL, login_date TEXT NOT NULL, login_at TEXT NOT NULL, last_active_at TEXT NOT NULL, logout_at TEXT NOT NULL DEFAULT '', duration_seconds INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'ACTIVE', ip_address TEXT NOT NULL DEFAULT '', device_info TEXT NOT NULL DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_logs(login_date)`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_logs(student_id)`,
  `CREATE TABLE IF NOT EXISTS passage_groups (id INTEGER PRIMARY KEY AUTOINCREMENT, group_key TEXT UNIQUE NOT NULL, label TEXT NOT NULL, language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')), speed INTEGER NOT NULL CHECK(speed IN (30, 40, 50, 60)), is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS passages (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')), speed INTEGER NOT NULL CHECK(speed IN (30, 40, 50, 60)), content TEXT NOT NULL, word_count INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, passage_id INTEGER, passage_title TEXT NOT NULL, student_id TEXT NOT NULL DEFAULT '', student_name TEXT NOT NULL DEFAULT 'Guest', institute TEXT NOT NULL DEFAULT 'GENERAL', language TEXT NOT NULL, speed INTEGER NOT NULL, timed TEXT NOT NULL, elapsed_seconds INTEGER NOT NULL DEFAULT 0, marks INTEGER NOT NULL, total_marks INTEGER NOT NULL DEFAULT 40, mistakes INTEGER NOT NULL DEFAULT 0, gross_wpm INTEGER NOT NULL DEFAULT 0, net_wpm INTEGER NOT NULL DEFAULT 0, accuracy INTEGER NOT NULL DEFAULT 0, result_label TEXT NOT NULL, typed_text TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS fee_installments (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id TEXT NOT NULL, installment_no INTEGER NOT NULL, amount INTEGER NOT NULL, payment_mode TEXT NOT NULL DEFAULT 'Cash', note TEXT NOT NULL DEFAULT '', paid_at TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, institute_id TEXT NOT NULL DEFAULT 'ALL', title TEXT NOT NULL, message TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS email_questions (id INTEGER PRIMARY KEY AUTOINCREMENT, language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')), speed INTEGER NOT NULL CHECK(speed IN (30, 40)), to_email TEXT NOT NULL, cc_email TEXT NOT NULL DEFAULT '', bcc_email TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL, message TEXT NOT NULL, attachment TEXT NOT NULL DEFAULT '', attachment_2 TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS email_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, question_id INTEGER, student_id TEXT NOT NULL DEFAULT '', student_name TEXT NOT NULL DEFAULT 'Guest', institute TEXT NOT NULL DEFAULT 'GENERAL', language TEXT NOT NULL, speed INTEGER NOT NULL, to_answer TEXT NOT NULL DEFAULT '', cc_answer TEXT NOT NULL DEFAULT '', bcc_answer TEXT NOT NULL DEFAULT '', subject_answer TEXT NOT NULL DEFAULT '', message_answer TEXT NOT NULL DEFAULT '', attachment_answer TEXT NOT NULL DEFAULT '', attachment_2_answer TEXT NOT NULL DEFAULT '', marks REAL NOT NULL DEFAULT 0, total_marks REAL NOT NULL DEFAULT 5, mistakes INTEGER NOT NULL DEFAULT 0, result_label TEXT NOT NULL, breakdown_json TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`
];

const initializedDbs = new WeakSet();

async function ensureDbReady(db, env) {
  if (initializedDbs.has(db)) return;

  for (const sql of CREATE_TABLE_STATEMENTS) {
    await db.prepare(sql).run();
  }

  const colRes = (await db.prepare(`PRAGMA table_info(students)`).all()).results || [];
  const stuCols = new Set(colRes.map((c) => c.name));
  if (!stuCols.has('daily_access_minutes')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN daily_access_minutes INTEGER NOT NULL DEFAULT 0`).run();
  }
  if (!stuCols.has('daily_used_seconds')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN daily_used_seconds INTEGER NOT NULL DEFAULT 0`).run();
  }
  if (!stuCols.has('usage_date')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN usage_date TEXT NOT NULL DEFAULT ''`).run();
  }
  if (!stuCols.has('photo_data')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN photo_data TEXT NOT NULL DEFAULT ''`).run();
  }
  if (!stuCols.has('total_fees')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN total_fees INTEGER NOT NULL DEFAULT 0`).run();
  }
  if (!stuCols.has('receipt_number')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN receipt_number TEXT NOT NULL DEFAULT ''`).run();
  }
  if (!stuCols.has('receipt_date')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN receipt_date TEXT NOT NULL DEFAULT ''`).run();
  }
  if (!stuCols.has('backspace_allowed')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN backspace_allowed INTEGER NOT NULL DEFAULT 1`).run();
  }
  if (!stuCols.has('is_handicap')) {
    await db.prepare(`ALTER TABLE students ADD COLUMN is_handicap INTEGER NOT NULL DEFAULT 0`).run();
  }

  const sessColRes = (await db.prepare(`PRAGMA table_info(student_sessions)`).all()).results || [];
  const sessCols = new Set(sessColRes.map((c) => c.name));
  if (!sessCols.has('ip_address')) await db.prepare(`ALTER TABLE student_sessions ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''`).run();
  if (!sessCols.has('device_info')) await db.prepare(`ALTER TABLE student_sessions ADD COLUMN device_info TEXT NOT NULL DEFAULT ''`).run();
  if (!sessCols.has('last_seen_at')) await db.prepare(`ALTER TABLE student_sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0`).run();
  if (!sessCols.has('login_at')) await db.prepare(`ALTER TABLE student_sessions ADD COLUMN login_at TEXT NOT NULL DEFAULT ''`).run();

  const attColRes = (await db.prepare(`PRAGMA table_info(attendance_logs)`).all()).results || [];
  const attCols = new Set(attColRes.map((c) => c.name));
  if (!attCols.has('ip_address')) await db.prepare(`ALTER TABLE attendance_logs ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''`).run();
  if (!attCols.has('device_info')) await db.prepare(`ALTER TABLE attendance_logs ADD COLUMN device_info TEXT NOT NULL DEFAULT ''`).run();

  const instColRes = (await db.prepare(`PRAGMA table_info(fee_installments)`).all()).results || [];
  const instCols = new Set(instColRes.map((c) => c.name));
  if (!instCols.has('created_at')) {
    await db.prepare(`ALTER TABLE fee_installments ADD COLUMN created_at TEXT NOT NULL DEFAULT ''`).run();
  }

  const notColRes = (await db.prepare(`PRAGMA table_info(notifications)`).all()).results || [];
  const notCols = new Set(notColRes.map((c) => c.name));
  if (!notCols.has('updated_at')) {
    await db.prepare(`ALTER TABLE notifications ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''`).run();
  }

  const emQColRes = (await db.prepare(`PRAGMA table_info(email_questions)`).all()).results || [];
  const emQCols = new Set(emQColRes.map((c) => c.name));
  if (!emQCols.has('cc_email')) await db.prepare(`ALTER TABLE email_questions ADD COLUMN cc_email TEXT NOT NULL DEFAULT ''`).run();
  if (!emQCols.has('bcc_email')) await db.prepare(`ALTER TABLE email_questions ADD COLUMN bcc_email TEXT NOT NULL DEFAULT ''`).run();
  if (!emQCols.has('attachment_2')) await db.prepare(`ALTER TABLE email_questions ADD COLUMN attachment_2 TEXT NOT NULL DEFAULT ''`).run();

  const emAColRes = (await db.prepare(`PRAGMA table_info(email_attempts)`).all()).results || [];
  const emACols = new Set(emAColRes.map((c) => c.name));
  if (!emACols.has('cc_answer')) await db.prepare(`ALTER TABLE email_attempts ADD COLUMN cc_answer TEXT NOT NULL DEFAULT ''`).run();
  if (!emACols.has('bcc_answer')) await db.prepare(`ALTER TABLE email_attempts ADD COLUMN bcc_answer TEXT NOT NULL DEFAULT ''`).run();
  if (!emACols.has('attachment_2_answer')) await db.prepare(`ALTER TABLE email_attempts ADD COLUMN attachment_2_answer TEXT NOT NULL DEFAULT ''`).run();
  if (!emACols.has('breakdown_json')) await db.prepare(`ALTER TABLE email_attempts ADD COLUMN breakdown_json TEXT NOT NULL DEFAULT ''`).run();

  const now = new Date().toISOString();
  await db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('receipt_seq', '0')`).run();
  await db
    .prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online', '1')`)
    .run();
  await db
    .prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_duration_minutes', '0')`)
    .run();
  await db
    .prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online_until', '')`)
    .run();
  await db
    .prepare(
      `INSERT OR IGNORE INTO settings (key, value) VALUES ('offline_message', 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI. Please check back later.')`
    )
    .run();

  await db
    .prepare(`INSERT OR IGNORE INTO institutes (id, name, address, photo_data, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .bind('SAMARTH', 'Samarth Computer Typing Institute', 'Ashoknagar, Satpur, Nashik', DEFAULT_SAMARTH_PHOTO, now)
    .run();
  await db
    .prepare(`INSERT OR IGNORE INTO institutes (id, name, address, photo_data, updated_at) VALUES (?, ?, ?, ?, ?)`)
    .bind('SUMIT', 'Sumit Computer Typing Institute', 'Pawan Nagar, Nashik', DEFAULT_SUMIT_PHOTO, now)
    .run();

  const adminCntRow = await db.prepare('SELECT COUNT(*) AS cnt FROM users').first();
  if ((adminCntRow?.cnt || 0) === 0) {
    const defaultPwd = env.ADMIN_DEFAULT_PASSWORD || 'Surajnsk';
    await db
      .prepare('INSERT INTO users (username, password_hash, display_name, email, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind('admin', await hashPassword(defaultPwd), 'SURAJ PRAJAPATI', '', now)
      .run();
  }

  const stuCntRow = await db.prepare('SELECT COUNT(*) AS cnt FROM students').first();
  if ((stuCntRow?.cnt || 0) === 0) {
    const demoHash = await hashPassword('123456');
    const allSubJson = JSON.stringify(ALL_SUBJECTS);
    await db
      .prepare(
        'INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, is_active, created_at) VALUES (?, ?, ?, ?, ?, 7, 1, ?)'
      )
      .bind('SAMARTH101', 'Demo Student (Samarth)', 'SAMARTH', demoHash, allSubJson, now)
      .run();
    await db
      .prepare(
        'INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, is_active, created_at) VALUES (?, ?, ?, ?, ?, 7, 1, ?)'
      )
      .bind('SUMIT101', 'Demo Student (Sumit)', 'SUMIT', demoHash, allSubJson, now)
      .run();
  }

  const pasCntRow = await db.prepare('SELECT COUNT(*) AS cnt FROM passages').first();
  if ((pasCntRow?.cnt || 0) === 0) {
    for (const p of STARTER_PASSAGES) {
      await db
        .prepare(
          'INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
        )
        .bind(p.title, p.language, p.speed, p.content, countWords(p.content), now, now)
        .run();
    }
  }

  for (const g of DEFAULT_PASSAGE_GROUPS) {
    await db
      .prepare(`INSERT OR IGNORE INTO passage_groups (group_key, label, language, speed, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
      .bind(g.key, g.label, g.language, g.speed, now)
      .run();
  }

  const emailCntRow = await db.prepare('SELECT COUNT(*) AS cnt FROM email_questions').first();
  if ((emailCntRow?.cnt || 0) === 0) {
    for (const eq of STARTER_EMAIL_QUESTIONS) {
      await db
        .prepare(
          'INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
        )
        .bind(
          eq.language,
          eq.speed,
          eq.toEmail,
          eq.ccEmail || '',
          eq.bccEmail || '',
          eq.subject,
          eq.message,
          eq.attachment || '',
          eq.attachment2 || '',
          now
        )
        .run();
    }
    await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_email_40_cc_bcc_v1', '1')`).run();
  } else {
    const emMigrated = await db.prepare(`SELECT value FROM settings WHERE key = 'seed_email_40_cc_bcc_v1'`).first();
    if (!emMigrated) {
      for (const eq of STARTER_EMAIL_QUESTIONS) {
        if (eq.speed !== 40) continue;
        const existing = await db
          .prepare('SELECT id, cc_email, bcc_email, attachment_2 FROM email_questions WHERE language = ? AND speed = ? AND subject = ? LIMIT 1')
          .bind(eq.language, eq.speed, eq.subject)
          .first();
        if (!existing) {
          await db
            .prepare(
              'INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
            )
            .bind(eq.language, eq.speed, eq.toEmail, eq.ccEmail || '', eq.bccEmail || '', eq.subject, eq.message, eq.attachment || '', eq.attachment2 || '', now)
            .run();
        } else if (!existing.cc_email && !existing.bcc_email && !existing.attachment_2) {
          await db
            .prepare('UPDATE email_questions SET to_email = ?, cc_email = ?, bcc_email = ?, attachment = ?, attachment_2 = ? WHERE id = ?')
            .bind(eq.toEmail, eq.ccEmail || '', eq.bccEmail || '', eq.attachment || '', eq.attachment2 || '', existing.id)
            .run();
        }
      }
      await db.prepare(`UPDATE email_questions SET to_email = 'karale@typingexam.in' WHERE to_email = 'karale@msceia.com'`).run();
      await db.prepare(`UPDATE email_questions SET to_email = 'office@typingexam.in' WHERE to_email = 'office@msceia.com'`).run();
      await db.prepare(`UPDATE email_questions SET to_email = 'josefmumbai@typingexam.in' WHERE to_email = 'josefmumbai@msceia.com'`).run();
      await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_email_40_cc_bcc_v1', '1')`).run();
    }
  }

  const passagePacks = [
    { key: 'seed_eng30_stories_50_v1', language: 'eng', speed: 30, passages: ENGLISH_STORY_PASSAGES_50 },
    { key: 'seed_eng30_advanced_100_v1', language: 'eng', speed: 30, passages: ENGLISH_PASSAGES_30_ADV_100 },
    { key: 'seed_eng30_advanced_150_170_50_v1', language: 'eng', speed: 30, passages: ENGLISH_PASSAGES_30_ADV_150_50 },
    { key: 'seed_eng40_passages_50_v1', language: 'eng', speed: 40, passages: ENGLISH_PASSAGES_40_280 },
    { key: 'seed_eng40_advanced_250_100_v1', language: 'eng', speed: 40, passages: ENGLISH_PASSAGES_40_ADV_100 },
    { key: 'seed_eng50_passages_50_v1', language: 'eng', speed: 50, passages: ENGLISH_PASSAGES_50_350 },
    { key: 'seed_eng50_advanced_320_100_v1', language: 'eng', speed: 50, passages: ENGLISH_PASSAGES_50_ADV_100 },
    { key: 'seed_eng60_passages_150_v1', language: 'eng', speed: 60, passages: ENGLISH_PASSAGES_60_450 },
    { key: 'seed_mar30_stories_50_v1', language: 'mar', speed: 30, passages: MARATHI_STORY_PASSAGES_50 },
    { key: 'seed_mar30_advanced_180_100_v1', language: 'mar', speed: 30, passages: MARATHI_PASSAGES_30_ADV_100 },
    { key: 'seed_mar40_passages_50_v1', language: 'mar', speed: 40, passages: MARATHI_PASSAGES_40_280 },
    { key: 'seed_mar40_advanced_250_100_v1', language: 'mar', speed: 40, passages: MARATHI_PASSAGES_40_ADV_100 },
    { key: 'seed_hin30_stories_50_v1', language: 'hin', speed: 30, passages: HINDI_STORY_PASSAGES_50 },
    { key: 'seed_hin30_advanced_160_180_200_v1', language: 'hin', speed: 30, passages: HINDI_PASSAGES_30_ADV_200 },
    { key: 'seed_hin40_passages_50_v1', language: 'hin', speed: 40, passages: HINDI_PASSAGES_40_280 },
    { key: 'seed_hin40_advanced_180_200_250_v1', language: 'hin', speed: 40, passages: HINDI_PASSAGES_40_ADV_250 }
  ];
  for (const pack of passagePacks) {
    const seededRow = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(pack.key).first();
    if (seededRow && seededRow.value === '1') continue;
    const existingRows =
      (await db.prepare('SELECT title FROM passages WHERE language = ? AND speed = ?').bind(pack.language, pack.speed).all()).results || [];
    const existingTitles = new Set(existingRows.map((r) => String(r.title || '').trim().toLowerCase()));
    const pendingStmts = [];
    for (const p of pack.passages) {
      if (existingTitles.has(p.title.trim().toLowerCase())) continue;
      pendingStmts.push(
        db
          .prepare(
            'INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)'
          )
          .bind(p.title, p.language, p.speed, p.content, countWords(p.content), now, now)
      );
    }
    pendingStmts.push(db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, '1')").bind(pack.key));
    if (typeof db.batch === 'function') {
      for (let i = 0; i < pendingStmts.length; i += 25) {
        await db.batch(pendingStmts.slice(i, i + 25));
      }
    } else {
      for (const s of pendingStmts) await s.run();
    }
  }

  initializedDbs.add(db);
}

async function getPortalStatus(db) {
  const rows = (await db.prepare(`SELECT key, value FROM settings WHERE key IN ('portal_online', 'portal_duration_minutes', 'portal_online_until', 'offline_message')`).all()).results || [];
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const manualOnline = (map.portal_online ?? '1') === '1';
  const durationMinutes = Math.max(0, Number(map.portal_duration_minutes || 0) || 0);
  const rawUntil = String(map.portal_online_until || '').trim();
  const untilMs = rawUntil ? Date.parse(rawUntil) : NaN;
  let effectiveOnline = manualOnline;
  let remainingSeconds = 0;
  if (manualOnline && rawUntil && Number.isFinite(untilMs)) {
    const diffMs = untilMs - Date.now();
    if (diffMs <= 0) effectiveOnline = false;
    else remainingSeconds = Math.ceil(diffMs / 1000);
  }
  return {
    online: effectiveOnline,
    manualOnline,
    durationMinutes,
    onlineUntil: rawUntil || null,
    remainingSeconds,
    message:
      map.offline_message ||
      'Practice Portal is currently turned OFF by SURAJ PRAJAPATI. Please check back later.'
  };
}

async function readJsonBody(request) {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { status: 400 });
  }
}

async function getAdminSession(db, request) {
  const token = request.headers.get('X-Admin-Token') || '';
  if (!token) return null;
  const row = await db.prepare('SELECT token, username, expires_at FROM sessions WHERE token = ?').bind(token).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return null;
  }
  return row;
}

async function getStudentInstallments(db, studentId) {
  const res = await db
    .prepare(
      `SELECT id, student_id AS studentId, installment_no AS installmentNo, amount, payment_mode AS paymentMode, note, paid_at AS paidAt, created_at AS createdAt
       FROM fee_installments WHERE student_id = ? ORDER BY installment_no ASC, id ASC`
    )
    .bind(studentId)
    .all();
  return res.results || [];
}

async function allocateReceiptNumber(db, instituteId) {
  const row = await db.prepare(`SELECT value FROM settings WHERE key = 'receipt_seq'`).first();
  const nextSeq = (Number(row?.value || 0) || 0) + 1;
  await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('receipt_seq', ?)`).bind(String(nextSeq)).run();
  return formatReceiptNumber(instituteId, nextSeq);
}

async function syncAndFetchStudentRow(db, rowId) {
  const stu = await db
    .prepare(
      `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
              s.subjects, s.practice_minutes AS practiceMinutes,
              s.daily_access_minutes AS dailyAccessMinutes, s.daily_used_seconds AS dailyUsedSeconds,
              s.usage_date AS usageDate, s.photo_data AS photoData,
              s.total_fees AS totalFees, s.receipt_number AS receiptNumber, s.receipt_date AS receiptDate,
              s.backspace_allowed AS backspaceAllowed, s.is_handicap AS isHandicap, s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
       FROM students s JOIN institutes i ON i.id = s.institute_id WHERE s.id = ?`
    )
    .bind(rowId)
    .first();
  if (!stu) return null;
  const installments = await getStudentInstallments(db, stu.studentId);
  const feeState = computeFeeSummary(stu, installments);
  let receiptNumber = String(stu.receiptNumber || '');
  let receiptDate = String(stu.receiptDate || '');
  if (feeState.totalFees > 0 && feeState.remainingFees === 0) {
    if (!receiptNumber) {
      receiptNumber = await allocateReceiptNumber(db, stu.instituteId);
      receiptDate = new Date().toISOString();
      await db
        .prepare('UPDATE students SET receipt_number = ?, receipt_date = ? WHERE id = ?')
        .bind(receiptNumber, receiptDate, stu.id)
        .run();
    }
  } else if (receiptNumber) {
    receiptNumber = '';
    receiptDate = '';
    await db.prepare(`UPDATE students SET receipt_number = '', receipt_date = '' WHERE id = ?`).bind(stu.id).run();
  }
  const isHandicap = Number(stu.isHandicap ?? 0) !== 0;
  return {
    ...stu,
    photoData: String(stu.photoData || ''),
    isHandicap,
    practiceMinutes: examMinutesForHandicap(isHandicap),
    backspaceAllowed: Number(stu.backspaceAllowed ?? 1) !== 0,
    subjects: parseSubjects(stu.subjects),
    ...computeDailyAccessState(stu),
    fees: { ...feeState, receiptNumber, receiptDate }
  };
}

async function getActiveStudentNotifications(db, instituteId) {
  const res = await db
    .prepare(
      `SELECT id, institute_id AS instituteId, title, message, created_at AS createdAt, updated_at AS updatedAt
       FROM notifications
       WHERE is_active = 1 AND (institute_id = 'ALL' OR institute_id = ?)
       ORDER BY id DESC`
    )
    .bind(instituteId)
    .all();
  return res.results || [];
}

async function getStudentSession(db, request) {
  const token = request.headers.get('X-Student-Token') || '';
  if (!token) return null;
  const row = await db.prepare('SELECT token, student_id, institute_id, expires_at FROM student_sessions WHERE token = ?').bind(token).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(token).run();
    return null;
  }
  const stu = await db
    .prepare(
      `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
              s.subjects, s.practice_minutes AS practiceMinutes,
              s.daily_access_minutes AS dailyAccessMinutes, s.daily_used_seconds AS dailyUsedSeconds,
              s.usage_date AS usageDate, s.photo_data AS photoData,
              s.total_fees AS totalFees, s.receipt_number AS receiptNumber, s.receipt_date AS receiptDate,
              s.backspace_allowed AS backspaceAllowed, s.is_handicap AS isHandicap, s.is_active AS isActive,
              i.name AS instituteName, i.address AS instituteAddress, i.photo_data AS institutePhoto
       FROM students s
       JOIN institutes i ON i.id = s.institute_id
       WHERE s.student_id = ?`
    )
    .bind(row.student_id)
    .first();
  if (!stu || !stu.isActive) {
    await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(token).run();
    return null;
  }
  const access = computeDailyAccessState(stu);
  const synced = await syncAndFetchStudentRow(db, stu.id);
  const notifications = await getActiveStudentNotifications(db, stu.instituteId);
  const isHandicap = Number(stu.isHandicap ?? 0) !== 0;
  return {
    ...stu,
    photoData: String(stu.photoData || ''),
    isHandicap,
    practiceMinutes: examMinutesForHandicap(isHandicap),
    backspaceAllowed: Number(stu.backspaceAllowed ?? 1) !== 0,
    subjects: parseSubjects(stu.subjects),
    ...access,
    fees: synced.fees,
    notifications
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    try {
      const db = env.DB;
      if (!db) {
        return jsonRes(500, { error: 'Cloudflare D1 database binding (DB) is not configured.' });
      }
      await ensureDbReady(db, env);

      const urlObj = new URL(request.url);
      const pathname = urlObj.pathname;
      const method = request.method.toUpperCase();

      if (method === 'GET' && (pathname === '/' || pathname === '/api/health')) {
        return jsonRes(200, {
          ok: true,
          service: 'gcc-tbc-typing-api',
          developer: 'SURAJ PRAJAPATI',
          portalUrl: 'https://blacknsk22-png.github.io/',
          ...(await getPortalStatus(db))
        });
      }

      if (method === 'GET' && pathname === '/api/portal-status') {
        return jsonRes(200, await getPortalStatus(db));
      }

      const isStudentApi =
        pathname === '/api/passages' ||
        pathname === '/api/passages/random' ||
        pathname === '/api/attempts' ||
        /^\/api\/attempts\/\d+$/.test(pathname);
      if (isStudentApi) {
        const st = await getPortalStatus(db);
        if (!st.online) {
          return jsonRes(503, { error: st.message, portalOffline: true });
        }
      }

      if (method === 'GET' && pathname === '/api/stats') {
        const pCnt = await db.prepare('SELECT COUNT(*) AS cnt FROM passages WHERE is_active = 1').first();
        const aCnt = await db.prepare('SELECT COUNT(*) AS cnt FROM attempts').first();
        return jsonRes(200, { passagesCount: pCnt?.cnt || 0, attemptsCount: aCnt?.cnt || 0 });
      }

      if (method === 'GET' && pathname === '/api/institutes') {
        const res = await db
          .prepare(
            `SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt
             FROM institutes ORDER BY CASE id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END`
          )
          .all();
        return jsonRes(200, { institutes: res.results || [] });
      }

      // --- Student Auth ---
      if (method === 'POST' && pathname === '/api/student/login') {
        const st = await getPortalStatus(db);
        if (!st.online) return jsonRes(503, { error: st.message, portalOffline: true });

        const body = await readJsonBody(request);
        const instituteId = String(body.instituteId || '').trim().toUpperCase();
        const studentId = String(body.studentId || '').trim().toUpperCase();
        const password = String(body.password || '');
        if (!studentId || !password) {
          return jsonRes(400, { error: 'Student ID and Password are required.' });
        }

        const baseSql = `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                    s.password_hash AS passwordHash, s.subjects, s.practice_minutes AS practiceMinutes,
                    s.daily_access_minutes AS dailyAccessMinutes, s.daily_used_seconds AS dailyUsedSeconds,
                    s.usage_date AS usageDate, s.photo_data AS photoData,
                    s.total_fees AS totalFees, s.receipt_number AS receiptNumber, s.receipt_date AS receiptDate,
                    s.backspace_allowed AS backspaceAllowed, s.is_handicap AS isHandicap, s.is_active AS isActive,
                    i.name AS instituteName, i.address AS instituteAddress, i.photo_data AS institutePhoto
             FROM students s
             JOIN institutes i ON i.id = s.institute_id`;
        const student = instituteId
          ? await db.prepare(`${baseSql} WHERE UPPER(s.student_id) = ? AND UPPER(s.institute_id) = ?`).bind(studentId, instituteId).first()
          : await db.prepare(`${baseSql} WHERE UPPER(s.student_id) = ?`).bind(studentId).first();

        if (!student || !(await verifyPassword(password, student.passwordHash))) {
          return jsonRes(401, { error: 'Invalid Institute, Student ID, or Password.' });
        }
        if (!student.isActive) {
          return jsonRes(403, { error: 'This student ID is blocked by Admin. Contact SURAJ PRAJAPATI.' });
        }

        const cleanupStaleSessions = async (studentIdFilter = null) => {
          const nowMs = Date.now();
          const res = studentIdFilter
            ? await db
                .prepare(
                  `SELECT token, student_id AS studentId, expires_at AS expiresAt, last_seen_at AS lastSeenAt, login_at AS loginAt
                   FROM student_sessions WHERE UPPER(student_id) = ?`
                )
                .bind(String(studentIdFilter).trim().toUpperCase())
                .all()
            : await db
                .prepare(
                  `SELECT token, student_id AS studentId, expires_at AS expiresAt, last_seen_at AS lastSeenAt, login_at AS loginAt
                   FROM student_sessions`
                )
                .all();
          for (const row of res.results || []) {
            const att = await db
              .prepare('SELECT id, login_at AS loginAt, last_active_at AS lastActiveAt, duration_seconds AS durationSeconds, logout_at AS logoutAt FROM attendance_logs WHERE session_token = ?')
              .bind(row.token)
              .first();
            let lastSeenMs = Number(row.lastSeenAt || 0);
            if (!lastSeenMs && att?.lastActiveAt) {
              const p = Date.parse(att.lastActiveAt);
              if (Number.isFinite(p)) lastSeenMs = p;
            }
            if (!lastSeenMs && row.loginAt) {
              const p = Date.parse(row.loginAt);
              if (Number.isFinite(p)) lastSeenMs = p;
            }
            const expired = Number(row.expiresAt || 0) < nowMs;
            const stale = lastSeenMs > 0 && nowMs - lastSeenMs > STALE_SESSION_TIMEOUT_MS;
            if (expired || stale) {
              await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(row.token).run();
              if (att && !att.logoutAt) {
                const closeIso = lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : new Date(nowMs).toISOString();
                const loginMs = Date.parse(att.loginAt || closeIso);
                const elapsed = Number.isFinite(loginMs)
                  ? Math.max(0, Math.min(86400, Math.round((Date.parse(closeIso) - loginMs) / 1000)))
                  : 0;
                const dur = Math.max(Number(att.durationSeconds) || 0, elapsed);
                await db
                  .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'DISCONNECTED' WHERE id = ?`)
                  .bind(closeIso, closeIso, dur, att.id)
                  .run();
              }
            }
          }
        };

        const access = computeDailyAccessState(student);
        if (access.limitReached) {
          await cleanupStaleSessions(student.studentId);
          return jsonRes(403, {
            error: DAILY_TIME_EXPIRED_ERROR,
            dailyLimitReached: true,
            access
          });
        }

        await cleanupStaleSessions(student.studentId);
        const existingActive = await db
          .prepare('SELECT token, ip_address AS ipAddress, device_info AS deviceInfo, login_at AS loginAt FROM student_sessions WHERE UPPER(student_id) = ? LIMIT 1')
          .bind(student.studentId.toUpperCase())
          .first();
        if (existingActive) {
          return jsonRes(409, {
            error: ALREADY_LOGGED_IN_ERROR,
            alreadyLoggedIn: true,
            activeDevice: existingActive.deviceInfo || 'Another PC'
          });
        }

        const ipAddress = extractClientIp((name) => request.headers.get(name), '');
        const deviceInfo = parseDeviceInfo(request.headers.get('user-agent') || '');
        const token = randomHex(24);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const todayIst = getIstDateStr(nowMs);
        const expiresAt = nowMs + SESSION_TTL_MS;
        await db
          .prepare(
            `INSERT INTO student_sessions (token, student_id, institute_id, expires_at, ip_address, device_info, last_seen_at, login_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(token, student.studentId, student.instituteId, expiresAt, ipAddress, deviceInfo, nowMs, nowIso)
          .run();

        await db
          .prepare(
            `INSERT INTO attendance_logs (session_token, student_id, full_name, institute_id, login_date, login_at, last_active_at, logout_at, duration_seconds, status, ip_address, device_info)
             VALUES (?, ?, ?, ?, ?, ?, ?, '', 0, 'ACTIVE', ?, ?)`
          )
          .bind(token, student.studentId, student.fullName, student.instituteId, todayIst, nowIso, nowIso, ipAddress, deviceInfo)
          .run();

        const synced = await syncAndFetchStudentRow(db, student.id);
        const notifications = await getActiveStudentNotifications(db, student.instituteId);

        return jsonRes(200, {
          ok: true,
          studentToken: token,
          student: {
            studentId: student.studentId,
            fullName: student.fullName,
            instituteId: student.instituteId,
            instituteName: student.instituteName,
            instituteAddress: student.instituteAddress,
            institutePhoto: student.institutePhoto,
            photoData: String(student.photoData || ''),
            isHandicap: Number(student.isHandicap ?? 0) !== 0,
            practiceMinutes: examMinutesForHandicap(Number(student.isHandicap ?? 0) !== 0),
            backspaceAllowed: Number(student.backspaceAllowed ?? 1) !== 0,
            subjects: parseSubjects(student.subjects),
            ...access,
            fees: synced.fees,
            notifications
          }
        });
      }

      if (method === 'POST' && pathname === '/api/student/logout') {
        const token = request.headers.get('X-Student-Token') || '';
        if (token) {
          await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(token).run();
          const attRow = await db
            .prepare('SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE session_token = ?')
            .bind(token)
            .first();
          if (attRow) {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const elapsed = Math.max(0, Math.min(86400, Math.round((nowMs - Date.parse(attRow.loginAt || nowIso)) / 1000)));
            const dur = Math.max(Number(attRow.durationSeconds) || 0, elapsed);
            await db
              .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'LOGGED_OUT' WHERE id = ?`)
              .bind(nowIso, nowIso, dur, attRow.id)
              .run();
          }
        }
        return jsonRes(200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/student/me') {
        const stu = await getStudentSession(db, request);
        if (!stu) return jsonRes(401, { authenticated: false });
        const stuToken = request.headers.get('X-Student-Token') || '';
        if (stuToken) {
          await db.prepare('UPDATE student_sessions SET last_seen_at = ? WHERE token = ?').bind(Date.now(), stuToken).run();
        }
        if (stu.limitReached) {
          if (stuToken) {
            await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(stuToken).run();
            const nowIso = new Date().toISOString();
            await db
              .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, status = 'AUTO_CLOSED' WHERE session_token = ? AND logout_at = ''`)
              .bind(nowIso, nowIso, stuToken)
              .run();
          }
          return jsonRes(403, {
            authenticated: false,
            dailyLimitReached: true,
            error: DAILY_TIME_EXPIRED_ERROR
          });
        }
        return jsonRes(200, { authenticated: true, student: stu });
      }

      if (method === 'POST' && pathname === '/api/student/ping') {
        const stu = await getStudentSession(db, request);
        if (!stu) return jsonRes(401, { error: 'Student login required or logged out by Admin.', loginRequired: true });
        const body = await readJsonBody(request);
        const delta = Math.max(0, Math.min(45, Math.round(Number(body.deltaSeconds || 0))));
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const todayIst = getIstDateStr(nowMs);
        const stuToken = request.headers.get('X-Student-Token') || '';
        if (stuToken) {
          await db.prepare('UPDATE student_sessions SET last_seen_at = ? WHERE token = ?').bind(nowMs, stuToken).run();
          const attRow = await db
            .prepare('SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE session_token = ?')
            .bind(stuToken)
            .first();
          if (attRow) {
            const elapsed = Math.max(0, Math.min(86400, Math.round((nowMs - Date.parse(attRow.loginAt || nowIso)) / 1000)));
            const nextDur = Math.max((Number(attRow.durationSeconds) || 0) + delta, elapsed);
            await db
              .prepare(`UPDATE attendance_logs SET last_active_at = ?, duration_seconds = ? WHERE id = ?`)
              .bind(nowIso, Math.min(86400, nextDur), attRow.id)
              .run();
          }
        }
        const nextUsed = stu.usageDate === todayIst ? stu.dailyUsedSeconds + delta : delta;
        if (delta > 0 || stu.usageDate !== todayIst) {
          await db
            .prepare('UPDATE students SET daily_used_seconds = ?, usage_date = ? WHERE student_id = ?')
            .bind(nextUsed, todayIst, stu.studentId)
            .run();
        }
        const access = computeDailyAccessState({
          dailyAccessMinutes: stu.dailyAccessMinutes,
          dailyUsedSeconds: nextUsed,
          usageDate: todayIst
        });
        if (access.limitReached) {
          if (stuToken) {
            await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(stuToken).run();
            await db
              .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, status = 'AUTO_CLOSED' WHERE session_token = ? AND logout_at = ''`)
              .bind(nowIso, nowIso, stuToken)
              .run();
          }
          return jsonRes(403, {
            error: DAILY_TIME_EXPIRED_ERROR,
            dailyLimitReached: true,
            access
          });
        }
        const notifications = await getActiveStudentNotifications(db, stu.instituteId);
        return jsonRes(200, { ok: true, access, notifications });
      }

      // --- Student Protected Practice APIs ---
      let activeStudent = null;
      let activeAdmin = null;
      if (isStudentApi) {
        activeStudent = await getStudentSession(db, request);
        activeAdmin = await getAdminSession(db, request);
        if (!activeStudent && !activeAdmin) {
          return jsonRes(401, { error: 'Student login required.', loginRequired: true });
        }
      }
      const isStrictStudent = Boolean(activeStudent && !activeAdmin);
      if (isStrictStudent && activeStudent.limitReached && (pathname === '/api/passages' || pathname === '/api/passages/random')) {
        return jsonRes(403, {
          error: `Aaj ka aapka ${formatDailyHoursLabel(activeStudent.dailyAccessMinutes)} online practice time poora ho gaya hai. Kal wapas login karein ya Admin SURAJ PRAJAPATI se time badhwayein.`,
          dailyLimitReached: true
        });
      }
      const hasSubject = (lang, spd) =>
        !isStrictStudent || parseSubjects(activeStudent.subjects).includes(`${lang}-${spd}`);

      if (method === 'GET' && pathname === '/api/passages') {
        const language = urlObj.searchParams.get('language');
        const speed = urlObj.searchParams.get('speed');
        const clauses = ['is_active = 1'];
        const params = [];
        if (language && VALID_LANGUAGES.has(language)) {
          clauses.push('language = ?');
          params.push(language);
        }
        if (speed && VALID_SPEEDS.has(Number(speed))) {
          clauses.push('speed = ?');
          params.push(Number(speed));
        }
        if (language && speed && !hasSubject(language, Number(speed))) {
          return jsonRes(403, { error: 'This subject is not assigned to your Student ID.' });
        }
        const rows =
          (
            await db
              .prepare(
                `SELECT id, title, language, speed, word_count AS wordCount, created_at AS createdAt
                 FROM passages WHERE ${clauses.join(' AND ')} ORDER BY id DESC`
              )
              .bind(...params)
              .all()
          ).results || [];
        const filtered = rows.filter((p) => hasSubject(p.language, p.speed));
        const hlRows =
          (
            await db
              .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at', 'passage_highlight_student_overrides')`)
              .all()
          ).results || [];
        const hlMap = Object.fromEntries(hlRows.map((r) => [r.key, r.value]));
        const globalHlEnabled = (hlMap.passage_status_highlight ?? '1') !== '0';
        const globalHlResetAt = String(hlMap.passage_highlight_reset_at || '').trim();
        let hlOverrides = {};
        try {
          const parsed = JSON.parse(hlMap.passage_highlight_student_overrides || '{}');
          if (parsed && typeof parsed === 'object') hlOverrides = parsed;
        } catch {
          hlOverrides = {};
        }
        const stuKey = String(activeStudent?.studentId || '').trim().toUpperCase();
        const stuOv = stuKey && hlOverrides[stuKey] && typeof hlOverrides[stuKey] === 'object' ? hlOverrides[stuKey] : null;
        const highlightEnabled = stuOv && stuOv.enabled !== undefined ? Boolean(stuOv.enabled) : globalHlEnabled;
        const highlightResetAt = stuOv && stuOv.resetAt !== undefined ? String(stuOv.resetAt || '').trim() : globalHlResetAt;

        const statusByPid = new Map();
        if (highlightEnabled && activeStudent?.studentId) {
          const attStmt = highlightResetAt
            ? db
                .prepare(
                  `SELECT passage_id AS passageId, result_label AS resultLabel
                   FROM attempts WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL AND created_at >= ?`
                )
                .bind(activeStudent.studentId, highlightResetAt)
            : db
                .prepare(
                  `SELECT passage_id AS passageId, result_label AS resultLabel
                   FROM attempts WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL`
                )
                .bind(activeStudent.studentId);
          const attRes = await attStmt.all();
          for (const a of attRes.results || []) {
            const pid = Number(a.passageId);
            if (!pid) continue;
            const prev = statusByPid.get(pid) || { status: '', count: 0 };
            const isPass = String(a.resultLabel || '').trim().toUpperCase().startsWith('PASS');
            statusByPid.set(pid, {
              status: isPass || prev.status === 'PASS' ? 'PASS' : 'FAIL',
              count: prev.count + 1
            });
          }
        }
        let lastAttemptedPassageId = 0;
        if (activeStudent?.studentId) {
          const lastRow =
            language && speed
              ? await db
                  .prepare(
                    `SELECT passage_id AS passageId FROM attempts
                     WHERE UPPER(student_id) = UPPER(?) AND language = ? AND speed = ? AND passage_id IS NOT NULL
                     ORDER BY id DESC LIMIT 1`
                  )
                  .bind(activeStudent.studentId, language, Number(speed))
                  .first()
              : await db
                  .prepare(
                    `SELECT passage_id AS passageId FROM attempts
                     WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL
                     ORDER BY id DESC LIMIT 1`
                  )
                  .bind(activeStudent.studentId)
                  .first();
          lastAttemptedPassageId = Number(lastRow?.passageId || 0);
        }
        return jsonRes(200, {
          highlightEnabled,
          lastAttemptedPassageId,
          passages: filtered.map((p) => {
            const st = statusByPid.get(Number(p.id));
            return {
              ...p,
              attemptStatus: st ? st.status : '',
              attemptCount: st ? st.count : 0
            };
          })
        });
      }

      if (method === 'GET' && pathname === '/api/passages/random') {
        const language = urlObj.searchParams.get('language') || 'eng';
        const speed = Number(urlObj.searchParams.get('speed') || 30);
        const passageId = urlObj.searchParams.get('passageId');
        const excludeId = Number(urlObj.searchParams.get('excludeId') || 0);
        if (!hasSubject(language, speed)) {
          return jsonRes(403, { error: 'This subject is not assigned to your Student ID.' });
        }

        let passage = null;
        if (passageId) {
          const cand = await db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount
               FROM passages WHERE id = ? AND is_active = 1`
            )
            .bind(Number(passageId))
            .first();
          if (cand && !hasSubject(cand.language, cand.speed)) {
            return jsonRes(403, { error: 'This passage subject is not assigned to your Student ID.' });
          }
          passage = cand || null;
        }

        if (!passage) {
          let pool =
            (
              await db
                .prepare(
                  `SELECT id, title, language, speed, content, word_count AS wordCount
                   FROM passages WHERE is_active = 1 AND language = ? AND speed = ?`
                )
                .bind(language, speed)
                .all()
            ).results || [];
          if (pool.length > 1 && excludeId) pool = pool.filter((p) => p.id !== excludeId);
          if (pool.length === 0) {
            const fallback =
              (
                await db
                  .prepare(
                    `SELECT id, title, language, speed, content, word_count AS wordCount
                     FROM passages WHERE is_active = 1 AND language = ?`
                  )
                  .bind(language)
                  .all()
              ).results || [];
            pool = fallback.filter((p) => hasSubject(p.language, p.speed));
          }
          if (pool.length > 0) passage = pool[Math.floor(Math.random() * pool.length)];
        }
        if (!passage) return jsonRes(404, { error: 'No passage available for this selection yet.' });
        return jsonRes(200, { passage });
      }

      if (method === 'POST' && pathname === '/api/attempts') {
        const body = await readJsonBody(request);
        const passageId = Number(body.passageId);
        const passage = await db
          .prepare('SELECT id, title, language, speed, content FROM passages WHERE id = ?')
          .bind(passageId)
          .first();
        if (!passage) return jsonRes(404, { error: 'Passage not found.' });
        if (!hasSubject(passage.language, passage.speed)) {
          return jsonRes(403, { error: 'This subject is not assigned to your Student ID.' });
        }

        const typedText = String(body.typedText ?? '');
        const timed = body.timed === 'yes' ? 'yes' : 'no';
        const elapsedSeconds = Math.max(0, Math.round(Number(body.elapsedSeconds || 0)));
        const studentId = activeStudent ? activeStudent.studentId : 'ADMIN';
        const studentName = activeStudent ? activeStudent.fullName : 'Admin Preview';
        const institute = activeStudent ? activeStudent.instituteId : 'SAMARTH';
        const evaluation = evaluatePassage(passage.content, typedText, 40, 1, elapsedSeconds);
        const now = new Date().toISOString();

        const info = await db
          .prepare(
            `INSERT INTO attempts (passage_id, passage_title, student_id, student_name, institute, language, speed, timed, elapsed_seconds, marks, total_marks, mistakes, gross_wpm, net_wpm, accuracy, result_label, typed_text, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            passage.id,
            passage.title,
            studentId,
            studentName,
            institute,
            passage.language,
            passage.speed,
            timed,
            elapsedSeconds,
            evaluation.marks,
            evaluation.totalMarks,
            evaluation.mistakes,
            evaluation.grossWpm,
            evaluation.netWpm,
            evaluation.accuracy,
            evaluation.resultLabel,
            typedText,
            now
          )
          .run();

        return jsonRes(201, {
          attemptId: Number(info.meta?.last_row_id ?? info.lastInsertRowid),
          passage,
          evaluation
        });
      }

      const attemptMatch = pathname.match(/^\/api\/attempts\/(\d+)$/);
      if (method === 'GET' && attemptMatch) {
        const row = await db
          .prepare(
            `SELECT id, passage_id AS passageId, passage_title AS passageTitle,
                    student_id AS studentId, student_name AS studentName, institute, language, speed, timed,
                    elapsed_seconds AS elapsedSeconds, marks, total_marks AS totalMarks,
                    mistakes, gross_wpm AS grossWpm, net_wpm AS netWpm, accuracy,
                    result_label AS resultLabel, typed_text AS typedText, created_at AS createdAt
             FROM attempts WHERE id = ?`
          )
          .bind(Number(attemptMatch[1]))
          .first();
        if (!row) return jsonRes(404, { error: 'Attempt not found.' });
        const passage = await db.prepare('SELECT content FROM passages WHERE id = ?').bind(row.passageId).first();
        const questionText = passage ? passage.content : '';
        const evaluation = evaluatePassage(questionText, row.typedText, row.totalMarks, 1, row.elapsedSeconds);
        return jsonRes(200, { attempt: row, questionText, evaluation });
      }

      // --- Admin Auth ---
      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJsonBody(request);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const user = await db
          .prepare('SELECT username, password_hash, display_name FROM users WHERE username = ?')
          .bind(username)
          .first();
        if (!user || !(await verifyPassword(password, user.password_hash))) {
          return jsonRes(401, { error: 'Invalid username or password.' });
        }
        const token = randomHex(24);
        await db
          .prepare('INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)')
          .bind(token, user.username, Date.now() + SESSION_TTL_MS)
          .run();
        return jsonRes(200, { ok: true, adminToken: token, username: user.username, displayName: user.display_name });
      }

      if (method === 'POST' && pathname === '/api/admin/logout') {
        const token = request.headers.get('X-Admin-Token') || '';
        if (token) await db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
        return jsonRes(200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/admin/me') {
        const session = await getAdminSession(db, request);
        if (!session) return jsonRes(401, { authenticated: false });
        const user = await db.prepare('SELECT username, display_name FROM users WHERE username = ?').bind(session.username).first();
        return jsonRes(200, {
          authenticated: true,
          username: user?.username || session.username,
          displayName: user?.display_name || 'SURAJ PRAJAPATI'
        });
      }

      // --- Protected Admin APIs ---
      if (pathname.startsWith('/api/admin/')) {
        const session = await getAdminSession(db, request);
        if (!session) return jsonRes(401, { error: 'Admin authentication required.' });

        if (method === 'GET' && pathname === '/api/admin/cloud-status') {
          return jsonRes(200, {
            mode: 'server',
            configured: true,
            dirty: false,
            message: 'Cloudflare Worker + D1 Cloud Database connected! Har PC/mobile par real-time save aur sync ho raha hai.'
          });
        }

        if (method === 'POST' && pathname === '/api/admin/portal-status') {
          const body = await readJsonBody(request);
          const isOnline = Boolean(body.online);
          const rawDur = body.durationMinutes === undefined ? 0 : Math.round(Number(body.durationMinutes));
          const durationMinutes = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(10080, rawDur) : 0;
          let onlineUntil = '';
          if (isOnline) {
            if (body.onlineUntil) onlineUntil = String(body.onlineUntil);
            else if (durationMinutes > 0) onlineUntil = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
          }
          await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online', ?)`).bind(isOnline ? '1' : '0').run();
          await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_duration_minutes', ?)`).bind(String(durationMinutes)).run();
          await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online_until', ?)`).bind(onlineUntil).run();
          if (body.message !== undefined) {
            const msg = String(body.message || '').trim() || 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI.';
            await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('offline_message', ?)`).bind(msg).run();
          }
          return jsonRes(200, await getPortalStatus(db));
        }

        if (pathname === '/api/admin/passage-highlight-settings') {
          const readHl = async () => {
            const hlRows =
              (
                await db
                  .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at')`)
                  .all()
              ).results || [];
            const hlMap = Object.fromEntries(hlRows.map((r) => [r.key, r.value]));
            return {
              enabled: (hlMap.passage_status_highlight ?? '1') !== '0',
              resetAt: String(hlMap.passage_highlight_reset_at || '').trim()
            };
          };
          if (method === 'GET') return jsonRes(200, await readHl());
          if (method === 'POST') {
            const body = await readJsonBody(request);
            if (body.enabled !== undefined) {
              await db
                .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_status_highlight', ?)`)
                .bind(body.enabled ? '1' : '0')
                .run();
            }
            if (body.resetNow) {
              await db
                .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_reset_at', ?)`)
                .bind(new Date().toISOString())
                .run();
            } else if (body.restoreAll) {
              await db
                .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_reset_at', '')`)
                .run();
            }
            return jsonRes(200, await readHl());
          }
        }

        if (method === 'POST' && pathname === '/api/admin/change-password') {
          const body = await readJsonBody(request);
          const currentPassword = String(body.currentPassword || '');
          const newUsername = String(body.newUsername || '').trim();
          const newPassword = String(body.newPassword || '');
          const user = await db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').bind(session.username).first();
          if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
            return jsonRes(400, { error: 'Current password is incorrect.' });
          }
          if (newUsername && newUsername.length < 3) return jsonRes(400, { error: 'New User ID must be at least 3 characters.' });
          if (newPassword && newPassword.length < 4) return jsonRes(400, { error: 'New password must be at least 4 characters.' });
          const targetUsername = newUsername || user.username;
          if (!newPassword && targetUsername === user.username) {
            return jsonRes(400, { error: 'Enter a new password or new User ID.' });
          }
          if (newPassword) {
            await db.prepare('UPDATE users SET username = ?, password_hash = ? WHERE id = ?').bind(targetUsername, await hashPassword(newPassword), user.id).run();
          } else {
            await db.prepare('UPDATE users SET username = ? WHERE id = ?').bind(targetUsername, user.id).run();
          }
          if (targetUsername !== user.username) {
            await db.prepare('UPDATE sessions SET username = ? WHERE username = ?').bind(targetUsername, user.username).run();
          }
          return jsonRes(200, { ok: true, username: targetUsername });
        }

        if (method === 'GET' && pathname === '/api/admin/institutes') {
          const res = await db
            .prepare(
              `SELECT i.id, i.name, i.address, i.photo_data AS photoData, i.updated_at AS updatedAt,
                      (SELECT COUNT(*) FROM students s WHERE s.institute_id = i.id) AS studentCount
               FROM institutes i
               ORDER BY CASE i.id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END, i.id ASC`
            )
            .all();
          return jsonRes(200, { institutes: res.results || [] });
        }

        if (method === 'POST' && pathname === '/api/admin/institutes') {
          const body = await readJsonBody(request);
          const id = String(body.id || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          const name = String(body.name || '').trim();
          const address = String(body.address || '').trim();
          const photoData = body.photoData ? String(body.photoData) : '';
          if (!id || id.length < 2 || id.length > 24) {
            return jsonRes(400, { error: 'Institute Code/ID must be 2–24 characters (A-Z, 0-9, _ or -).' });
          }
          if (!name || !address) {
            return jsonRes(400, { error: 'Institute Name and Address are required.' });
          }
          const dup = await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(id).first();
          if (dup) {
            return jsonRes(409, { error: `Institute ID "${id}" already exists.` });
          }
          const now = new Date().toISOString();
          await db
            .prepare('INSERT INTO institutes (id, name, address, photo_data, updated_at) VALUES (?, ?, ?, ?, ?)')
            .bind(id, name, address, photoData, now)
            .run();
          const institute = await db
            .prepare(
              `SELECT i.id, i.name, i.address, i.photo_data AS photoData, i.updated_at AS updatedAt, 0 AS studentCount
               FROM institutes i WHERE i.id = ?`
            )
            .bind(id)
            .first();
          return jsonRes(201, { institute });
        }

        const adminInstMatch = pathname.match(/^\/api\/admin\/institutes\/([A-Za-z0-9_-]+)$/);
        if (method === 'DELETE' && adminInstMatch) {
          const instId = adminInstMatch[1].toUpperCase();
          const existing = await db.prepare('SELECT * FROM institutes WHERE id = ?').bind(instId).first();
          if (!existing) return jsonRes(404, { error: 'Institute not found.' });
          const stuCnt = await db.prepare('SELECT COUNT(*) AS cnt FROM students WHERE UPPER(institute_id) = ?').bind(instId).first();
          if ((stuCnt?.cnt || 0) > 0) {
            return jsonRes(409, {
              error: `Cannot delete "${instId}" because ${stuCnt.cnt} student(s) are assigned to it. Pehle un students ka institute change ya delete karein.`
            });
          }
          await db.prepare('DELETE FROM notifications WHERE UPPER(institute_id) = ?').bind(instId).run();
          await db.prepare('DELETE FROM institutes WHERE id = ?').bind(instId).run();
          return jsonRes(200, { ok: true, deletedId: instId });
        }
        if (method === 'PUT' && adminInstMatch) {
          const instId = adminInstMatch[1].toUpperCase();
          const existing = await db.prepare('SELECT * FROM institutes WHERE id = ?').bind(instId).first();
          if (!existing) return jsonRes(404, { error: 'Institute not found.' });
          const body = await readJsonBody(request);
          const name = String(body.name ?? existing.name).trim();
          const address = String(body.address ?? existing.address).trim();
          const photoData = body.photoData !== undefined ? String(body.photoData) : existing.photo_data;
          if (!name || !address) return jsonRes(400, { error: 'Institute name and address are required.' });
          const now = new Date().toISOString();
          await db.prepare('UPDATE institutes SET name = ?, address = ?, photo_data = ?, updated_at = ? WHERE id = ?').bind(name, address, photoData, now, instId).run();
          const institute = await db.prepare('SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt FROM institutes WHERE id = ?').bind(instId).first();
          return jsonRes(200, { institute });
        }

        if (method === 'GET' && pathname === '/api/admin/students') {
          const instituteId = (urlObj.searchParams.get('instituteId') || '').trim().toUpperCase();
          const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const clauses = ['1 = 1'];
          const params = [];
          if (instituteId) {
            clauses.push('s.institute_id = ?');
            params.push(instituteId);
          }
          if (q) {
            clauses.push('(LOWER(s.student_id) LIKE ? OR LOWER(s.full_name) LIKE ?)');
            params.push(`%${q}%`, `%${q}%`);
          }
          const rows =
            (
              await db
                .prepare(
                  `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                          s.subjects, s.practice_minutes AS practiceMinutes,
                          s.daily_access_minutes AS dailyAccessMinutes, s.daily_used_seconds AS dailyUsedSeconds,
                          s.usage_date AS usageDate, s.photo_data AS photoData,
                          s.total_fees AS totalFees, s.receipt_number AS receiptNumber, s.receipt_date AS receiptDate,
                          s.backspace_allowed AS backspaceAllowed, s.is_handicap AS isHandicap, s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
                   FROM students s JOIN institutes i ON i.id = s.institute_id
                   WHERE ${clauses.join(' AND ')} ORDER BY s.id DESC`
                )
                .bind(...params)
                .all()
            ).results || [];
          const allInsts =
            (
              await db
                .prepare(
                  `SELECT id, student_id AS studentId, installment_no AS installmentNo, amount, payment_mode AS paymentMode, note, paid_at AS paidAt, created_at AS createdAt
                   FROM fee_installments ORDER BY installment_no ASC, id ASC`
                )
                .all()
            ).results || [];
          const byStu = new Map();
          for (const inst of allInsts) {
            if (!byStu.has(inst.studentId)) byStu.set(inst.studentId, []);
            byStu.get(inst.studentId).push(inst);
          }
          const hlRows =
            (
              await db
                .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at', 'passage_highlight_student_overrides')`)
                .all()
            ).results || [];
          const hlMap = Object.fromEntries(hlRows.map((r) => [r.key, r.value]));
          const globalHlEnabled = (hlMap.passage_status_highlight ?? '1') !== '0';
          const globalHlResetAt = String(hlMap.passage_highlight_reset_at || '').trim();
          let hlOverrides = {};
          try {
            const parsed = JSON.parse(hlMap.passage_highlight_student_overrides || '{}');
            if (parsed && typeof parsed === 'object') hlOverrides = parsed;
          } catch {
            hlOverrides = {};
          }
          return jsonRes(200, {
            students: rows.map((s) => {
              const sk = String(s.studentId || '').trim().toUpperCase();
              const ov = hlOverrides[sk] && typeof hlOverrides[sk] === 'object' ? hlOverrides[sk] : null;
              const hlEnabled = ov && ov.enabled !== undefined ? Boolean(ov.enabled) : globalHlEnabled;
              const hlResetAt = ov && ov.resetAt !== undefined ? String(ov.resetAt || '').trim() : globalHlResetAt;
              return {
                ...s,
                photoData: String(s.photoData || ''),
                isHandicap: Number(s.isHandicap ?? 0) !== 0,
                practiceMinutes: examMinutesForHandicap(Number(s.isHandicap ?? 0) !== 0),
                backspaceAllowed: Number(s.backspaceAllowed ?? 1) !== 0,
                subjects: parseSubjects(s.subjects),
                ...computeDailyAccessState(s),
                fees: computeFeeSummary(s, byStu.get(s.studentId) || []),
                highlightState: {
                  enabled: hlEnabled,
                  resetAt: hlResetAt,
                  hasOverride: Boolean(ov)
                }
              };
            })
          });
        }

        const stuHlMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/passage-highlight$/);
        if (method === 'POST' && stuHlMatch) {
          const targetSid = decodeURIComponent(stuHlMatch[1]).trim().toUpperCase();
          if (!targetSid) return jsonRes(400, { error: 'Student ID required.' });
          const body = await readJsonBody(request);
          const hlRow = await db
            .prepare(`SELECT value FROM settings WHERE key = 'passage_highlight_student_overrides'`)
            .first();
          let hlOverrides = {};
          try {
            const parsed = JSON.parse(hlRow?.value || '{}');
            if (parsed && typeof parsed === 'object') hlOverrides = parsed;
          } catch {
            hlOverrides = {};
          }
          const prev = hlOverrides[targetSid] && typeof hlOverrides[targetSid] === 'object' ? { ...hlOverrides[targetSid] } : {};
          if (body.enabled !== undefined) prev.enabled = Boolean(body.enabled);
          if (body.resetNow) prev.resetAt = new Date().toISOString();
          else if (body.restoreAll) prev.resetAt = '';
          hlOverrides[targetSid] = prev;
          await db
            .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_student_overrides', ?)`)
            .bind(JSON.stringify(hlOverrides))
            .run();
          return jsonRes(200, { ok: true, studentId: targetSid, override: prev });
        }

        if (method === 'POST' && pathname === '/api/admin/students') {
          const body = await readJsonBody(request);
          const studentId = String(body.studentId || '').trim().toUpperCase();
          const fullName = String(body.fullName || '').trim();
          const instituteId = String(body.instituteId || '').trim().toUpperCase();
          const password = String(body.password || '');
          const subjects = normalizeSubjects(body.subjects);
          const isHandicap = parseHandicapStatus(body.isHandicap, 0);
          const practiceMinutes = examMinutesForHandicap(isHandicap);
          const rawDaily = Math.round(Number(body.dailyAccessMinutes ?? 0));
          const dailyAccessMinutes = Number.isFinite(rawDaily) && rawDaily > 0 ? Math.min(1440, rawDaily) : 0;
          const backspaceAllowed = parseBackspaceAllowed(body.backspaceAllowed, 0);
          const photoData = typeof body.photoData === 'string' ? body.photoData.trim() : '';
          const totalFees = Math.max(0, Math.round(Number(body.totalFees ?? 0) || 0));
          const initialPaidAmount = Math.max(0, Math.round(Number(body.initialPaidAmount ?? 0) || 0));
          const initialPaymentMode = String(body.initialPaymentMode || 'Cash').trim() || 'Cash';
          const initialNote = String(body.initialNote || 'First Installment').trim();
          if (studentId.length < 3 || !fullName || password.length < 4) {
            return jsonRes(400, { error: 'Valid Student ID (min 3 chars), Full Name & Password (min 4 chars) required.' });
          }
          if (subjects.length === 0) return jsonRes(400, { error: 'Select at least one subject for this student.' });
          if (initialPaidAmount > totalFees) {
            return jsonRes(400, { error: 'Initial paid fees cannot exceed Total Fees.' });
          }
          const instExists = await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(instituteId).first();
          if (!instExists) return jsonRes(400, { error: 'Invalid institute selected.' });
          const dup = await db.prepare('SELECT id FROM students WHERE UPPER(student_id) = ?').bind(studentId).first();
          if (dup) return jsonRes(409, { error: `Student ID "${studentId}" already exists.` });
          const now = new Date().toISOString();
          const info = await db
            .prepare(
              `INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, receipt_number, receipt_date, backspace_allowed, is_handicap, is_active, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '', '', ?, ?, 1, ?)`
            )
            .bind(studentId, fullName, instituteId, await hashPassword(password), JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, getIstDateStr(), photoData, totalFees, backspaceAllowed, isHandicap, now)
            .run();
          const rowId = Number(info.meta?.last_row_id ?? info.lastInsertRowid);
          if (initialPaidAmount > 0) {
            await db
              .prepare(
                `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at, created_at)
                 VALUES (?, 1, ?, ?, ?, ?, ?)`
              )
              .bind(studentId, initialPaidAmount, initialPaymentMode, initialNote, now, now)
              .run();
          }
          const student = await syncAndFetchStudentRow(db, rowId);
          return jsonRes(201, { student });
        }

        if (method === 'POST' && pathname === '/api/admin/students/bulk') {
          const body = await readJsonBody(request);
          const items = Array.isArray(body.students) ? body.students : [];
          if (items.length === 0) return jsonRes(400, { error: 'Provide a non-empty students array.' });
          const mode = body.mode === 'update' ? 'update' : 'skip';
          const now = new Date().toISOString();
          let inserted = 0;
          let updated = 0;
          let skipped = 0;
          const errors = [];

          for (let idx = 0; idx < items.length; idx++) {
            const raw = items[idx] || {};
            const studentId = String(raw.studentId || '').trim().toUpperCase();
            const fullName = String(raw.fullName || '').trim();
            const instituteId = String(raw.instituteId || 'SAMARTH').trim().toUpperCase();
            const password = String(raw.password || '');
            const subjects = normalizeSubjects(raw.subjects);
            const rawDaily = Math.round(Number(raw.dailyAccessMinutes ?? 0));
            const dailyAccessMinutes = Number.isFinite(rawDaily) && rawDaily > 0 ? Math.min(1440, rawDaily) : 0;
            const backspaceAllowed = parseBackspaceAllowed(raw.backspaceAllowed, 0);
            const isHandicap = parseHandicapStatus(raw.isHandicap, 0);
            const practiceMinutes = examMinutesForHandicap(isHandicap);
            const totalFees = Math.max(0, Math.round(Number(raw.totalFees ?? 0) || 0));
            const initialPaidAmount = Math.max(0, Math.round(Number(raw.initialPaidAmount ?? 0) || 0));
            const initialPaymentMode = String(raw.initialPaymentMode || 'Cash').trim() || 'Cash';
            const isActive = raw.isActive === undefined ? 1 : raw.isActive ? 1 : 0;

            if (studentId.length < 3 || !fullName) {
              errors.push(`Row ${idx + 1}: Valid Student ID (min 3 chars) & Full Name required.`);
              continue;
            }
            const instExists = await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(instituteId).first();
            if (!instExists) {
              errors.push(`Row ${idx + 1} (${studentId}): Invalid institute "${instituteId}".`);
              continue;
            }
            if (subjects.length === 0) {
              errors.push(`Row ${idx + 1} (${studentId}): At least one valid subject required.`);
              continue;
            }

            const existing = await db.prepare('SELECT * FROM students WHERE UPPER(student_id) = ?').bind(studentId).first();
            if (existing) {
              if (mode !== 'update') {
                skipped++;
                continue;
              }
              if (password && password.length < 4) {
                errors.push(`Row ${idx + 1} (${studentId}): Password must be at least 4 characters.`);
                continue;
              }
              const nextHash = password ? await hashPassword(password) : existing.password_hash;
              await db
                .prepare(`UPDATE students SET full_name = ?, institute_id = ?, password_hash = ?, subjects = ?, practice_minutes = ?, daily_access_minutes = ?, total_fees = ?, backspace_allowed = ?, is_handicap = ?, is_active = ? WHERE id = ?`)
                .bind(fullName, instituteId, nextHash, JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, totalFees, backspaceAllowed, isHandicap, isActive, existing.id)
                .run();
              if (!isActive) await db.prepare('DELETE FROM student_sessions WHERE student_id = ?').bind(existing.student_id).run();
              await syncAndFetchStudentRow(db, existing.id);
              updated++;
              continue;
            }

            if (password.length < 4) {
              errors.push(`Row ${idx + 1} (${studentId}): Password must be at least 4 characters.`);
              continue;
            }
            if (initialPaidAmount > 0 && totalFees <= 0) {
              errors.push(`Row ${idx + 1} (${studentId}): Enter Total Fees before Paid Fees.`);
              continue;
            }
            if (initialPaidAmount > totalFees) {
              errors.push(`Row ${idx + 1} (${studentId}): Paid Fees cannot exceed Total Fees.`);
              continue;
            }

            const info = await db
              .prepare(
                `INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, receipt_number, receipt_date, backspace_allowed, is_handicap, is_active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, '', ?, '', '', ?, ?, ?, ?)`
              )
              .bind(studentId, fullName, instituteId, await hashPassword(password), JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, getIstDateStr(), totalFees, backspaceAllowed, isHandicap, isActive, now)
              .run();
            const rowId = Number(info.meta?.last_row_id ?? info.lastInsertRowid);
            if (initialPaidAmount > 0) {
              await db
                .prepare(
                  `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at, created_at)
                   VALUES (?, 1, ?, ?, 'Excel Bulk Admission', ?, ?)`
                )
                .bind(studentId, initialPaidAmount, initialPaymentMode, now, now)
                .run();
            }
            await syncAndFetchStudentRow(db, rowId);
            inserted++;
          }

          return jsonRes(201, { ok: true, inserted, updated, skipped, errors });
        }

        const adminStuMatch = pathname.match(/^\/api\/admin\/students\/(\d+)$/);
        if (adminStuMatch) {
          const id = Number(adminStuMatch[1]);
          const existing = await db.prepare('SELECT * FROM students WHERE id = ?').bind(id).first();
          if (!existing) return jsonRes(404, { error: 'Student not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(request);
            const fullName = String(body.fullName ?? existing.full_name).trim();
            const instituteId = String(body.instituteId ?? existing.institute_id).trim().toUpperCase();
            const isActive = body.isActive === undefined ? existing.is_active : body.isActive ? 1 : 0;
            const password = String(body.password || '');
            const subjects = body.subjects !== undefined ? normalizeSubjects(body.subjects) : parseSubjects(existing.subjects);
            const isHandicap = parseHandicapStatus(
              body.isHandicap,
              Number(existing.is_handicap ?? 0) !== 0 ? 1 : 0
            );
            const practiceMinutes = examMinutesForHandicap(isHandicap);
            const dailyAccessMinutes =
              body.dailyAccessMinutes !== undefined
                ? Math.max(0, Math.min(1440, Math.round(Number(body.dailyAccessMinutes) || 0)))
                : Number(existing.daily_access_minutes) || 0;
            const backspaceAllowed = parseBackspaceAllowed(
              body.backspaceAllowed,
              Number(existing.backspace_allowed ?? 1) !== 0 ? 1 : 0
            );
            const nextUsedSeconds = body.resetDailyUsage ? 0 : Number(existing.daily_used_seconds) || 0;
            const nextUsageDate = body.resetDailyUsage ? getIstDateStr() : String(existing.usage_date || '');
            const photoData = body.photoData !== undefined ? String(body.photoData || '').trim() : String(existing.photo_data || '');
            const totalFees =
              body.totalFees !== undefined ? Math.max(0, Math.round(Number(body.totalFees) || 0)) : Math.max(0, Number(existing.total_fees) || 0);
            if (!fullName) return jsonRes(400, { error: 'Full name is required.' });
            if (subjects.length === 0) return jsonRes(400, { error: 'Select at least one subject for this student.' });
            if (password && password.length < 4) return jsonRes(400, { error: 'Password must be at least 4 characters.' });
            const nextHash = password ? await hashPassword(password) : existing.password_hash;
            await db
              .prepare(`UPDATE students SET full_name = ?, institute_id = ?, password_hash = ?, subjects = ?, practice_minutes = ?, daily_access_minutes = ?, daily_used_seconds = ?, usage_date = ?, photo_data = ?, total_fees = ?, backspace_allowed = ?, is_handicap = ?, is_active = ? WHERE id = ?`)
              .bind(fullName, instituteId, nextHash, JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, nextUsedSeconds, nextUsageDate, photoData, totalFees, backspaceAllowed, isHandicap, isActive, id)
              .run();
            if (!isActive) {
              await db.prepare('DELETE FROM student_sessions WHERE student_id = ?').bind(existing.student_id).run();
            }
            const student = await syncAndFetchStudentRow(db, id);
            return jsonRes(200, { student });
          }
          if (method === 'DELETE') {
            await db.prepare('DELETE FROM student_sessions WHERE student_id = ?').bind(existing.student_id).run();
            await db.prepare('DELETE FROM fee_installments WHERE student_id = ?').bind(existing.student_id).run();
            await db.prepare('DELETE FROM students WHERE id = ?').bind(id).run();
            return jsonRes(200, { ok: true });
          }
        }

        const adminStuInstMatch = pathname.match(/^\/api\/admin\/students\/(\d+)\/installments$/);
        if (method === 'POST' && adminStuInstMatch) {
          const id = Number(adminStuInstMatch[1]);
          const stu = await db.prepare('SELECT id, student_id, total_fees FROM students WHERE id = ?').bind(id).first();
          if (!stu) return jsonRes(404, { error: 'Student not found.' });
          const totalFees = Math.max(0, Number(stu.total_fees) || 0);
          if (totalFees <= 0) return jsonRes(400, { error: 'Set Total Fees for this student before adding installments.' });
          const body = await readJsonBody(request);
          const amount = Math.round(Number(body.amount || 0));
          const paymentMode = String(body.paymentMode || 'Cash').trim() || 'Cash';
          const note = String(body.note || '').trim();
          const paidAt = String(body.paidAt || '').trim() || new Date().toISOString();
          if (!Number.isFinite(amount) || amount <= 0) {
            return jsonRes(400, { error: 'Enter a valid installment amount greater than ₹0.' });
          }
          const existingInst = await getStudentInstallments(db, stu.student_id);
          if (existingInst.length >= MAX_FEE_INSTALLMENTS) {
            return jsonRes(400, { error: `Maximum ${MAX_FEE_INSTALLMENTS} installments are allowed per student.` });
          }
          const currentPaid = existingInst.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
          const remaining = Math.max(0, totalFees - currentPaid);
          if (amount > remaining) {
            return jsonRes(400, { error: `Amount exceeds remaining fees (₹${remaining}).` });
          }
          const now = new Date().toISOString();
          const nextNo = existingInst.length + 1;
          await db
            .prepare(
              `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(stu.student_id, nextNo, amount, paymentMode, note, paidAt, now)
            .run();
          const student = await syncAndFetchStudentRow(db, stu.id);
          return jsonRes(201, { student });
        }

        const adminInstDelMatch = pathname.match(/^\/api\/admin\/installments\/(\d+)$/);
        if (method === 'DELETE' && adminInstDelMatch) {
          const instId = Number(adminInstDelMatch[1]);
          const inst = await db.prepare('SELECT id, student_id FROM fee_installments WHERE id = ?').bind(instId).first();
          if (!inst) return jsonRes(404, { error: 'Installment not found.' });
          await db.prepare('DELETE FROM fee_installments WHERE id = ?').bind(instId).run();
          const remainingRows = await getStudentInstallments(db, inst.student_id);
          for (let idx = 0; idx < remainingRows.length; idx++) {
            await db.prepare('UPDATE fee_installments SET installment_no = ? WHERE id = ?').bind(idx + 1, remainingRows[idx].id).run();
          }
          const stuRow = await db.prepare('SELECT id FROM students WHERE student_id = ?').bind(inst.student_id).first();
          const student = stuRow ? await syncAndFetchStudentRow(db, stuRow.id) : null;
          return jsonRes(200, { ok: true, student });
        }

        if (method === 'GET' && pathname === '/api/admin/notifications') {
          const rows =
            (
              await db
                .prepare(
                  `SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
                   FROM notifications ORDER BY id DESC`
                )
                .all()
            ).results || [];
          return jsonRes(200, { notifications: rows });
        }

        if (method === 'POST' && pathname === '/api/admin/notifications') {
          const body = await readJsonBody(request);
          const instituteId = String(body.instituteId || 'ALL').trim().toUpperCase();
          const title = String(body.title || '').trim();
          const message = String(body.message || '').trim();
          const isActive = body.isActive === undefined ? 1 : body.isActive ? 1 : 0;
          const validInst = instituteId === 'ALL' || Boolean(await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(instituteId).first());
          if (!validInst) return jsonRes(400, { error: 'Invalid institute target.' });
          if (!title || !message) return jsonRes(400, { error: 'Notification title and message are required.' });
          const now = new Date().toISOString();
          const info = await db
            .prepare(`INSERT INTO notifications (institute_id, title, message, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
            .bind(instituteId, title, message, isActive, now, now)
            .run();
          const rowId = Number(info.meta?.last_row_id ?? info.lastInsertRowid);
          const notification = await db
            .prepare(`SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM notifications WHERE id = ?`)
            .bind(rowId)
            .first();
          return jsonRes(201, { notification });
        }

        const adminNoticeMatch = pathname.match(/^\/api\/admin\/notifications\/(\d+)$/);
        if (adminNoticeMatch) {
          const id = Number(adminNoticeMatch[1]);
          const existing = await db.prepare('SELECT * FROM notifications WHERE id = ?').bind(id).first();
          if (!existing) return jsonRes(404, { error: 'Notification not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(request);
            const instituteId = String(body.instituteId ?? existing.institute_id).trim().toUpperCase();
            const title = String(body.title ?? existing.title).trim();
            const message = String(body.message ?? existing.message).trim();
            const isActive = body.isActive === undefined ? existing.is_active : body.isActive ? 1 : 0;
            const validUpdInst = instituteId === 'ALL' || Boolean(await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(instituteId).first());
            if (!validUpdInst) return jsonRes(400, { error: 'Invalid institute target.' });
            if (!title || !message) return jsonRes(400, { error: 'Notification title and message are required.' });
            const now = new Date().toISOString();
            await db
              .prepare(`UPDATE notifications SET institute_id = ?, title = ?, message = ?, is_active = ?, updated_at = ? WHERE id = ?`)
              .bind(instituteId, title, message, isActive, now, id)
              .run();
            const notification = await db
              .prepare(`SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM notifications WHERE id = ?`)
              .bind(id)
              .first();
            return jsonRes(200, { notification });
          }
          if (method === 'DELETE') {
            await db.prepare('DELETE FROM notifications WHERE id = ?').bind(id).run();
            return jsonRes(200, { ok: true });
          }
        }

        const loadGroupStats = async () => {
          const groupRows =
            (
              await db
                .prepare(
                  `SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt
                   FROM passage_groups
                   ORDER BY CASE language WHEN 'eng' THEN 1 WHEN 'mar' THEN 2 ELSE 3 END, speed ASC, id ASC`
                )
                .all()
            ).results || [];
          const baseGroups = groupRows.length > 0 ? groupRows : DEFAULT_PASSAGE_GROUPS.map((g, i) => ({ id: i + 1, ...g, isActive: 1 }));
          const rawCounts =
            (await db.prepare('SELECT language, speed, COUNT(*) AS count FROM passages GROUP BY language, speed').all()).results || [];
          const countMap = new Map();
          let totalPassages = 0;
          let englishCount = 0;
          let marathiCount = 0;
          let hindiCount = 0;
          for (const row of rawCounts) {
            const c = Number(row.count || 0);
            countMap.set(`${row.language}-${row.speed}`, c);
            totalPassages += c;
            if (row.language === 'eng') englishCount += c;
            else if (row.language === 'mar') marathiCount += c;
            else if (row.language === 'hin') hindiCount += c;
          }
          const groupCounts = baseGroups.map((g) => ({
            ...g,
            isActive: Boolean(g.isActive ?? 1),
            count: countMap.get(g.key) || 0
          }));
          return {
            groupCounts,
            dashboardStats: {
              totalLanguages: 3,
              totalGroups: groupCounts.length,
              totalPassages,
              englishCount,
              marathiCount,
              hindiCount
            }
          };
        };

        if (method === 'GET' && pathname === '/api/admin/groups') {
          const { groupCounts, dashboardStats } = await loadGroupStats();
          return jsonRes(200, { groups: groupCounts, dashboardStats });
        }

        if (method === 'POST' && pathname === '/api/admin/groups') {
          const body = await readJsonBody(request);
          const language = String(body.language || '').trim().toLowerCase();
          const speed = Number(body.speed || 0);
          if (!VALID_LANGUAGES.has(language)) return jsonRes(400, { error: 'Language must be eng, mar, or hin.' });
          if (!VALID_SPEEDS.has(speed)) return jsonRes(400, { error: 'Speed must be 30, 40, 50, or 60 WPM.' });
          const key = `${language}-${speed}`;
          const langLabel = language === 'eng' ? 'English' : language === 'mar' ? 'Marathi' : 'Hindi';
          const label = String(body.label || `${langLabel} ${speed} WPM`).trim();
          const existing = await db.prepare('SELECT id FROM passage_groups WHERE group_key = ?').bind(key).first();
          if (existing) return jsonRes(409, { error: `Group "${key}" already exists.` });
          const now = new Date().toISOString();
          const info = await db
            .prepare(`INSERT INTO passage_groups (group_key, label, language, speed, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
            .bind(key, label, language, speed, now)
            .run();
          const rowId = Number(info.meta?.last_row_id ?? info.lastInsertRowid);
          const group = await db
            .prepare(`SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt FROM passage_groups WHERE id = ?`)
            .bind(rowId)
            .first();
          return jsonRes(201, { group });
        }

        const adminGroupMatch = pathname.match(/^\/api\/admin\/groups\/(\d+)$/);
        if (adminGroupMatch) {
          const id = Number(adminGroupMatch[1]);
          const existing = await db
            .prepare('SELECT id, group_key AS key, label, language, speed, is_active AS isActive FROM passage_groups WHERE id = ?')
            .bind(id)
            .first();
          if (!existing) return jsonRes(404, { error: 'Group not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(request);
            const label = String(body.label ?? existing.label).trim() || existing.label;
            const isActive = body.isActive === undefined ? Number(existing.isActive) : body.isActive ? 1 : 0;
            await db.prepare('UPDATE passage_groups SET label = ?, is_active = ? WHERE id = ?').bind(label, isActive, id).run();
            const group = await db
              .prepare('SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt FROM passage_groups WHERE id = ?')
              .bind(id)
              .first();
            return jsonRes(200, { group });
          }
          if (method === 'DELETE') {
            const cntRow = await db
              .prepare('SELECT COUNT(*) AS cnt FROM passages WHERE language = ? AND speed = ?')
              .bind(existing.language, existing.speed)
              .first();
            const pCount = Number(cntRow?.cnt || 0);
            if (pCount > 0) {
              return jsonRes(400, { error: `Cannot delete "${existing.label}" because it still contains ${pCount} passages.` });
            }
            await db.prepare('DELETE FROM passage_groups WHERE id = ?').bind(id).run();
            return jsonRes(200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/passages') {
          const groupParam = (urlObj.searchParams.get('group') || '').trim().toLowerCase();
          const languageParam = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
          const speedParam = Number(urlObj.searchParams.get('speed') || 0);
          const search = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const fromDate = (urlObj.searchParams.get('fromDate') || '').trim();
          const toDate = (urlObj.searchParams.get('toDate') || '').trim();

          const { groupCounts, dashboardStats } = await loadGroupStats();
          const totalCount = dashboardStats.totalPassages;

          const clauses = ['1 = 1'];
          const params = [];
          if (groupParam) {
            const matchedGroup = groupCounts.find((g) => g.key === groupParam);
            if (matchedGroup) {
              clauses.push('language = ? AND speed = ?');
              params.push(matchedGroup.language, matchedGroup.speed);
            } else {
              clauses.push('1 = 0');
            }
          }
          if (languageParam && VALID_LANGUAGES.has(languageParam)) {
            clauses.push('language = ?');
            params.push(languageParam);
          }
          if (speedParam && VALID_SPEEDS.has(speedParam)) {
            clauses.push('speed = ?');
            params.push(speedParam);
          }
          if (search) {
            clauses.push('(LOWER(title) LIKE ? OR LOWER(content) LIKE ?)');
            params.push(`%${search}%`, `%${search}%`);
          }
          let rows =
            (
              await db
                .prepare(
                  `SELECT id, title, language, speed, content, word_count AS wordCount,
                          is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
                   FROM passages WHERE ${clauses.join(' AND ')} ORDER BY id DESC`
                )
                .bind(...params)
                .all()
            ).results || [];
          if (fromDate || toDate) {
            rows = rows.filter((p) => {
              const ms = Date.parse(p.createdAt || '');
              if (!Number.isFinite(ms)) return false;
              const ymd = getIstDateStr(ms);
              if (fromDate && ymd < fromDate) return false;
              if (toDate && ymd > toDate) return false;
              return true;
            });
          }
          return jsonRes(200, {
            passages: rows,
            totalCount,
            filteredCount: rows.length,
            groupCounts,
            dashboardStats
          });
        }

        if (method === 'POST' && pathname === '/api/admin/passages') {
          const body = await readJsonBody(request);
          const validated = validatePassageInput(body);
          if (validated.error) return jsonRes(400, { error: validated.error });
          const { title, language, speed, content, wordCount, isActive } = validated.data;
          const now = new Date().toISOString();
          const info = await db
            .prepare(`INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(title, language, speed, content, wordCount, isActive, now, now)
            .run();
          const rowId = Number(info.meta?.last_row_id ?? info.lastInsertRowid);
          const passage = await db
            .prepare(`SELECT id, title, language, speed, content, word_count AS wordCount, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM passages WHERE id = ?`)
            .bind(rowId)
            .first();
          return jsonRes(201, { passage });
        }

        if (method === 'POST' && pathname === '/api/admin/passages/bulk') {
          const body = await readJsonBody(request);
          const items = Array.isArray(body.passages) ? body.passages : [];
          const skipDuplicates = body.skipDuplicates !== false;
          if (items.length === 0) return jsonRes(400, { error: 'Provide a non-empty passages array.' });

          const existingSet = new Set();
          if (skipDuplicates) {
            const existingRows = (await db.prepare('SELECT language, speed, content FROM passages').all()).results || [];
            for (const row of existingRows) {
              existingSet.add(`${row.language}:${row.speed}:${normalizePassageFingerprint(row.content)}`);
            }
          }

          const now = new Date().toISOString();
          let inserted = 0;
          let skippedDuplicates = 0;
          const errors = [];
          const pending = [];
          for (let idx = 0; idx < items.length; idx++) {
            const validated = validatePassageInput(items[idx] || {});
            if (validated.error) {
              errors.push(`Item ${idx + 1}: ${validated.error}`);
              continue;
            }
            const { title, language, speed, content, wordCount, isActive } = validated.data;
            const fpKey = `${language}:${speed}:${normalizePassageFingerprint(content)}`;
            if (skipDuplicates && existingSet.has(fpKey)) {
              skippedDuplicates++;
              continue;
            }
            existingSet.add(fpKey);
            pending.push(
              db
                .prepare(`INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
                .bind(title, language, speed, content, wordCount, isActive, now, now)
            );
            inserted++;
          }
          if (typeof db.batch === 'function') {
            for (let i = 0; i < pending.length; i += 25) {
              await db.batch(pending.slice(i, i + 25));
            }
          } else {
            for (const s of pending) await s.run();
          }
          return jsonRes(201, { inserted, skippedDuplicates, errors });
        }

        if (method === 'POST' && pathname === '/api/admin/passages/bulk-delete') {
          const body = await readJsonBody(request);
          const rawIds = Array.isArray(body.ids) ? body.ids : [];
          const ids = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
          if (ids.length === 0) {
            return jsonRes(400, { error: 'Select at least one valid passage ID to delete.' });
          }
          let deletedCount = 0;
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50);
            const placeholders = chunk.map(() => '?').join(',');
            const info = await db.prepare(`DELETE FROM passages WHERE id IN (${placeholders})`).bind(...chunk).run();
            deletedCount += Number(info?.meta?.changes ?? info?.changes ?? 0);
          }
          return jsonRes(200, { ok: true, deletedCount });
        }

        const adminPassageMatch = pathname.match(/^\/api\/admin\/passages\/(\d+)$/);
        if (adminPassageMatch) {
          const id = Number(adminPassageMatch[1]);
          const existing = await db.prepare('SELECT id FROM passages WHERE id = ?').bind(id).first();
          if (!existing) return jsonRes(404, { error: 'Passage not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(request);
            const validated = validatePassageInput(body);
            if (validated.error) return jsonRes(400, { error: validated.error });
            const { title, language, speed, content, wordCount, isActive } = validated.data;
            const now = new Date().toISOString();
            await db
              .prepare(`UPDATE passages SET title = ?, language = ?, speed = ?, content = ?, word_count = ?, is_active = ?, updated_at = ? WHERE id = ?`)
              .bind(title, language, speed, content, wordCount, isActive, now, id)
              .run();
            const passage = await db
              .prepare(`SELECT id, title, language, speed, content, word_count AS wordCount, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM passages WHERE id = ?`)
              .bind(id)
              .first();
            return jsonRes(200, { passage });
          }
          if (method === 'DELETE') {
            await db.prepare('DELETE FROM passages WHERE id = ?').bind(id).run();
            return jsonRes(200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/backup') {
          const institutes = (await db.prepare(`SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt FROM institutes ORDER BY CASE id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END`).all()).results || [];
          const students = ((await db.prepare(`SELECT id, student_id AS studentId, full_name AS fullName, institute_id AS instituteId, password_hash AS passwordHash, subjects, practice_minutes AS practiceMinutes, daily_access_minutes AS dailyAccessMinutes, daily_used_seconds AS dailyUsedSeconds, usage_date AS usageDate, photo_data AS photoData, total_fees AS totalFees, receipt_number AS receiptNumber, receipt_date AS receiptDate, backspace_allowed AS backspaceAllowed, is_handicap AS isHandicap, is_active AS isActive, created_at AS createdAt FROM students ORDER BY id ASC`).all()).results || []).map((s) => ({
            ...s,
            photoData: String(s.photoData || ''),
            totalFees: Number(s.totalFees) || 0,
            isHandicap: Number(s.isHandicap ?? 0) !== 0,
            practiceMinutes: examMinutesForHandicap(Number(s.isHandicap ?? 0) !== 0),
            backspaceAllowed: Number(s.backspaceAllowed ?? 1) !== 0,
            subjects: parseSubjects(s.subjects),
            ...computeDailyAccessState(s)
          }));
          const feeInstallments = (await db.prepare(`SELECT id, student_id AS studentId, installment_no AS installmentNo, amount, payment_mode AS paymentMode, note, paid_at AS paidAt, created_at AS createdAt FROM fee_installments ORDER BY id ASC`).all()).results || [];
          const notifications = (await db.prepare(`SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM notifications ORDER BY id ASC`).all()).results || [];
          const attendanceLogs = (await db.prepare(`SELECT id, session_token AS sessionToken, student_id AS studentId, full_name AS fullName, institute_id AS instituteId, login_date AS loginDate, login_at AS loginAt, last_active_at AS lastActiveAt, logout_at AS logoutAt, duration_seconds AS durationSeconds, status FROM attendance_logs ORDER BY id ASC`).all()).results || [];
          const passages = (await db.prepare(`SELECT id, title, language, speed, content, word_count AS wordCount, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt FROM passages ORDER BY id ASC`).all()).results || [];
          return jsonRes(200, {
            format: 'gcctbc-typing-backup-v1',
            exportedAt: new Date().toISOString(),
            developer: 'SURAJ PRAJAPATI',
            portal: await getPortalStatus(db),
            institutes,
            students,
            feeInstallments,
            notifications,
            attendanceLogs,
            passages
          });
        }

        if (method === 'POST' && pathname === '/api/admin/restore') {
          const body = await readJsonBody(request);
          const mode = body.mode === 'replace' ? 'replace' : 'merge';
          const backupObj = Array.isArray(body.backup) ? { passages: body.backup } : body.backup && typeof body.backup === 'object' ? body.backup : body;
          const rawPassages = Array.isArray(backupObj.passages) ? backupObj.passages : [];
          const rawStudents = Array.isArray(backupObj.students) ? backupObj.students : [];
          const rawInstitutes = Array.isArray(backupObj.institutes) ? backupObj.institutes : [];
          const rawInstallments = Array.isArray(backupObj.feeInstallments) ? backupObj.feeInstallments : [];
          const rawNotices = Array.isArray(backupObj.notifications) ? backupObj.notifications : [];
          const rawPortal = backupObj.portal && typeof backupObj.portal === 'object' ? backupObj.portal : null;
          if (rawPassages.length === 0 && rawStudents.length === 0 && rawInstitutes.length === 0 && !rawPortal && rawNotices.length === 0) {
            return jsonRes(400, { error: 'Backup file does not contain valid passages, students, or institutes.' });
          }

          const now = new Date().toISOString();
          let restoredPassages = 0;
          let restoredStudents = 0;
          let restoredInstitutes = 0;

          for (const inst of rawInstitutes) {
            const id = String(inst?.id || '').trim().toUpperCase();
            const name = String(inst?.name || '').trim();
            const address = String(inst?.address || '').trim();
            if (!id || !name || !address) continue;
            await db
              .prepare(`INSERT INTO institutes (id, name, address, photo_data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address, photo_data = excluded.photo_data, updated_at = excluded.updated_at`)
              .bind(id, name, address, String(inst.photoData || ''), String(inst.updatedAt || now))
              .run();
            restoredInstitutes++;
          }

          if (rawPassages.length > 0) {
            if (mode === 'replace') await db.prepare('DELETE FROM passages').run();
            const existingRows = (await db.prepare('SELECT title, language, speed, content FROM passages').all()).results || [];
            const existingKeys = new Set(existingRows.map((p) => `${p.title}::${p.language}::${p.speed}::${p.content}`));
            for (const rawP of rawPassages) {
              const validated = validatePassageInput(rawP || {});
              if (validated.error) continue;
              const { title, language, speed, content, wordCount, isActive } = validated.data;
              const key = `${title}::${language}::${speed}::${content}`;
              if (mode === 'merge' && existingKeys.has(key)) continue;
              existingKeys.add(key);
              await db
                .prepare(`INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
                .bind(title, language, speed, content, wordCount, isActive, String(rawP.createdAt || now), String(rawP.updatedAt || now))
                .run();
              restoredPassages++;
            }
          }

          if (rawStudents.length > 0) {
            if (mode === 'replace') {
              await db.prepare('DELETE FROM student_sessions').run();
              await db.prepare('DELETE FROM fee_installments').run();
              await db.prepare('DELETE FROM students').run();
            }
            for (const stu of rawStudents) {
              const studentId = String(stu?.studentId || '').trim().toUpperCase();
              const fullName = String(stu?.fullName || '').trim();
              const instituteId = String(stu?.instituteId || '').trim().toUpperCase();
              if (studentId.length < 3 || !fullName || !instituteId) continue;
              const instExists = await db.prepare('SELECT id FROM institutes WHERE id = ?').bind(instituteId).first();
              if (!instExists) continue;
              let pwdHash = await hashPassword(String(stu.password || '123456'));
              if (stu.passwordHash && (String(stu.passwordHash).startsWith('pbkdf2$') || String(stu.passwordHash).startsWith('sha256$'))) {
                pwdHash = String(stu.passwordHash);
              } else if (stu.passwordSha256) {
                pwdHash = `sha256$${stu.passwordSha256}`;
              }
              const subjects = normalizeSubjects(stu.subjects);
              const finalSubjects = subjects.length > 0 ? subjects : ['eng-30'];
              const isHandicap = parseHandicapStatus(stu.isHandicap ?? stu.is_handicap, 0);
              const practiceMinutes = examMinutesForHandicap(isHandicap);
              const dailyAccessMinutes = Math.max(0, Math.min(1440, Math.round(Number(stu.dailyAccessMinutes ?? 0) || 0)));
              const dailyUsedSeconds = Math.max(0, Math.round(Number(stu.dailyUsedSeconds ?? 0) || 0));
              const usageDate = String(stu.usageDate || '');
              const photoData = String(stu.photoData || '');
              const totalFees = Math.max(0, Math.round(Number(stu.totalFees ?? 0) || 0));
              const receiptNumber = String(stu.receiptNumber || '');
              const receiptDate = String(stu.receiptDate || '');
              const backspaceAllowed = parseBackspaceAllowed(stu.backspaceAllowed ?? stu.backspace_allowed, 1);
              const isActive = stu.isActive === undefined ? 1 : stu.isActive ? 1 : 0;
              await db
                .prepare(
                  `INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, receipt_number, receipt_date, backspace_allowed, is_handicap, is_active, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(student_id) DO UPDATE SET full_name = excluded.full_name, institute_id = excluded.institute_id, password_hash = excluded.password_hash, subjects = excluded.subjects, practice_minutes = excluded.practice_minutes, daily_access_minutes = excluded.daily_access_minutes, daily_used_seconds = excluded.daily_used_seconds, usage_date = excluded.usage_date, photo_data = excluded.photo_data, total_fees = excluded.total_fees, receipt_number = excluded.receipt_number, receipt_date = excluded.receipt_date, backspace_allowed = excluded.backspace_allowed, is_handicap = excluded.is_handicap, is_active = excluded.is_active`
                )
                .bind(studentId, fullName, instituteId, pwdHash, JSON.stringify(finalSubjects), practiceMinutes, dailyAccessMinutes, dailyUsedSeconds, usageDate, photoData, totalFees, receiptNumber, receiptDate, backspaceAllowed, isHandicap, isActive, String(stu.createdAt || now))
                .run();
              if (!isActive) await db.prepare('DELETE FROM student_sessions WHERE student_id = ?').bind(studentId).run();
              restoredStudents++;
            }
          }

          if (rawInstallments.length > 0) {
            if (mode === 'replace') await db.prepare('DELETE FROM fee_installments').run();
            for (const inst of rawInstallments) {
              const stuId = String(inst?.studentId || '').trim().toUpperCase();
              const amount = Math.max(0, Math.round(Number(inst?.amount || 0)));
              if (!stuId || amount <= 0) continue;
              const existingCount = (await db.prepare('SELECT COUNT(*) AS cnt FROM fee_installments WHERE student_id = ?').bind(stuId).first())?.cnt || 0;
              if (existingCount >= MAX_FEE_INSTALLMENTS) continue;
              const duplicate = await db
                .prepare('SELECT id FROM fee_installments WHERE student_id = ? AND installment_no = ? AND amount = ? AND paid_at = ?')
                .bind(stuId, Number(inst.installmentNo || existingCount + 1), amount, String(inst.paidAt || now))
                .first();
              if (duplicate) continue;
              await db
                .prepare(`INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
                .bind(stuId, existingCount + 1, amount, String(inst.paymentMode || 'Cash'), String(inst.note || ''), String(inst.paidAt || now), String(inst.createdAt || now))
                .run();
            }
          }

          if (rawNotices.length > 0) {
            if (mode === 'replace') await db.prepare('DELETE FROM notifications').run();
            for (const n of rawNotices) {
              const title = String(n?.title || '').trim();
              const message = String(n?.message || '').trim();
              const instId = String(n?.instituteId || 'ALL').trim().toUpperCase();
              if (!title || !message) continue;
              const dupNotice = await db.prepare('SELECT id FROM notifications WHERE institute_id = ? AND title = ? AND message = ?').bind(instId, title, message).first();
              if (dupNotice) continue;
              await db
                .prepare(`INSERT INTO notifications (institute_id, title, message, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
                .bind(instId, title, message, n.isActive ? 1 : 0, String(n.createdAt || now), String(n.updatedAt || now))
                .run();
            }
          }

          if (Array.isArray(backupObj.attendanceLogs)) {
            if (mode === 'replace') await db.prepare('DELETE FROM attendance_logs').run();
            for (const a of backupObj.attendanceLogs) {
              const tok = String(a?.sessionToken || '').trim();
              const sid = String(a?.studentId || '').trim().toUpperCase();
              if (!tok || !sid) continue;
              await db
                .prepare(
                  `INSERT OR IGNORE INTO attendance_logs (session_token, student_id, full_name, institute_id, login_date, login_at, last_active_at, logout_at, duration_seconds, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .bind(
                  tok,
                  sid,
                  String(a.fullName || sid),
                  String(a.instituteId || '').toUpperCase(),
                  String(a.loginDate || ''),
                  String(a.loginAt || now),
                  String(a.lastActiveAt || a.loginAt || now),
                  String(a.logoutAt || ''),
                  Math.max(0, Math.round(Number(a.durationSeconds || 0))),
                  String(a.status || (a.logoutAt ? 'LOGGED_OUT' : 'ACTIVE'))
                )
                .run();
            }
          }

          if (rawPortal) {
            const pOnline = rawPortal.manualOnline !== undefined ? rawPortal.manualOnline : rawPortal.online;
            await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online', ?)`).bind(pOnline ? '1' : '0').run();
            await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_duration_minutes', ?)`).bind(String(Math.max(0, Number(rawPortal.durationMinutes || 0) || 0))).run();
            await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online_until', ?)`).bind(rawPortal.onlineUntil ? String(rawPortal.onlineUntil) : '').run();
            if (rawPortal.message) {
              await db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('offline_message', ?)`).bind(String(rawPortal.message)).run();
            }
          }

          return jsonRes(200, {
            ok: true,
            mode,
            counts: { passages: restoredPassages, students: restoredStudents, institutes: restoredInstitutes }
          });
        }

        if (method === 'GET' && pathname === '/api/admin/attendance') {
          const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const studentId = (urlObj.searchParams.get('studentId') || '').trim().toUpperCase();
          const instituteId = (urlObj.searchParams.get('instituteId') || '').trim().toUpperCase();
          const fromDate = (urlObj.searchParams.get('fromDate') || '').trim();
          const toDate = (urlObj.searchParams.get('toDate') || '').trim();
          const month = (urlObj.searchParams.get('month') || '').trim();
          const clauses = ['1 = 1'];
          const params = [];
          if (studentId) {
            clauses.push('UPPER(student_id) = ?');
            params.push(studentId);
          }
          if (instituteId) {
            clauses.push('UPPER(institute_id) = ?');
            params.push(instituteId);
          }
          if (q) {
            clauses.push('(LOWER(student_id) LIKE ? OR LOWER(full_name) LIKE ?)');
            params.push(`%${q}%`, `%${q}%`);
          }
          if (month && /^\d{4}-\d{2}$/.test(month)) {
            clauses.push('login_date LIKE ?');
            params.push(`${month}-%`);
          } else {
            if (fromDate) {
              clauses.push('login_date >= ?');
              params.push(fromDate);
            }
            if (toDate) {
              clauses.push('login_date <= ?');
              params.push(toDate);
            }
          }
          const rows =
            (
              await db
                .prepare(
                  `SELECT id, student_id AS studentId, full_name AS fullName, institute_id AS instituteId,
                          login_date AS loginDate, login_at AS loginAt, last_active_at AS lastActiveAt,
                          logout_at AS logoutAt, duration_seconds AS durationSeconds, status,
                          ip_address AS ipAddress, device_info AS deviceInfo
                   FROM attendance_logs
                   WHERE ${clauses.join(' AND ')}
                   ORDER BY login_at DESC, id DESC
                   LIMIT 2000`
                )
                .bind(...params)
                .all()
            ).results || [];
          const { summary, studentTotals } = summarizeAttendanceRecords(rows);
          return jsonRes(200, { records: rows, summary, studentTotals });
        }

        if (method === 'GET' && pathname === '/api/admin/sessions') {
          const nowMs = Date.now();
          const allSess =
            (
              await db
                .prepare(
                  `SELECT token, student_id AS studentId, institute_id AS instituteId, expires_at AS expiresAt,
                          ip_address AS ipAddress, device_info AS deviceInfo, last_seen_at AS lastSeenAt, login_at AS loginAt
                   FROM student_sessions`
                )
                .all()
            ).results || [];
          const activeByStudent = new Map();
          for (const row of allSess) {
            const att = await db
              .prepare('SELECT id, login_at AS loginAt, last_active_at AS lastActiveAt, duration_seconds AS durationSeconds, logout_at AS logoutAt FROM attendance_logs WHERE session_token = ?')
              .bind(row.token)
              .first();
            let lastSeenMs = Number(row.lastSeenAt || 0);
            if (!lastSeenMs && att?.lastActiveAt) {
              const p = Date.parse(att.lastActiveAt);
              if (Number.isFinite(p)) lastSeenMs = p;
            }
            if (!lastSeenMs && row.loginAt) {
              const p = Date.parse(row.loginAt);
              if (Number.isFinite(p)) lastSeenMs = p;
            }
            const expired = Number(row.expiresAt || 0) < nowMs;
            const stale = lastSeenMs > 0 && nowMs - lastSeenMs > STALE_SESSION_TIMEOUT_MS;
            if (expired || stale) {
              await db.prepare('DELETE FROM student_sessions WHERE token = ?').bind(row.token).run();
              if (att && !att.logoutAt) {
                const closeIso = lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : new Date(nowMs).toISOString();
                const loginMs = Date.parse(att.loginAt || closeIso);
                const elapsed = Number.isFinite(loginMs)
                  ? Math.max(0, Math.min(86400, Math.round((Date.parse(closeIso) - loginMs) / 1000)))
                  : 0;
                const dur = Math.max(Number(att.durationSeconds) || 0, elapsed);
                await db
                  .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'DISCONNECTED' WHERE id = ?`)
                  .bind(closeIso, closeIso, dur, att.id)
                  .run();
              }
              continue;
            }
            activeByStudent.set(row.studentId.toUpperCase(), {
              studentId: row.studentId,
              instituteId: row.instituteId,
              loginAt: row.loginAt || att?.loginAt || '',
              loginDate: (row.loginAt || att?.loginAt) ? getIstDateStr(Date.parse(row.loginAt || att.loginAt)) : getIstDateStr(nowMs),
              lastActiveAt: lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : row.loginAt || '',
              ipAddress: row.ipAddress || '',
              deviceInfo: row.deviceInfo || 'Unknown Device',
              durationSeconds: Number(att?.durationSeconds || 0)
            });
          }

          const allStudents =
            (
              await db
                .prepare(
                  `SELECT id, student_id AS studentId, full_name AS fullName, institute_id AS instituteId,
                          daily_access_minutes AS dailyAccessMinutes, daily_used_seconds AS dailyUsedSeconds,
                          usage_date AS usageDate, is_active AS isActive
                   FROM students ORDER BY id DESC`
                )
                .all()
            ).results || [];
          const latestAttRows =
            (
              await db
                .prepare(
                  `SELECT a.student_id AS studentId, a.login_date AS loginDate, a.login_at AS loginAt,
                          a.last_active_at AS lastActiveAt, a.logout_at AS logoutAt, a.duration_seconds AS durationSeconds,
                          a.status, a.ip_address AS ipAddress, a.device_info AS deviceInfo
                   FROM attendance_logs a
                   INNER JOIN (
                     SELECT student_id, MAX(id) AS maxId FROM attendance_logs GROUP BY student_id
                   ) latest ON a.id = latest.maxId`
                )
                .all()
            ).results || [];
          const lastAttMap = new Map(latestAttRows.map((r) => [r.studentId.toUpperCase(), r]));

          let activeNow = 0;
          let expiredToday = 0;
          let unlimitedCount = 0;
          const students = allStudents.map((s) => {
            const access = computeDailyAccessState(s, nowMs);
            const key = s.studentId.toUpperCase();
            const activeSession = activeByStudent.get(key) || null;
            const lastSession = lastAttMap.get(key) || null;
            const isLoggedIn = Boolean(activeSession);
            if (isLoggedIn) activeNow++;
            if (access.limitReached) expiredToday++;
            if (access.dailyAccessMinutes === 0) unlimitedCount++;
            let dailyLoginStatus = 'AVAILABLE';
            if (!s.isActive) dailyLoginStatus = 'BLOCKED';
            else if (access.limitReached) dailyLoginStatus = 'TIME_EXPIRED';
            else if (isLoggedIn) dailyLoginStatus = 'LOGGED_IN';
            else if (access.dailyAccessMinutes === 0) dailyLoginStatus = 'UNLIMITED';
            return {
              id: s.id,
              studentId: s.studentId,
              fullName: s.fullName,
              instituteId: s.instituteId,
              isActive: Boolean(s.isActive),
              isLoggedIn,
              dailyLoginStatus,
              activeSession,
              lastSession,
              ...access
            };
          });

          return jsonRes(200, {
            students,
            activeSessions: Array.from(activeByStudent.values()),
            summary: {
              totalStudents: students.length,
              activeNow,
              expiredToday,
              unlimitedCount,
              offlineCount: Math.max(0, students.length - activeNow)
            },
            serverTimeIso: new Date(nowMs).toISOString(),
            serverDateIst: getIstDateStr(nowMs)
          });
        }

        if (method === 'POST' && pathname === '/api/admin/sessions/force-logout') {
          const body = await readJsonBody(request);
          const studentId = String(body.studentId || '').trim().toUpperCase();
          if (!studentId) {
            return jsonRes(400, { error: 'Student ID is required.' });
          }
          const delInfo = await db.prepare('DELETE FROM student_sessions WHERE UPPER(student_id) = ?').bind(studentId).run();
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const openLogs =
            (
              await db
                .prepare(`SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE UPPER(student_id) = ? AND logout_at = ''`)
                .bind(studentId)
                .all()
            ).results || [];
          for (const log of openLogs) {
            const loginMs = Date.parse(log.loginAt || nowIso);
            const elapsed = Number.isFinite(loginMs) ? Math.max(0, Math.min(86400, Math.round((nowMs - loginMs) / 1000))) : 0;
            const dur = Math.max(Number(log.durationSeconds) || 0, elapsed);
            await db
              .prepare(`UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'FORCE_LOGOUT' WHERE id = ?`)
              .bind(nowIso, nowIso, dur, log.id)
              .run();
          }
          return jsonRes(200, {
            ok: true,
            studentId,
            closedCount: Math.max(Number(delInfo?.meta?.changes ?? delInfo?.changes ?? 0), openLogs.length)
          });
        }

        if (method === 'GET' && pathname === '/api/admin/attempts') {
          const inst = (urlObj.searchParams.get('instituteId') || '').trim().toUpperCase();
          const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const language = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
          const speed = Number(urlObj.searchParams.get('speed') || 0);
          const passageIdParam = (urlObj.searchParams.get('passageId') || '').replace(/^#/, '').trim();
          const fromDate = (urlObj.searchParams.get('fromDate') || '').trim();
          const toDate = (urlObj.searchParams.get('toDate') || '').trim();
          const clauses = ['1 = 1'];
          const params = [];
          if (inst) {
            clauses.push('UPPER(institute) = ?');
            params.push(inst);
          }
          if (language && VALID_LANGUAGES.has(language)) {
            clauses.push('language = ?');
            params.push(language);
          }
          if (VALID_SPEEDS.has(speed)) {
            clauses.push('speed = ?');
            params.push(speed);
          }
          if (passageIdParam && /^\d+$/.test(passageIdParam)) {
            clauses.push('passage_id = ?');
            params.push(Number(passageIdParam));
          }
          if (q) {
            const qClean = q.replace(/^#/, '').trim();
            clauses.push('(LOWER(student_name) LIKE ? OR LOWER(student_id) LIKE ? OR LOWER(passage_title) LIKE ? OR CAST(COALESCE(passage_id, 0) AS TEXT) = ?)');
            params.push(`%${q}%`, `%${q}%`, `%${q}%`, qClean);
          }
          const sql = `SELECT id, passage_id AS passageId, passage_title AS passageTitle, student_id AS studentId, student_name AS studentName, institute, language, speed, timed, elapsed_seconds AS elapsedSeconds, marks, total_marks AS totalMarks, mistakes, gross_wpm AS grossWpm, net_wpm AS netWpm, accuracy, result_label AS resultLabel, created_at AS createdAt FROM attempts WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 1000`;
          const res = params.length > 0 ? await db.prepare(sql).bind(...params).all() : await db.prepare(sql).all();
          let attempts = res.results || [];
          if (fromDate || toDate) {
            attempts = attempts.filter((a) => {
              const ms = Date.parse(a.createdAt || '');
              if (!Number.isFinite(ms)) return false;
              const ymd = getIstDateStr(ms);
              if (fromDate && ymd < fromDate) return false;
              if (toDate && ymd > toDate) return false;
              return true;
            });
          }
          return jsonRes(200, { attempts });
        }

        if (method === 'POST' && pathname === '/api/admin/attempts/bulk-delete') {
          const body = await readJsonBody(request);
          const rawIds = Array.isArray(body.ids) ? body.ids : [];
          const ids = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
          if (ids.length === 0) {
            return jsonRes(400, { error: 'Select at least one valid result ID to delete.' });
          }
          let deletedCount = 0;
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50);
            const placeholders = chunk.map(() => '?').join(',');
            const info = await db.prepare(`DELETE FROM attempts WHERE id IN (${placeholders})`).bind(...chunk).run();
            deletedCount += Number(info?.meta?.changes ?? info?.changes ?? 0);
          }
          return jsonRes(200, { ok: true, deletedCount });
        }

        const adminAttemptMatch = pathname.match(/^\/api\/admin\/attempts\/(\d+)$/);
        if (method === 'DELETE' && adminAttemptMatch) {
          const targetId = Number(adminAttemptMatch[1]);
          const info = await db.prepare('DELETE FROM attempts WHERE id = ?').bind(targetId).run();
          const changed = Number(info?.meta?.changes ?? info?.changes ?? 0);
          if (changed === 0) {
            return jsonRes(404, { error: 'Result not found.' });
          }
          return jsonRes(200, { ok: true, deletedCount: changed });
        }

        // --- Admin Email Practice Endpoints ---
        if (method === 'GET' && pathname === '/api/admin/emails') {
          const language = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
          const speed = Number(urlObj.searchParams.get('speed') || 0);
          const clauses = ['1 = 1'];
          const params = [];
          if (language && VALID_LANGUAGES.has(language)) {
            clauses.push('language = ?');
            params.push(language);
          }
          if (speed === 30 || speed === 40) {
            clauses.push('speed = ?');
            params.push(speed);
          }
          const sql = `SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail, subject, message, attachment, attachment_2 AS attachment2, is_active AS isActive, created_at AS createdAt FROM email_questions WHERE ${clauses.join(' AND ')} ORDER BY id DESC`;
          const res = params.length > 0 ? await db.prepare(sql).bind(...params).all() : await db.prepare(sql).all();
          return jsonRes(200, { questions: res.results || [] });
        }

        if (method === 'POST' && pathname === '/api/admin/emails') {
          const body = await readJsonBody(request);
          const language = String(body.language || '').trim().toLowerCase();
          const speed = Number(body.speed || 30);
          const toEmail = String(body.toEmail || '').trim();
          const ccEmail = String(body.ccEmail || '').trim();
          const bccEmail = String(body.bccEmail || '').trim();
          const subject = String(body.subject || '').trim();
          const message = String(body.message || '').trim();
          const attachment = String(body.attachment || '').trim();
          const attachment2 = String(body.attachment2 || '').trim();
          if (!VALID_LANGUAGES.has(language) || (speed !== 30 && speed !== 40)) {
            return jsonRes(400, { error: 'Valid language (eng/mar/hin) and speed (30/40) required.' });
          }
          if (!toEmail || !subject || !message) {
            return jsonRes(400, { error: 'TO email, Subject, and Message are required.' });
          }
          const now = new Date().toISOString();
          const info = await db
            .prepare(
              'INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
            )
            .bind(language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, now)
            .run();
          const id = Number(info?.meta?.last_row_id || info?.lastInsertRowid || 0);
          return jsonRes(201, {
            ok: true,
            id,
            question: { id, language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, isActive: 1, createdAt: now }
          });
        }

        const adminEmailMatch = pathname.match(/^\/api\/admin\/emails\/(\d+)$/);
        if (adminEmailMatch && method === 'PUT') {
          const targetId = Number(adminEmailMatch[1]);
          const body = await readJsonBody(request);
          const existing = await db.prepare('SELECT id FROM email_questions WHERE id = ?').bind(targetId).first();
          if (!existing) return jsonRes(404, { error: 'Email question not found.' });
          const language = String(body.language || '').trim().toLowerCase();
          const speed = Number(body.speed || 30);
          const toEmail = String(body.toEmail || '').trim();
          const ccEmail = String(body.ccEmail || '').trim();
          const bccEmail = String(body.bccEmail || '').trim();
          const subject = String(body.subject || '').trim();
          const message = String(body.message || '').trim();
          const attachment = String(body.attachment || '').trim();
          const attachment2 = String(body.attachment2 || '').trim();
          const isActive = body.isActive === undefined ? 1 : body.isActive ? 1 : 0;
          if (!VALID_LANGUAGES.has(language) || (speed !== 30 && speed !== 40) || !toEmail || !subject || !message) {
            return jsonRes(400, { error: 'Valid language, speed, TO email, Subject, and Message are required.' });
          }
          await db
            .prepare(
              'UPDATE email_questions SET language = ?, speed = ?, to_email = ?, cc_email = ?, bcc_email = ?, subject = ?, message = ?, attachment = ?, attachment_2 = ?, is_active = ? WHERE id = ?'
            )
            .bind(language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, isActive, targetId)
            .run();
          return jsonRes(200, { ok: true, id: targetId });
        }

        if (adminEmailMatch && method === 'DELETE') {
          const targetId = Number(adminEmailMatch[1]);
          const info = await db.prepare('DELETE FROM email_questions WHERE id = ?').bind(targetId).run();
          const changed = Number(info?.meta?.changes ?? info?.changes ?? 0);
          if (changed === 0) return jsonRes(404, { error: 'Email question not found.' });
          return jsonRes(200, { ok: true, deletedCount: changed });
        }

        if (method === 'GET' && pathname === '/api/admin/email-attempts') {
          const res = await db
            .prepare(
              'SELECT id, question_id AS questionId, student_id AS studentId, student_name AS studentName, institute, language, speed, marks, total_marks AS totalMarks, mistakes, result_label AS resultLabel, attachment_answer AS attachmentAnswer, attachment_2_answer AS attachment2Answer, created_at AS createdAt FROM email_attempts ORDER BY id DESC LIMIT 300'
            )
            .all();
          return jsonRes(200, { attempts: res.results || [] });
        }

        const adminEmailAttemptMatch = pathname.match(/^\/api\/admin\/email-attempts\/(\d+)$/);
        if (adminEmailAttemptMatch && method === 'DELETE') {
          const targetId = Number(adminEmailAttemptMatch[1]);
          const info = await db.prepare('DELETE FROM email_attempts WHERE id = ?').bind(targetId).run();
          const changed = Number(info?.meta?.changes ?? info?.changes ?? 0);
          if (changed === 0) return jsonRes(404, { error: 'Email attempt not found.' });
          return jsonRes(200, { ok: true, deletedCount: changed });
        }

        return jsonRes(404, { error: 'Admin endpoint not found.' });
      }

      // --- Email Practice Public/Student Endpoints ---
      if (method === 'GET' && pathname === '/api/emails') {
        const language = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
        const speed = Number(urlObj.searchParams.get('speed') || 0);
        const clauses = ['is_active = 1'];
        const params = [];
        if (language && VALID_LANGUAGES.has(language)) {
          clauses.push('language = ?');
          params.push(language);
        }
        if (speed === 30 || speed === 40) {
          clauses.push('speed = ?');
          params.push(speed);
        }
        const sql = `SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail, subject, message, attachment, attachment_2 AS attachment2, created_at AS createdAt FROM email_questions WHERE ${clauses.join(' AND ')} ORDER BY id ASC`;
        const qRes = params.length > 0 ? await db.prepare(sql).bind(...params).all() : await db.prepare(sql).all();
        const rows = qRes.results || [];
        const stSess = await getStudentSession(db, request);
        const statusByQ = new Map();
        if (stSess && stSess.student_id) {
          const attRows =
            (
              await db
                .prepare('SELECT question_id AS questionId, result_label AS resultLabel FROM email_attempts WHERE UPPER(student_id) = ? ORDER BY id ASC')
                .bind(String(stSess.student_id).toUpperCase())
                .all()
            ).results || [];
          for (const a of attRows) {
            if (a.questionId) statusByQ.set(Number(a.questionId), String(a.resultLabel || '').toUpperCase());
          }
        }
        return jsonRes(200, {
          questions: rows.map((q) => ({ ...q, attemptStatus: statusByQ.get(Number(q.id)) || '' }))
        });
      }

      if (method === 'POST' && pathname === '/api/emails/submit') {
        const body = await readJsonBody(request);
        const questionId = Number(body.questionId);
        if (!Number.isInteger(questionId) || questionId <= 0) {
          return jsonRes(400, { error: 'Valid questionId is required.' });
        }
        const q = await db
          .prepare('SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail, subject, message, attachment, attachment_2 AS attachment2 FROM email_questions WHERE id = ?')
          .bind(questionId)
          .first();
        if (!q) {
          return jsonRes(404, { error: 'Email question not found.' });
        }
        const answer = {
          toEmail: String(body.toEmail ?? ''),
          ccEmail: String(body.ccEmail ?? ''),
          bccEmail: String(body.bccEmail ?? ''),
          subject: String(body.subject ?? ''),
          message: String(body.message ?? ''),
          attachment: String(body.attachment ?? ''),
          attachment2: String(body.attachment2 ?? '')
        };
        const sendConfirmed = body.sendConfirmed !== false;
        const evaluation = evaluateEmail(q, answer, { sendConfirmed });
        const stSess = await getStudentSession(db, request);
        const studentId = stSess ? String(stSess.student_id || '').toUpperCase() : '';
        const studentName = stSess ? String(stSess.full_name || 'Student') : 'Guest';
        const institute = stSess ? String(stSess.institute_id || 'GENERAL') : 'GENERAL';
        const info = await db
          .prepare(
            'INSERT INTO email_attempts (question_id, student_id, student_name, institute, language, speed, to_answer, cc_answer, bcc_answer, subject_answer, message_answer, attachment_answer, attachment_2_answer, marks, total_marks, mistakes, result_label, breakdown_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(
            q.id,
            studentId,
            studentName,
            institute,
            q.language,
            q.speed,
            answer.toEmail,
            answer.ccEmail,
            answer.bccEmail,
            answer.subject,
            answer.message,
            answer.attachment,
            answer.attachment2,
            evaluation.marks,
            evaluation.totalMarks,
            evaluation.mistakes,
            evaluation.resultLabel,
            JSON.stringify(evaluation.breakdown || {}),
            new Date().toISOString()
          )
          .run();
        return jsonRes(200, {
          ok: true,
          attemptId: Number(info?.meta?.last_row_id || info?.lastInsertRowid || 0),
          evaluation
        });
      }

      return jsonRes(404, { error: 'Not found' });
    } catch (err) {
      return jsonRes(err.status || 500, { error: err.message || 'Internal server error' });
    }
  }
};
