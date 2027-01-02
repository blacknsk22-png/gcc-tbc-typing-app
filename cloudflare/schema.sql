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

CREATE TABLE IF NOT EXISTS student_sessions (
  token TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  institute_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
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
  status TEXT NOT NULL DEFAULT 'ACTIVE'
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance_logs(login_date);
CREATE INDEX IF NOT EXISTS idx_attendance_student ON attendance_logs(student_id);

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
