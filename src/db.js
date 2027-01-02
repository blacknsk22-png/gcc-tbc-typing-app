import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';
import { STARTER_EMAIL_QUESTIONS } from './email-data.js';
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
  DEFAULT_PASSAGE_GROUPS,
  DEFAULT_SAMARTH_PHOTO,
  DEFAULT_SUMIT_PHOTO
} from './seed.js';

export { ALL_SUBJECTS, normalizeSubjects, parseSubjects, countWords };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

export function initDb(dbPath) {
  const resolved = dbPath || process.env.DB_PATH || path.join(APP_ROOT, 'data', 'typing.db');
  const autoBackupPath = resolved === ':memory:' ? '' : path.join(path.dirname(resolved), 'auto-backup.json');
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new DatabaseSync(resolved);
  db._dbPath = resolved;
  db._autoBackupPath = autoBackupPath;
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      otp_hash TEXT NOT NULL DEFAULT '',
      otp_expires_at INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS institutes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      photo_data TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      institute_id TEXT NOT NULL REFERENCES institutes(id),
      password_hash TEXT NOT NULL,
      subjects TEXT NOT NULL DEFAULT '["eng-30","eng-40","eng-50","eng-60","mar-30","mar-40","hin-30","hin-40"]',
      practice_minutes INTEGER NOT NULL DEFAULT 7,
      daily_access_minutes INTEGER NOT NULL DEFAULT 0,
      daily_used_seconds INTEGER NOT NULL DEFAULT 0,
      usage_date TEXT NOT NULL DEFAULT '',
      photo_data TEXT NOT NULL DEFAULT '',
      total_fees INTEGER NOT NULL DEFAULT 0,
      receipt_number TEXT NOT NULL DEFAULT '',
      receipt_date TEXT NOT NULL DEFAULT '',
      backspace_allowed INTEGER NOT NULL DEFAULT 0,
      is_handicap INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_sessions (
      token TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      institute_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '',
      device_info TEXT NOT NULL DEFAULT '',
      last_seen_at INTEGER NOT NULL DEFAULT 0,
      login_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')),
      speed INTEGER NOT NULL CHECK(speed IN (30, 40, 50, 60)),
      content TEXT NOT NULL,
      word_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      passage_id INTEGER,
      passage_title TEXT NOT NULL,
      student_id TEXT NOT NULL DEFAULT '',
      student_name TEXT NOT NULL DEFAULT 'Guest',
      institute TEXT NOT NULL DEFAULT 'GENERAL',
      language TEXT NOT NULL,
      speed INTEGER NOT NULL,
      timed TEXT NOT NULL,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      marks INTEGER NOT NULL,
      total_marks INTEGER NOT NULL DEFAULT 40,
      mistakes INTEGER NOT NULL DEFAULT 0,
      gross_wpm INTEGER NOT NULL DEFAULT 0,
      net_wpm INTEGER NOT NULL DEFAULT 0,
      accuracy INTEGER NOT NULL DEFAULT 0,
      result_label TEXT NOT NULL,
      typed_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fee_installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT NOT NULL,
      installment_no INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      note TEXT NOT NULL DEFAULT '',
      paid_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      institute_id TEXT NOT NULL DEFAULT 'ALL',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attendance_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_token TEXT UNIQUE NOT NULL,
      student_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      institute_id TEXT NOT NULL,
      login_date TEXT NOT NULL,
      login_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      logout_at TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      ip_address TEXT NOT NULL DEFAULT '',
      device_info TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_logs(login_date);
    CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_logs(student_id);

    CREATE TABLE IF NOT EXISTS passage_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_key TEXT UNIQUE NOT NULL,
      label TEXT NOT NULL,
      language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')),
      speed INTEGER NOT NULL CHECK(speed IN (30, 40, 50, 60)),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      language TEXT NOT NULL CHECK(language IN ('eng', 'mar', 'hin')),
      speed INTEGER NOT NULL CHECK(speed IN (30, 40)),
      to_email TEXT NOT NULL,
      cc_email TEXT NOT NULL DEFAULT '',
      bcc_email TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      attachment TEXT NOT NULL DEFAULT '',
      attachment_2 TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER,
      student_id TEXT NOT NULL DEFAULT '',
      student_name TEXT NOT NULL DEFAULT 'Guest',
      institute TEXT NOT NULL DEFAULT 'GENERAL',
      language TEXT NOT NULL,
      speed INTEGER NOT NULL,
      to_answer TEXT NOT NULL DEFAULT '',
      cc_answer TEXT NOT NULL DEFAULT '',
      bcc_answer TEXT NOT NULL DEFAULT '',
      subject_answer TEXT NOT NULL DEFAULT '',
      message_answer TEXT NOT NULL DEFAULT '',
      attachment_answer TEXT NOT NULL DEFAULT '',
      attachment_2_answer TEXT NOT NULL DEFAULT '',
      marks REAL NOT NULL DEFAULT 0,
      total_marks REAL NOT NULL DEFAULT 5,
      mistakes INTEGER NOT NULL DEFAULT 0,
      result_label TEXT NOT NULL,
      breakdown_json TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing email_questions / email_attempts tables
  const emQCols = db.prepare(`PRAGMA table_info(email_questions)`).all().map((c) => c.name);
  if (!emQCols.includes('cc_email')) db.exec(`ALTER TABLE email_questions ADD COLUMN cc_email TEXT NOT NULL DEFAULT ''`);
  if (!emQCols.includes('bcc_email')) db.exec(`ALTER TABLE email_questions ADD COLUMN bcc_email TEXT NOT NULL DEFAULT ''`);
  if (!emQCols.includes('attachment_2')) db.exec(`ALTER TABLE email_questions ADD COLUMN attachment_2 TEXT NOT NULL DEFAULT ''`);

  const emACols = db.prepare(`PRAGMA table_info(email_attempts)`).all().map((c) => c.name);
  if (!emACols.includes('cc_answer')) db.exec(`ALTER TABLE email_attempts ADD COLUMN cc_answer TEXT NOT NULL DEFAULT ''`);
  if (!emACols.includes('bcc_answer')) db.exec(`ALTER TABLE email_attempts ADD COLUMN bcc_answer TEXT NOT NULL DEFAULT ''`);
  if (!emACols.includes('attachment_2_answer')) db.exec(`ALTER TABLE email_attempts ADD COLUMN attachment_2_answer TEXT NOT NULL DEFAULT ''`);
  if (!emACols.includes('breakdown_json')) db.exec(`ALTER TABLE email_attempts ADD COLUMN breakdown_json TEXT NOT NULL DEFAULT ''`);

  // Safe column migrations if upgrading an existing typing.db file
  const userCols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
  if (!userCols.includes('email')) db.exec(`ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''`);
  if (!userCols.includes('otp_hash')) db.exec(`ALTER TABLE users ADD COLUMN otp_hash TEXT NOT NULL DEFAULT ''`);
  if (!userCols.includes('otp_expires_at')) db.exec(`ALTER TABLE users ADD COLUMN otp_expires_at INTEGER NOT NULL DEFAULT 0`);

  const attemptCols = db.prepare(`PRAGMA table_info(attempts)`).all().map((c) => c.name);
  if (!attemptCols.includes('student_id')) db.exec(`ALTER TABLE attempts ADD COLUMN student_id TEXT NOT NULL DEFAULT ''`);

  const studentCols = db.prepare(`PRAGMA table_info(students)`).all().map((c) => c.name);
  if (!studentCols.includes('subjects')) {
    db.exec(
      `ALTER TABLE students ADD COLUMN subjects TEXT NOT NULL DEFAULT '["eng-30","eng-40","eng-50","eng-60","mar-30","mar-40","hin-30","hin-40"]'`
    );
  }
  if (!studentCols.includes('practice_minutes')) {
    db.exec(`ALTER TABLE students ADD COLUMN practice_minutes INTEGER NOT NULL DEFAULT 7`);
  }
  if (!studentCols.includes('daily_access_minutes')) {
    db.exec(`ALTER TABLE students ADD COLUMN daily_access_minutes INTEGER NOT NULL DEFAULT 0`);
  }
  if (!studentCols.includes('daily_used_seconds')) {
    db.exec(`ALTER TABLE students ADD COLUMN daily_used_seconds INTEGER NOT NULL DEFAULT 0`);
  }
  if (!studentCols.includes('usage_date')) {
    db.exec(`ALTER TABLE students ADD COLUMN usage_date TEXT NOT NULL DEFAULT ''`);
  }
  if (!studentCols.includes('photo_data')) {
    db.exec(`ALTER TABLE students ADD COLUMN photo_data TEXT NOT NULL DEFAULT ''`);
  }
  if (!studentCols.includes('total_fees')) {
    db.exec(`ALTER TABLE students ADD COLUMN total_fees INTEGER NOT NULL DEFAULT 0`);
  }
  if (!studentCols.includes('receipt_number')) {
    db.exec(`ALTER TABLE students ADD COLUMN receipt_number TEXT NOT NULL DEFAULT ''`);
  }
  if (!studentCols.includes('receipt_date')) {
    db.exec(`ALTER TABLE students ADD COLUMN receipt_date TEXT NOT NULL DEFAULT ''`);
  }
  if (!studentCols.includes('backspace_allowed')) {
    db.exec(`ALTER TABLE students ADD COLUMN backspace_allowed INTEGER NOT NULL DEFAULT 1`);
  }
  if (!studentCols.includes('is_handicap')) {
    db.exec(`ALTER TABLE students ADD COLUMN is_handicap INTEGER NOT NULL DEFAULT 0`);
  }

  const sessCols = db.prepare(`PRAGMA table_info(student_sessions)`).all().map((c) => c.name);
  if (!sessCols.includes('ip_address')) db.exec(`ALTER TABLE student_sessions ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''`);
  if (!sessCols.includes('device_info')) db.exec(`ALTER TABLE student_sessions ADD COLUMN device_info TEXT NOT NULL DEFAULT ''`);
  if (!sessCols.includes('last_seen_at')) db.exec(`ALTER TABLE student_sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0`);
  if (!sessCols.includes('login_at')) db.exec(`ALTER TABLE student_sessions ADD COLUMN login_at TEXT NOT NULL DEFAULT ''`);

  const attCols = db.prepare(`PRAGMA table_info(attendance_logs)`).all().map((c) => c.name);
  if (!attCols.includes('ip_address')) db.exec(`ALTER TABLE attendance_logs ADD COLUMN ip_address TEXT NOT NULL DEFAULT ''`);
  if (!attCols.includes('device_info')) db.exec(`ALTER TABLE attendance_logs ADD COLUMN device_info TEXT NOT NULL DEFAULT ''`);

  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('receipt_seq', '0')`).run();

  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online', '1')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_duration_minutes', '0')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('portal_online_until', '')`).run();
  db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES ('offline_message', 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI. Please check back later.')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('email_provider', 'emailjs')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_service_id', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_template_id', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('emailjs_public_key', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('resend_api_key', '')`).run();
  db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES ('resend_from', '')`).run();

  const now = new Date().toISOString();

  // Seed both institutes
  const instStmt = db.prepare(`
    INSERT OR IGNORE INTO institutes (id, name, address, photo_data, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  instStmt.run(
    'SAMARTH',
    'Samarth Computer Typing Institute',
    'Ashoknagar, Satpur, Nashik',
    DEFAULT_SAMARTH_PHOTO,
    now
  );
  instStmt.run(
    'SUMIT',
    'Sumit Computer Typing Institute',
    'Pawan Nagar, Nashik',
    DEFAULT_SUMIT_PHOTO,
    now
  );

  // Ensure default admin account exists
  const adminCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (adminCount === 0) {
    const initialPwd = process.env.ADMIN_DEFAULT_PASSWORD || 'Surajnsk';
    db.prepare(
      'INSERT INTO users (username, password_hash, display_name, email, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('admin', hashPassword(initialPwd), 'SURAJ PRAJAPATI', '', now);
  }

  // Seed 1 demo student per institute only if students table is empty
  const studentCount = db.prepare('SELECT COUNT(*) AS cnt FROM students').get().cnt;
  if (studentCount === 0) {
    const stuStmt = db.prepare(`
      INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, 7, 1, ?)
    `);
    const allSubJson = JSON.stringify(ALL_SUBJECTS);
    stuStmt.run('SAMARTH101', 'Demo Student (Samarth)', 'SAMARTH', hashPassword('123456'), allSubJson, now);
    stuStmt.run('SUMIT101', 'Demo Student (Sumit)', 'SUMIT', hashPassword('123456'), allSubJson, now);
  }

  // Seed starter passages only when passages table is empty (auto-recover from auto-backup.json if DB file was recreated)
  const passageCount = db.prepare('SELECT COUNT(*) AS cnt FROM passages').get().cnt;
  let restoredFromAutoBackup = false;
  if (passageCount === 0 && autoBackupPath && fs.existsSync(autoBackupPath)) {
    try {
      const snap = JSON.parse(fs.readFileSync(autoBackupPath, 'utf8'));
      const snapPassages = Array.isArray(snap?.passages) ? snap.passages : [];
      if (snapPassages.length > 0) {
        const stmt = db.prepare(`
          INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const p of snapPassages) {
          if (!p?.title || !p?.content) continue;
          stmt.run(
            String(p.title),
            String(p.language || 'eng'),
            Number(p.speed || 30),
            String(p.content),
            countWords(p.content),
            p.isActive === undefined ? 1 : p.isActive ? 1 : 0,
            String(p.createdAt || now),
            String(p.updatedAt || now)
          );
        }
        restoredFromAutoBackup = true;
      }
    } catch {
      // Ignore corrupt auto-backup and fall back to starter passages
    }
  }
  if (!restoredFromAutoBackup && passageCount === 0) {
    const stmt = db.prepare(`
      INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `);
    for (const p of STARTER_PASSAGES) {
      stmt.run(p.title, p.language, p.speed, p.content, countWords(p.content), now, now);
    }
  }

  const insertGroupStmt = db.prepare(
    `INSERT OR IGNORE INTO passage_groups (group_key, label, language, speed, is_active, created_at)
     VALUES (?, ?, ?, ?, 1, ?)`
  );
  for (const g of DEFAULT_PASSAGE_GROUPS) {
    insertGroupStmt.run(g.key, g.label, g.language, g.speed, now);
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
  const checkPackStmt = db.prepare(`SELECT value FROM settings WHERE key = ?`);
  const existingTitlesStmt = db.prepare(`SELECT title FROM passages WHERE language = ? AND speed = ?`);
  const insertPackPassageStmt = db.prepare(`
    INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `);
  const markPackSeededStmt = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, '1')`);
  for (const pack of passagePacks) {
    const seededRow = checkPackStmt.get(pack.key);
    if (seededRow && seededRow.value === '1') continue;
    const existing = new Set(
      existingTitlesStmt.all(pack.language, pack.speed).map((r) => String(r.title || '').trim().toLowerCase())
    );
    for (const p of pack.passages) {
      if (existing.has(p.title.trim().toLowerCase())) continue;
      insertPackPassageStmt.run(p.title, p.language, p.speed, p.content, countWords(p.content), now, now);
    }
    markPackSeededStmt.run(pack.key);
  }

  // Seed starter Email Practice questions when empty, and backfill 40 WPM CC/BCC/Attachment 2 once
  const emailCount = db.prepare('SELECT COUNT(*) AS cnt FROM email_questions').get().cnt;
  if (emailCount === 0) {
    const insertEmailStmt = db.prepare(`
      INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const eq of STARTER_EMAIL_QUESTIONS) {
      insertEmailStmt.run(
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
      );
    }
    db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_email_40_cc_bcc_v1', '1')`).run();
  } else {
    const emMigrated = db.prepare(`SELECT value FROM settings WHERE key = 'seed_email_40_cc_bcc_v1'`).get();
    if (!emMigrated) {
      const findBySubj = db.prepare(`SELECT id, cc_email, bcc_email, attachment_2 FROM email_questions WHERE language = ? AND speed = ? AND subject = ? LIMIT 1`);
      const updStmt = db.prepare(`UPDATE email_questions SET to_email = ?, cc_email = ?, bcc_email = ?, attachment = ?, attachment_2 = ? WHERE id = ?`);
      const insStmt = db.prepare(`INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`);
      for (const eq of STARTER_EMAIL_QUESTIONS) {
        const existing = findBySubj.get(eq.language, eq.speed, eq.subject);
        if (!existing && eq.speed === 40) {
          insStmt.run(eq.language, eq.speed, eq.toEmail, eq.ccEmail || '', eq.bccEmail || '', eq.subject, eq.message, eq.attachment || '', eq.attachment2 || '', now);
        } else if (existing && eq.speed === 40 && !existing.cc_email && !existing.bcc_email && !existing.attachment_2) {
          updStmt.run(eq.toEmail, eq.ccEmail || '', eq.bccEmail || '', eq.attachment || '', eq.attachment2 || '', existing.id);
        }
      }
      db.prepare(`UPDATE email_questions SET to_email = 'karale@typingexam.in' WHERE to_email = 'karale@msceia.com'`).run();
      db.prepare(`UPDATE email_questions SET to_email = 'office@typingexam.in' WHERE to_email = 'office@msceia.com'`).run();
      db.prepare(`UPDATE email_questions SET to_email = 'josefmumbai@typingexam.in' WHERE to_email = 'josefmumbai@msceia.com'`).run();
      db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('seed_email_40_cc_bcc_v1', '1')`).run();
    }
  }

  return db;
}
