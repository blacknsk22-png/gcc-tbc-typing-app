import crypto from 'node:crypto';
import { parseSubjects, computeDailyAccessState, computeFeeSummary, examMinutesForHandicap } from './seed.js';

const SESSION_COOKIE = 'gcctbc_typing_sid';
const STUDENT_COOKIE = 'gcctbc_student_sid';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, original] = storedHash.split(':');
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(original, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function hashOtp(otp, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.createHmac('sha256', salt).update(String(otp).trim()).digest('hex');
  return `${salt}:${hash}`;
}

export function verifyOtpHash(otp, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, original] = storedHash.split(':');
  const candidate = crypto.createHmac('sha256', salt).update(String(otp).trim()).digest('hex');
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(original, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createSession(db, username) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, username, expires_at) VALUES (?, ?, ?)').run(
    token,
    username,
    expiresAt
  );
  return { token, expiresAt };
}

export function getSession(db, req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const row = db
    .prepare('SELECT token, username, expires_at FROM sessions WHERE token = ?')
    .get(token);
  if (!row) return null;

  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

export function deleteSession(db, req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[SESSION_COOKIE];
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
}

export function buildSessionCookie(token, maxAgeSec = 60 * 60 * 24 * 7) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function createStudentSession(db, studentId, instituteId, meta = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  const nowMs = Date.now();
  const expiresAt = nowMs + SESSION_TTL_MS;
  const ipAddress = String(meta.ipAddress || '');
  const deviceInfo = String(meta.deviceInfo || '');
  const loginAt = String(meta.loginAt || new Date(nowMs).toISOString());
  db.prepare(
    `INSERT INTO student_sessions (token, student_id, institute_id, expires_at, ip_address, device_info, last_seen_at, login_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(token, studentId, instituteId, expiresAt, ipAddress, deviceInfo, nowMs, loginAt);
  return { token, expiresAt, loginAt, ipAddress, deviceInfo, lastSeenAt: nowMs };
}

export function getStudentSession(db, req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[STUDENT_COOKIE];
  if (!token) return null;

  const row = db
    .prepare(
      'SELECT token, student_id, institute_id, expires_at, ip_address, device_info, last_seen_at, login_at FROM student_sessions WHERE token = ?'
    )
    .get(token);
  if (!row) return null;

  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM student_sessions WHERE token = ?').run(token);
    return null;
  }

  const student = db
    .prepare(
      `SELECT s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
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
    .get(row.student_id);

  if (!student || !student.isActive) {
    db.prepare('DELETE FROM student_sessions WHERE token = ?').run(token);
    return null;
  }

  const installments = db
    .prepare(
      `SELECT id, installment_no AS installmentNo, amount, payment_mode AS paymentMode, note, paid_at AS paidAt
       FROM fee_installments WHERE student_id = ? ORDER BY installment_no ASC, id ASC`
    )
    .all(student.studentId);
  const notifications = db
    .prepare(
      `SELECT id, institute_id AS instituteId, title, message, created_at AS createdAt
       FROM notifications WHERE is_active = 1 AND institute_id IN ('ALL', ?) ORDER BY id DESC`
    )
    .all(student.instituteId);
  const access = computeDailyAccessState(student);
  const isHandicap = Number(student.isHandicap ?? 0) !== 0;
  return {
    ...student,
    isHandicap,
    practiceMinutes: examMinutesForHandicap(isHandicap),
    backspaceAllowed: Number(student.backspaceAllowed ?? 1) !== 0,
    subjects: parseSubjects(student.subjects),
    fees: computeFeeSummary(student, installments),
    notifications,
    ...access
  };
}

export function getStudentToken(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  return cookies[STUDENT_COOKIE] || '';
}

export function deleteStudentSession(db, req) {
  const token = getStudentToken(req);
  if (token) {
    db.prepare('DELETE FROM student_sessions WHERE token = ?').run(token);
  }
  return token;
}

export function buildStudentCookie(token, maxAgeSec = 60 * 60 * 24 * 7) {
  return `${STUDENT_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export function clearStudentCookie() {
  return `${STUDENT_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function parseCookies(header) {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}
