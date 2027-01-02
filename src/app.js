import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, countWords, normalizeSubjects, parseSubjects } from './db.js';
import {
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
  normalizePassageFingerprint
} from './seed.js';
import { evaluatePassage } from './diff.js';
import { evaluateEmail } from './email-data.js';
import {
  verifyPassword,
  hashPassword,
  createSession,
  getSession,
  deleteSession,
  buildSessionCookie,
  clearSessionCookie,
  createStudentSession,
  getStudentSession,
  getStudentToken,
  deleteStudentSession,
  buildStudentCookie,
  clearStudentCookie
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const VALID_LANGUAGES = new Set(['eng', 'mar', 'hin']);
const VALID_SPEEDS = new Set([30, 40, 50, 60]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function sendFile(res, filePath) {
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'Not found' });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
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

export function createApp({ dbPath } = {}) {
  const db = initDb(dbPath);

  function getStudentInstallments(studentId) {
    return db
      .prepare(
        `SELECT id, installment_no AS installmentNo, amount, payment_mode AS paymentMode, note, paid_at AS paidAt
         FROM fee_installments WHERE student_id = ? ORDER BY installment_no ASC, id ASC`
      )
      .all(studentId);
  }

  function syncAndFetchStudentRow(idOrStudentId, byCode = false) {
    const baseSql = `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
              s.subjects, s.practice_minutes AS practiceMinutes,
              s.daily_access_minutes AS dailyAccessMinutes, s.daily_used_seconds AS dailyUsedSeconds,
              s.usage_date AS usageDate, s.photo_data AS photoData,
              s.total_fees AS totalFees, s.receipt_number AS receiptNumber, s.receipt_date AS receiptDate,
              s.backspace_allowed AS backspaceAllowed, s.is_handicap AS isHandicap, s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
       FROM students s JOIN institutes i ON i.id = s.institute_id`;
    const row = db.prepare(`${baseSql} WHERE ${byCode ? 's.student_id = ?' : 's.id = ?'}`).get(idOrStudentId);
    if (!row) return null;

    const installments = getStudentInstallments(row.studentId);
    const preliminary = computeFeeSummary(row, installments);
    let receiptNumber = String(row.receiptNumber || '');
    let receiptDate = String(row.receiptDate || '');

    if (preliminary.totalFees > 0 && preliminary.remainingFees === 0) {
      if (!receiptNumber) {
        const seqRow = db.prepare(`SELECT value FROM settings WHERE key = 'receipt_seq'`).get();
        const nextSeq = (Number(seqRow?.value || 0) || 0) + 1;
        db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('receipt_seq', ?)`).run(String(nextSeq));
        receiptNumber = formatReceiptNumber(row.instituteId, nextSeq);
        receiptDate = new Date().toISOString();
        db.prepare(`UPDATE students SET receipt_number = ?, receipt_date = ? WHERE id = ?`).run(
          receiptNumber,
          receiptDate,
          row.id
        );
      }
    } else if (receiptNumber) {
      receiptNumber = '';
      receiptDate = '';
      db.prepare(`UPDATE students SET receipt_number = '', receipt_date = '' WHERE id = ?`).run(row.id);
    }

    const updatedRow = { ...row, receiptNumber, receiptDate };
    const isHandicap = Number(updatedRow.isHandicap ?? 0) !== 0;
    return {
      ...updatedRow,
      isHandicap,
      practiceMinutes: examMinutesForHandicap(isHandicap),
      backspaceAllowed: Number(updatedRow.backspaceAllowed ?? 1) !== 0,
      subjects: parseSubjects(updatedRow.subjects),
      fees: computeFeeSummary(updatedRow, installments),
      ...computeDailyAccessState(updatedRow)
    };
  }

  function getActiveStudentNotifications(instituteId) {
    return db
      .prepare(
        `SELECT id, institute_id AS instituteId, title, message, created_at AS createdAt
         FROM notifications WHERE is_active = 1 AND institute_id IN ('ALL', ?) ORDER BY id DESC`
      )
      .all(instituteId);
  }

  function buildFullBackupSnapshot() {
    const institutes = db
      .prepare(
        `SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt
         FROM institutes ORDER BY CASE id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END`
      )
      .all();
    const students = db
      .prepare(
        `SELECT id, student_id AS studentId, full_name AS fullName, institute_id AS instituteId,
                password_hash AS passwordHash, subjects, practice_minutes AS practiceMinutes,
                daily_access_minutes AS dailyAccessMinutes, daily_used_seconds AS dailyUsedSeconds,
                usage_date AS usageDate, photo_data AS photoData,
                total_fees AS totalFees, receipt_number AS receiptNumber, receipt_date AS receiptDate,
                backspace_allowed AS backspaceAllowed, is_handicap AS isHandicap, is_active AS isActive, created_at AS createdAt
         FROM students ORDER BY id ASC`
      )
      .all()
      .map((s) => {
        const installments = getStudentInstallments(s.studentId);
        const isHandicap = Number(s.isHandicap ?? 0) !== 0;
        return {
          ...s,
          isHandicap,
          practiceMinutes: examMinutesForHandicap(isHandicap),
          backspaceAllowed: Number(s.backspaceAllowed ?? 1) !== 0,
          subjects: parseSubjects(s.subjects),
          installments,
          ...computeDailyAccessState(s)
        };
      });
    const notifications = db
      .prepare(
        `SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt
         FROM notifications ORDER BY id ASC`
      )
      .all();
    const passages = db
      .prepare(
        `SELECT id, title, language, speed, content, word_count AS wordCount,
                is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
         FROM passages ORDER BY id ASC`
      )
      .all();
    const attendanceLogs = db
      .prepare(
        `SELECT id, session_token AS sessionToken, student_id AS studentId, full_name AS fullName,
                institute_id AS instituteId, login_date AS loginDate, login_at AS loginAt,
                last_active_at AS lastActiveAt, logout_at AS logoutAt,
                duration_seconds AS durationSeconds, status
         FROM attendance_logs ORDER BY id ASC`
      )
      .all();
    return {
      format: 'gcctbc-typing-backup-v1',
      exportedAt: new Date().toISOString(),
      developer: 'SURAJ PRAJAPATI',
      portal: getPortalStatus(),
      institutes,
      students,
      notifications,
      attendanceLogs,
      passages
    };
  }

  function writeServerAutoBackup() {
    if (!db._autoBackupPath) return;
    try {
      const snap = buildFullBackupSnapshot();
      const tmpPath = `${db._autoBackupPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(snap, null, 2));
      fs.renameSync(tmpPath, db._autoBackupPath);
      db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {
      // ignore non-fatal auto-backup errors
    }
  }

  function getPortalStatus() {
    const onlineRow = db.prepare(`SELECT value FROM settings WHERE key = 'portal_online'`).get();
    const durRow = db.prepare(`SELECT value FROM settings WHERE key = 'portal_duration_minutes'`).get();
    const untilRow = db.prepare(`SELECT value FROM settings WHERE key = 'portal_online_until'`).get();
    const msgRow = db.prepare(`SELECT value FROM settings WHERE key = 'offline_message'`).get();
    const manualOnline = (onlineRow ? onlineRow.value : '1') === '1';
    const durationMinutes = Math.max(0, Number(durRow ? durRow.value : 0) || 0);
    const rawUntil = untilRow ? String(untilRow.value || '').trim() : '';
    const untilMs = rawUntil ? Date.parse(rawUntil) : NaN;
    let effectiveOnline = manualOnline;
    let remainingSeconds = 0;
    if (manualOnline && rawUntil && Number.isFinite(untilMs)) {
      const diffMs = untilMs - Date.now();
      if (diffMs <= 0) {
        effectiveOnline = false;
      } else {
        remainingSeconds = Math.ceil(diffMs / 1000);
      }
    }
    return {
      online: effectiveOnline,
      manualOnline,
      durationMinutes,
      onlineUntil: rawUntil || null,
      remainingSeconds,
      message:
        msgRow?.value ||
        'Practice Portal is currently turned OFF by SURAJ PRAJAPATI. Please check back later.'
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url, 'http://localhost');
      const pathname = urlObj.pathname;
      const method = req.method.toUpperCase();

      // --- Public APIs ---
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, developer: 'SURAJ PRAJAPATI', ...getPortalStatus() });
      }

      if (method === 'GET' && pathname === '/api/portal-status') {
        return sendJson(res, 200, getPortalStatus());
      }

      // Block student practice routes when Admin turns Portal OFF (Band)
      const isStudentApi =
        pathname === '/api/passages' ||
        pathname === '/api/passages/random' ||
        pathname === '/api/attempts' ||
        /^\/api\/attempts\/\d+$/.test(pathname);
      const isStudentPage =
        pathname === '/' ||
        pathname === '/index.html' ||
        pathname === '/practice' ||
        pathname === '/practice/' ||
        pathname === '/result' ||
        pathname === '/result/' ||
        /^\/(eng|mar|hin)\/(yes|no)\/(30|40|50|60)\/?$/.test(pathname);

      if (isStudentApi || isStudentPage) {
        const status = getPortalStatus();
        if (!status.online) {
          if (isStudentApi) {
            return sendJson(res, 503, { error: status.message, portalOffline: true });
          }
          return sendFile(res, path.join(PUBLIC_DIR, 'offline.html'));
        }
      }

      if (method === 'GET' && pathname === '/api/stats') {
        const passagesCount = db.prepare('SELECT COUNT(*) AS cnt FROM passages WHERE is_active = 1').get().cnt;
        const attemptsCount = db.prepare('SELECT COUNT(*) AS cnt FROM attempts').get().cnt;
        return sendJson(res, 200, { passagesCount, attemptsCount });
      }

      if (method === 'GET' && pathname === '/api/institutes') {
        const institutes = db
          .prepare(
            `SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt
             FROM institutes ORDER BY CASE id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END`
          )
          .all();
        return sendJson(res, 200, { institutes });
      }

      // --- Student Auth APIs ---
      if (method === 'POST' && pathname === '/api/student/login') {
        const portalStatus = getPortalStatus();
        if (!portalStatus.online) {
          return sendJson(res, 503, { error: portalStatus.message, portalOffline: true });
        }
        const body = await readJsonBody(req);
        const instituteId = String(body.instituteId || '').trim().toUpperCase();
        const studentId = String(body.studentId || '').trim().toUpperCase();
        const password = String(body.password || '');

        if (!studentId || !password) {
          return sendJson(res, 400, { error: 'Student ID and Password are required.' });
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
          ? db.prepare(`${baseSql} WHERE UPPER(s.student_id) = ? AND UPPER(s.institute_id) = ?`).get(studentId, instituteId)
          : db.prepare(`${baseSql} WHERE UPPER(s.student_id) = ?`).get(studentId);

        if (!student || !verifyPassword(password, student.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid Institute, Student ID, or Password.' });
        }
        if (!student.isActive) {
          return sendJson(res, 403, { error: 'This student ID is blocked by Admin. Contact SURAJ PRAJAPATI.' });
        }

        const cleanupStaleSessions = (studentIdFilter = null) => {
          const nowMs = Date.now();
          const rows = studentIdFilter
            ? db
                .prepare(
                  `SELECT token, student_id AS studentId, expires_at AS expiresAt, last_seen_at AS lastSeenAt, login_at AS loginAt
                   FROM student_sessions WHERE UPPER(student_id) = ?`
                )
                .all(String(studentIdFilter).trim().toUpperCase())
            : db
                .prepare(
                  `SELECT token, student_id AS studentId, expires_at AS expiresAt, last_seen_at AS lastSeenAt, login_at AS loginAt
                   FROM student_sessions`
                )
                .all();
          for (const row of rows) {
            const att = db
              .prepare('SELECT id, login_at AS loginAt, last_active_at AS lastActiveAt, duration_seconds AS durationSeconds, logout_at AS logoutAt FROM attendance_logs WHERE session_token = ?')
              .get(row.token);
            let lastSeenMs = Number(row.lastSeenAt || 0);
            if (!lastSeenMs && att?.lastActiveAt) {
              const parsed = Date.parse(att.lastActiveAt);
              if (Number.isFinite(parsed)) lastSeenMs = parsed;
            }
            if (!lastSeenMs && row.loginAt) {
              const parsed = Date.parse(row.loginAt);
              if (Number.isFinite(parsed)) lastSeenMs = parsed;
            }
            const expired = Number(row.expiresAt || 0) < nowMs;
            const stale = lastSeenMs > 0 && nowMs - lastSeenMs > STALE_SESSION_TIMEOUT_MS;
            if (expired || stale) {
              db.prepare('DELETE FROM student_sessions WHERE token = ?').run(row.token);
              if (att && !att.logoutAt) {
                const closeIso = lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : new Date(nowMs).toISOString();
                const loginMs = Date.parse(att.loginAt || closeIso);
                const elapsed = Number.isFinite(loginMs)
                  ? Math.max(0, Math.min(86400, Math.round((Date.parse(closeIso) - loginMs) / 1000)))
                  : 0;
                const dur = Math.max(Number(att.durationSeconds) || 0, elapsed);
                db.prepare(
                  `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'DISCONNECTED' WHERE id = ?`
                ).run(closeIso, closeIso, dur, att.id);
              }
            }
          }
        };

        const access = computeDailyAccessState(student);
        if (access.limitReached) {
          cleanupStaleSessions(student.studentId);
          return sendJson(res, 403, {
            error: DAILY_TIME_EXPIRED_ERROR,
            dailyLimitReached: true,
            access
          });
        }

        cleanupStaleSessions(student.studentId);
        const existingActive = db
          .prepare('SELECT token, ip_address AS ipAddress, device_info AS deviceInfo, login_at AS loginAt FROM student_sessions WHERE UPPER(student_id) = ? LIMIT 1')
          .get(student.studentId.toUpperCase());
        if (existingActive) {
          return sendJson(res, 409, {
            error: ALREADY_LOGGED_IN_ERROR,
            alreadyLoggedIn: true,
            activeDevice: existingActive.deviceInfo || 'Another PC'
          });
        }

        const ipAddress = extractClientIp((name) => req.headers[name], req.socket?.remoteAddress || '');
        const deviceInfo = parseDeviceInfo(req.headers['user-agent'] || '');
        const nowIso = new Date().toISOString();
        const todayIst = getIstDateStr();

        const enriched = syncAndFetchStudentRow(student.id);
        const subjects = parseSubjects(student.subjects);
        const isHandicap = Number(student.isHandicap ?? 0) !== 0;
        const practiceMinutes = examMinutesForHandicap(isHandicap);
        const session = createStudentSession(db, student.studentId, student.instituteId, {
          ipAddress,
          deviceInfo,
          loginAt: nowIso
        });
        db.prepare(
          `INSERT INTO attendance_logs (session_token, student_id, full_name, institute_id, login_date, login_at, last_active_at, logout_at, duration_seconds, status, ip_address, device_info)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', 0, 'ACTIVE', ?, ?)`
        ).run(session.token, student.studentId, student.fullName, student.instituteId, todayIst, nowIso, nowIso, ipAddress, deviceInfo);
        return sendJson(
          res,
          200,
          {
            ok: true,
            student: {
              studentId: student.studentId,
              fullName: student.fullName,
              instituteId: student.instituteId,
              instituteName: student.instituteName,
              instituteAddress: student.instituteAddress,
              institutePhoto: student.institutePhoto,
              photoData: student.photoData || '',
              isHandicap,
              practiceMinutes,
              backspaceAllowed: Number(student.backspaceAllowed ?? 1) !== 0,
              subjects,
              fees: enriched?.fees || computeFeeSummary(student, []),
              notifications: getActiveStudentNotifications(student.instituteId),
              ...access
            }
          },
          { 'Set-Cookie': buildStudentCookie(session.token) }
        );
      }

      if (method === 'POST' && pathname === '/api/student/logout') {
        const token = deleteStudentSession(db, req);
        if (token) {
          const attRow = db
            .prepare('SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE session_token = ?')
            .get(token);
          if (attRow) {
            const nowMs = Date.now();
            const nowIso = new Date(nowMs).toISOString();
            const elapsed = Math.max(0, Math.min(86400, Math.round((nowMs - Date.parse(attRow.loginAt || nowIso)) / 1000)));
            const dur = Math.max(Number(attRow.durationSeconds) || 0, elapsed);
            db.prepare(
              `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'LOGGED_OUT' WHERE id = ?`
            ).run(nowIso, nowIso, dur, attRow.id);
          }
        }
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearStudentCookie() });
      }

      if (method === 'GET' && pathname === '/api/student/me') {
        const student = getStudentSession(db, req);
        if (!student) {
          return sendJson(res, 401, { authenticated: false });
        }
        const stuToken = getStudentToken(req);
        if (stuToken) {
          db.prepare('UPDATE student_sessions SET last_seen_at = ? WHERE token = ?').run(Date.now(), stuToken);
        }
        if (student.limitReached) {
          const token = deleteStudentSession(db, req);
          if (token) {
            const nowIso = new Date().toISOString();
            db.prepare(
              `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, status = 'AUTO_CLOSED' WHERE session_token = ? AND logout_at = ''`
            ).run(nowIso, nowIso, token);
          }
          return sendJson(res, 403, {
            authenticated: false,
            dailyLimitReached: true,
            error: DAILY_TIME_EXPIRED_ERROR
          });
        }
        return sendJson(res, 200, { authenticated: true, student });
      }

      if (method === 'POST' && pathname === '/api/student/ping') {
        const student = getStudentSession(db, req);
        if (!student) {
          return sendJson(res, 401, { error: 'Student login required or logged out by Admin.', loginRequired: true });
        }
        const body = await readJsonBody(req);
        const delta = Math.max(0, Math.min(45, Math.round(Number(body.deltaSeconds || 0))));
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const todayIst = getIstDateStr(nowMs);
        const stuToken = getStudentToken(req);
        if (stuToken) {
          db.prepare('UPDATE student_sessions SET last_seen_at = ? WHERE token = ?').run(nowMs, stuToken);
          const attRow = db
            .prepare('SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE session_token = ?')
            .get(stuToken);
          if (attRow) {
            const elapsed = Math.max(0, Math.min(86400, Math.round((nowMs - Date.parse(attRow.loginAt || nowIso)) / 1000)));
            const nextDur = Math.max((Number(attRow.durationSeconds) || 0) + delta, elapsed);
            db.prepare(
              `UPDATE attendance_logs SET last_active_at = ?, duration_seconds = ? WHERE id = ?`
            ).run(nowIso, Math.min(86400, nextDur), attRow.id);
          }
        }
        const nextUsed = student.usageDate === todayIst ? student.dailyUsedSeconds + delta : delta;
        if (delta > 0 || student.usageDate !== todayIst) {
          db.prepare('UPDATE students SET daily_used_seconds = ?, usage_date = ? WHERE student_id = ?').run(
            nextUsed,
            todayIst,
            student.studentId
          );
        }
        const access = computeDailyAccessState({
          dailyAccessMinutes: student.dailyAccessMinutes,
          dailyUsedSeconds: nextUsed,
          usageDate: todayIst
        });
        if (access.limitReached) {
          const token = deleteStudentSession(db, req);
          if (token) {
            db.prepare(
              `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, status = 'AUTO_CLOSED' WHERE session_token = ? AND logout_at = ''`
            ).run(nowIso, nowIso, token);
          }
          return sendJson(res, 403, {
            error: DAILY_TIME_EXPIRED_ERROR,
            dailyLimitReached: true,
            access
          });
        }
        const notifications = getActiveStudentNotifications(student.instituteId);
        return sendJson(res, 200, { ok: true, access, notifications });
      }

      // Require authenticated Student (or Admin testing) for practice & attempt endpoints
      const studentSession = isStudentApi ? getStudentSession(db, req) : null;
      const adminSessionForStudentApi = isStudentApi ? getSession(db, req) : null;
      if (isStudentApi && !studentSession && !adminSessionForStudentApi) {
        return sendJson(res, 401, { error: 'Student login required.', loginRequired: true });
      }
      const isStrictStudent = Boolean(studentSession && !adminSessionForStudentApi);
      if (
        isStrictStudent &&
        studentSession.limitReached &&
        (pathname === '/api/passages' || pathname === '/api/passages/random')
      ) {
        return sendJson(res, 403, {
          error: `Aaj ka aapka ${formatDailyHoursLabel(studentSession.dailyAccessMinutes)} online practice time poora ho gaya hai. Kal wapas login karein ya Admin SURAJ PRAJAPATI se time badhwayein.`,
          dailyLimitReached: true
        });
      }
      const hasSubject = (lang, spd) =>
        !isStrictStudent || studentSession.subjects.includes(`${lang}-${spd}`);

      if (method === 'GET' && pathname === '/api/passages') {
        const language = urlObj.searchParams.get('language');
        const speed = urlObj.searchParams.get('speed');
        if (language && speed && !hasSubject(language, Number(speed))) {
          return sendJson(res, 403, { error: 'This subject is not assigned to your Student ID.' });
        }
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

        let rows = db
          .prepare(
            `SELECT id, title, language, speed, word_count AS wordCount, created_at AS createdAt
             FROM passages
             WHERE ${clauses.join(' AND ')}
             ORDER BY id DESC`
          )
          .all(...params);
        if (isStrictStudent) {
          rows = rows.filter((p) => hasSubject(p.language, p.speed));
        }
        const hlRows = db
          .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at', 'passage_highlight_student_overrides')`)
          .all();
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
        const stuKey = String(studentSession?.studentId || '').trim().toUpperCase();
        const stuOv = stuKey && hlOverrides[stuKey] && typeof hlOverrides[stuKey] === 'object' ? hlOverrides[stuKey] : null;
        const highlightEnabled = stuOv && stuOv.enabled !== undefined ? Boolean(stuOv.enabled) : globalHlEnabled;
        const highlightResetAt = stuOv && stuOv.resetAt !== undefined ? String(stuOv.resetAt || '').trim() : globalHlResetAt;

        const statusByPid = new Map();
        if (highlightEnabled && studentSession?.studentId) {
          const attRows = highlightResetAt
            ? db
                .prepare(
                  `SELECT passage_id AS passageId, result_label AS resultLabel
                   FROM attempts WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL AND created_at >= ?`
                )
                .all(studentSession.studentId, highlightResetAt)
            : db
                .prepare(
                  `SELECT passage_id AS passageId, result_label AS resultLabel
                   FROM attempts WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL`
                )
                .all(studentSession.studentId);
          for (const a of attRows) {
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
        if (studentSession?.studentId) {
          const lastRow =
            language && speed
              ? db
                  .prepare(
                    `SELECT passage_id AS passageId FROM attempts
                     WHERE UPPER(student_id) = UPPER(?) AND language = ? AND speed = ? AND passage_id IS NOT NULL
                     ORDER BY id DESC LIMIT 1`
                  )
                  .get(studentSession.studentId, language, Number(speed))
              : db
                  .prepare(
                    `SELECT passage_id AS passageId FROM attempts
                     WHERE UPPER(student_id) = UPPER(?) AND passage_id IS NOT NULL
                     ORDER BY id DESC LIMIT 1`
                  )
                  .get(studentSession.studentId);
          lastAttemptedPassageId = Number(lastRow?.passageId || 0);
        }
        return sendJson(res, 200, {
          highlightEnabled,
          lastAttemptedPassageId,
          passages: rows.map((p) => {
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
        const language = String(urlObj.searchParams.get('language') || 'eng').toLowerCase();
        const speed = Number(urlObj.searchParams.get('speed') || 30);
        const passageId = urlObj.searchParams.get('passageId');
        const excludeId = Number(urlObj.searchParams.get('excludeId') || 0);

        if (!hasSubject(language, speed)) {
          return sendJson(res, 403, { error: 'This subject is not assigned to your Student ID.' });
        }

        let passage = null;
        if (passageId) {
          const candidate = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount
               FROM passages WHERE id = ? AND is_active = 1`
            )
            .get(Number(passageId));
          if (candidate && !hasSubject(candidate.language, candidate.speed)) {
            return sendJson(res, 403, { error: 'This passage subject is not assigned to your Student ID.' });
          }
          passage = candidate;
        }

        if (!passage) {
          const candidates = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount
               FROM passages
               WHERE language = ? AND speed = ? AND is_active = 1`
            )
            .all(language, speed);

          let pool = candidates;
          if (pool.length > 1 && excludeId) {
            pool = pool.filter((p) => p.id !== excludeId);
          }

          if (pool.length === 0) {
            pool = db
              .prepare(
                `SELECT id, title, language, speed, content, word_count AS wordCount
                 FROM passages WHERE language = ? AND is_active = 1`
              )
              .all(language)
              .filter((p) => hasSubject(p.language, p.speed));
          }

          if (pool.length > 0) {
            passage = pool[Math.floor(Math.random() * pool.length)];
          }
        }

        if (!passage) {
          return sendJson(res, 404, { error: 'No passage available for this selection yet.' });
        }
        return sendJson(res, 200, { passage });
      }

      if (method === 'POST' && pathname === '/api/attempts') {
        const body = await readJsonBody(req);
        const passageId = Number(body.passageId);
        const typedText = String(body.typedText ?? '');
        const timed = body.timed === 'yes' ? 'yes' : 'no';
        const elapsedSeconds = Math.max(0, Math.round(Number(body.elapsedSeconds || 0)));
        const studentId = studentSession ? studentSession.studentId : 'ADMIN';
        const studentName = studentSession
          ? studentSession.fullName
          : String(body.studentName || 'Admin Preview').trim().slice(0, 80) || 'Admin Preview';
        const institute = studentSession ? studentSession.instituteId : 'SAMARTH';

        const passage = db
          .prepare('SELECT id, title, language, speed, content FROM passages WHERE id = ?')
          .get(passageId);

        if (!passage) {
          return sendJson(res, 404, { error: 'Passage not found.' });
        }
        if (!hasSubject(passage.language, passage.speed)) {
          return sendJson(res, 403, { error: 'This subject is not assigned to your Student ID.' });
        }

        const evaluation = evaluatePassage(passage.content, typedText, 40, 1, elapsedSeconds);
        const now = new Date().toISOString();

        const info = db
          .prepare(
            `INSERT INTO attempts (
              passage_id, passage_title, student_id, student_name, institute, language, speed, timed,
              elapsed_seconds, marks, total_marks, mistakes, gross_wpm, net_wpm, accuracy,
              result_label, typed_text, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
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
          );

        return sendJson(res, 201, {
          attemptId: Number(info.lastInsertRowid),
          passage: {
            id: passage.id,
            title: passage.title,
            language: passage.language,
            speed: passage.speed,
            content: passage.content
          },
          evaluation
        });
      }

      const attemptMatch = pathname.match(/^\/api\/attempts\/(\d+)$/);
      if (method === 'GET' && attemptMatch) {
        const id = Number(attemptMatch[1]);
        const row = db.prepare('SELECT * FROM attempts WHERE id = ?').get(id);
        if (!row) {
          return sendJson(res, 404, { error: 'Attempt not found.' });
        }
        const passage = row.passage_id
          ? db.prepare('SELECT id, title, language, speed, content FROM passages WHERE id = ?').get(row.passage_id)
          : null;
        const questionText = passage ? passage.content : '';
        const evaluation = evaluatePassage(questionText, row.typed_text, row.total_marks, 1, row.elapsed_seconds);

        return sendJson(res, 200, {
          attempt: {
            id: row.id,
            passageId: row.passage_id,
            passageTitle: row.passage_title,
            studentId: row.student_id,
            studentName: row.student_name,
            institute: row.institute,
            language: row.language,
            speed: row.speed,
            timed: row.timed,
            elapsedSeconds: row.elapsed_seconds,
            typedText: row.typed_text,
            createdAt: row.created_at
          },
          questionText,
          evaluation
        });
      }

      // --- Admin Auth APIs ---
      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');

        const user = db
          .prepare('SELECT username, password_hash, display_name FROM users WHERE username = ?')
          .get(username);
        if (!user || !verifyPassword(password, user.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid username or password.' });
        }

        const session = createSession(db, user.username);
        return sendJson(
          res,
          200,
          { ok: true, username: user.username, displayName: user.display_name },
          { 'Set-Cookie': buildSessionCookie(session.token) }
        );
      }

      if (method === 'POST' && pathname === '/api/admin/logout') {
        deleteSession(db, req);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
      }

      if (method === 'GET' && pathname === '/api/admin/me') {
        const session = getSession(db, req);
        if (!session) {
          return sendJson(res, 401, { authenticated: false });
        }
        const user = db
          .prepare('SELECT username, display_name FROM users WHERE username = ?')
          .get(session.username);
        return sendJson(res, 200, {
          authenticated: true,
          username: user?.username || session.username,
          displayName: user?.display_name || 'SURAJ PRAJAPATI'
        });
      }

      // --- Protected Admin APIs ---
      if (pathname.startsWith('/api/admin/')) {
        const session = getSession(db, req);
        if (!session) {
          return sendJson(res, 401, { error: 'Admin authentication required.' });
        }

        if (method === 'POST' && pathname === '/api/admin/portal-status') {
          const body = await readJsonBody(req);
          const isOnline = Boolean(body.online);
          const rawDur = body.durationMinutes === undefined ? 0 : Math.round(Number(body.durationMinutes));
          const durationMinutes = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(10080, rawDur) : 0;
          let onlineUntil = '';
          if (isOnline) {
            if (body.onlineUntil) {
              onlineUntil = String(body.onlineUntil);
            } else if (durationMinutes > 0) {
              onlineUntil = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();
            }
          }
          db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online', ?)`).run(isOnline ? '1' : '0');
          db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_duration_minutes', ?)`).run(String(durationMinutes));
          db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online_until', ?)`).run(onlineUntil);
          if (body.message !== undefined) {
            const msg = String(body.message || '').trim() || 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI.';
            db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('offline_message', ?)`).run(msg);
          }
          writeServerAutoBackup();
          return sendJson(res, 200, getPortalStatus());
        }

        if (pathname === '/api/admin/passage-highlight-settings') {
          const readHl = () => {
            const hlRows = db
              .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at')`)
              .all();
            const hlMap = Object.fromEntries(hlRows.map((r) => [r.key, r.value]));
            return {
              enabled: (hlMap.passage_status_highlight ?? '1') !== '0',
              resetAt: String(hlMap.passage_highlight_reset_at || '').trim()
            };
          };
          if (method === 'GET') return sendJson(res, 200, readHl());
          if (method === 'POST') {
            const body = await readJsonBody(req);
            if (body.enabled !== undefined) {
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_status_highlight', ?)`).run(
                body.enabled ? '1' : '0'
              );
            }
            if (body.resetNow) {
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_reset_at', ?)`).run(
                new Date().toISOString()
              );
            } else if (body.restoreAll) {
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_reset_at', '')`).run();
            }
            writeServerAutoBackup();
            return sendJson(res, 200, readHl());
          }
        }

        if (method === 'POST' && pathname === '/api/admin/change-password') {
          const body = await readJsonBody(req);
          const currentPassword = String(body.currentPassword || '');
          const newUsername = String(body.newUsername || '').trim();
          const newPassword = String(body.newPassword || '');

          const user = db
            .prepare('SELECT id, username, password_hash FROM users WHERE username = ?')
            .get(session.username);
          if (!user || !verifyPassword(currentPassword, user.password_hash)) {
            return sendJson(res, 400, { error: 'Current password is incorrect.' });
          }
          if (newUsername && newUsername.length < 3) {
            return sendJson(res, 400, { error: 'New User ID must be at least 3 characters.' });
          }
          if (newPassword && newPassword.length < 4) {
            return sendJson(res, 400, { error: 'New password must be at least 4 characters.' });
          }

          const targetUsername = newUsername || user.username;
          if (!newPassword && targetUsername === user.username) {
            return sendJson(res, 400, { error: 'Enter a new password or new User ID.' });
          }

          if (newPassword) {
            db.prepare('UPDATE users SET username = ?, password_hash = ? WHERE id = ?').run(
              targetUsername,
              hashPassword(newPassword),
              user.id
            );
          } else {
            db.prepare('UPDATE users SET username = ? WHERE id = ?').run(targetUsername, user.id);
          }
          if (targetUsername !== user.username) {
            db.prepare('UPDATE sessions SET username = ? WHERE username = ?').run(targetUsername, user.username);
          }
          return sendJson(res, 200, { ok: true, username: targetUsername });
        }

        // --- Admin Institutes & Photos ---
        if (method === 'GET' && pathname === '/api/admin/institutes') {
          const institutes = db
            .prepare(
              `SELECT i.id, i.name, i.address, i.photo_data AS photoData, i.updated_at AS updatedAt,
                      (SELECT COUNT(*) FROM students s WHERE s.institute_id = i.id) AS studentCount
               FROM institutes i
               ORDER BY CASE i.id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END, i.id ASC`
            )
            .all();
          return sendJson(res, 200, { institutes });
        }

        if (method === 'POST' && pathname === '/api/admin/institutes') {
          const body = await readJsonBody(req);
          const id = String(body.id || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
          const name = String(body.name || '').trim();
          const address = String(body.address || '').trim();
          const photoData = body.photoData ? String(body.photoData) : '';
          if (!id || id.length < 2 || id.length > 24) {
            return sendJson(res, 400, { error: 'Institute Code/ID must be 2–24 characters (A-Z, 0-9, _ or -).' });
          }
          if (!name || !address) {
            return sendJson(res, 400, { error: 'Institute Name and Address are required.' });
          }
          const dup = db.prepare('SELECT id FROM institutes WHERE id = ?').get(id);
          if (dup) {
            return sendJson(res, 409, { error: `Institute ID "${id}" already exists.` });
          }
          const now = new Date().toISOString();
          db.prepare('INSERT INTO institutes (id, name, address, photo_data, updated_at) VALUES (?, ?, ?, ?, ?)').run(
            id,
            name,
            address,
            photoData,
            now
          );
          const institute = db
            .prepare(
              `SELECT i.id, i.name, i.address, i.photo_data AS photoData, i.updated_at AS updatedAt, 0 AS studentCount
               FROM institutes i WHERE i.id = ?`
            )
            .get(id);
          writeServerAutoBackup();
          return sendJson(res, 201, { institute });
        }

        const adminInstMatch = pathname.match(/^\/api\/admin\/institutes\/([A-Za-z0-9_-]+)$/);
        if (method === 'DELETE' && adminInstMatch) {
          const instId = adminInstMatch[1].toUpperCase();
          const existing = db.prepare('SELECT * FROM institutes WHERE id = ?').get(instId);
          if (!existing) return sendJson(res, 404, { error: 'Institute not found.' });
          const stuCnt = db.prepare('SELECT COUNT(*) AS cnt FROM students WHERE UPPER(institute_id) = ?').get(instId);
          if ((stuCnt?.cnt || 0) > 0) {
            return sendJson(res, 409, {
              error: `Cannot delete "${instId}" because ${stuCnt.cnt} student(s) are assigned to it. Pehle un students ka institute change ya delete karein.`
            });
          }
          db.prepare('DELETE FROM notifications WHERE UPPER(institute_id) = ?').run(instId);
          db.prepare('DELETE FROM institutes WHERE id = ?').run(instId);
          writeServerAutoBackup();
          return sendJson(res, 200, { ok: true, deletedId: instId });
        }
        if (method === 'PUT' && adminInstMatch) {
          const instId = adminInstMatch[1].toUpperCase();
          const existing = db.prepare('SELECT * FROM institutes WHERE id = ?').get(instId);
          if (!existing) {
            return sendJson(res, 404, { error: 'Institute not found.' });
          }
          const body = await readJsonBody(req);
          const name = String(body.name ?? existing.name).trim();
          const address = String(body.address ?? existing.address).trim();
          const photoData = body.photoData !== undefined ? String(body.photoData) : existing.photo_data;
          if (!name || !address) {
            return sendJson(res, 400, { error: 'Institute name and address are required.' });
          }
          const now = new Date().toISOString();
          db.prepare('UPDATE institutes SET name = ?, address = ?, photo_data = ?, updated_at = ? WHERE id = ?').run(
            name,
            address,
            photoData,
            now,
            instId
          );
          const institute = db
            .prepare('SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt FROM institutes WHERE id = ?')
            .get(instId);
          writeServerAutoBackup();
          return sendJson(res, 200, { institute });
        }

        // --- Admin Students CRUD ---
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
          const rawStudents = db
            .prepare(
              `SELECT s.id
               FROM students s
               JOIN institutes i ON i.id = s.institute_id
               WHERE ${clauses.join(' AND ')}
               ORDER BY s.id DESC`
            )
            .all(...params);
          const hlRows = db
            .prepare(`SELECT key, value FROM settings WHERE key IN ('passage_status_highlight', 'passage_highlight_reset_at', 'passage_highlight_student_overrides')`)
            .all();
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
          const students = rawStudents
            .map((r) => syncAndFetchStudentRow(r.id))
            .filter(Boolean)
            .map((s) => {
              const sk = String(s.studentId || '').trim().toUpperCase();
              const ov = hlOverrides[sk] && typeof hlOverrides[sk] === 'object' ? hlOverrides[sk] : null;
              return {
                ...s,
                highlightState: {
                  enabled: ov && ov.enabled !== undefined ? Boolean(ov.enabled) : globalHlEnabled,
                  resetAt: ov && ov.resetAt !== undefined ? String(ov.resetAt || '').trim() : globalHlResetAt,
                  hasOverride: Boolean(ov)
                }
              };
            });
          return sendJson(res, 200, { students });
        }

        const stuHlMatch = pathname.match(/^\/api\/admin\/students\/([^/]+)\/passage-highlight$/);
        if (method === 'POST' && stuHlMatch) {
          const targetSid = decodeURIComponent(stuHlMatch[1]).trim().toUpperCase();
          if (!targetSid) return sendJson(res, 400, { error: 'Student ID required.' });
          const body = await readJsonBody(req);
          const hlRow = db.prepare(`SELECT value FROM settings WHERE key = 'passage_highlight_student_overrides'`).get();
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
          db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('passage_highlight_student_overrides', ?)`).run(
            JSON.stringify(hlOverrides)
          );
          writeServerAutoBackup();
          return sendJson(res, 200, { ok: true, studentId: targetSid, override: prev });
        }

        if (method === 'POST' && pathname === '/api/admin/students') {
          const body = await readJsonBody(req);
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
          const photoData = body.photoData ? String(body.photoData) : '';
          const totalFees = Math.max(0, Math.round(Number(body.totalFees ?? 0) || 0));
          const initPaid = Math.max(0, Math.round(Number(body.initialPaidAmount ?? 0) || 0));
          const initMode = String(body.initialPaymentMode || 'Cash').trim() || 'Cash';
          const initNote = String(body.initialNote || '').trim();

          if (!studentId || studentId.length < 3) {
            return sendJson(res, 400, { error: 'Student ID (min 3 chars) is required.' });
          }
          if (!fullName) {
            return sendJson(res, 400, { error: 'Student full name is required.' });
          }
          const inst = db.prepare('SELECT id FROM institutes WHERE id = ?').get(instituteId);
          if (!inst) {
            return sendJson(res, 400, { error: 'Valid Institute is required.' });
          }
          if (password.length < 4) {
            return sendJson(res, 400, { error: 'Password must be at least 4 characters.' });
          }
          if (subjects.length === 0) {
            return sendJson(res, 400, { error: 'Select at least one subject for this student.' });
          }
          if (!Number.isFinite(practiceMinutes) || practiceMinutes < 1 || practiceMinutes > 180) {
            return sendJson(res, 400, { error: 'Practice time must be between 1 and 180 minutes.' });
          }
          if (initPaid > 0 && totalFees <= 0) {
            return sendJson(res, 400, { error: 'Enter Total Fees before recording a paid installment.' });
          }
          if (initPaid > totalFees) {
            return sendJson(res, 400, { error: 'Paid amount cannot exceed Total Fees.' });
          }
          const duplicate = db.prepare('SELECT id FROM students WHERE UPPER(student_id) = ?').get(studentId);
          if (duplicate) {
            return sendJson(res, 409, { error: `Student ID "${studentId}" already exists.` });
          }

          const now = new Date().toISOString();
          const info = db
            .prepare(
              `INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, backspace_allowed, is_handicap, is_active, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 1, ?)`
            )
            .run(studentId, fullName, instituteId, hashPassword(password), JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, getIstDateStr(), photoData, totalFees, backspaceAllowed, isHandicap, now);

          if (initPaid > 0) {
            db.prepare(
              `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at)
               VALUES (?, 1, ?, ?, ?, ?)`
            ).run(studentId, initPaid, initMode, initNote, now);
          }

          const student = syncAndFetchStudentRow(Number(info.lastInsertRowid));
          writeServerAutoBackup();
          return sendJson(res, 201, { student });
        }

        if (method === 'POST' && pathname === '/api/admin/students/bulk') {
          const body = await readJsonBody(req);
          const items = Array.isArray(body.students) ? body.students : [];
          if (items.length === 0) {
            return sendJson(res, 400, { error: 'Provide a non-empty students array.' });
          }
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
            const initPaid = Math.max(0, Math.round(Number(raw.initialPaidAmount ?? 0) || 0));
            const initMode = String(raw.initialPaymentMode || 'Cash').trim() || 'Cash';
            const isActive = raw.isActive === undefined ? 1 : raw.isActive ? 1 : 0;

            if (studentId.length < 3 || !fullName) {
              errors.push(`Row ${idx + 1}: Valid Student ID (min 3 chars) & Full Name required.`);
              continue;
            }
            const inst = db.prepare('SELECT id FROM institutes WHERE id = ?').get(instituteId);
            if (!inst) {
              errors.push(`Row ${idx + 1} (${studentId}): Invalid institute "${instituteId}".`);
              continue;
            }
            if (subjects.length === 0) {
              errors.push(`Row ${idx + 1} (${studentId}): At least one valid subject required.`);
              continue;
            }

            const existing = db.prepare('SELECT * FROM students WHERE UPPER(student_id) = ?').get(studentId);
            if (existing) {
              if (mode !== 'update') {
                skipped++;
                continue;
              }
              if (password && password.length < 4) {
                errors.push(`Row ${idx + 1} (${studentId}): Password must be at least 4 characters.`);
                continue;
              }
              const nextHash = password ? hashPassword(password) : existing.password_hash;
              db.prepare(
                `UPDATE students SET full_name = ?, institute_id = ?, password_hash = ?, subjects = ?, practice_minutes = ?, daily_access_minutes = ?, total_fees = ?, backspace_allowed = ?, is_handicap = ?, is_active = ? WHERE id = ?`
              ).run(fullName, instituteId, nextHash, JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, totalFees, backspaceAllowed, isHandicap, isActive, existing.id);
              if (!isActive) db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(existing.student_id);
              syncAndFetchStudentRow(existing.id);
              updated++;
              continue;
            }

            if (password.length < 4) {
              errors.push(`Row ${idx + 1} (${studentId}): Password must be at least 4 characters.`);
              continue;
            }
            if (initPaid > 0 && totalFees <= 0) {
              errors.push(`Row ${idx + 1} (${studentId}): Enter Total Fees before Paid Fees.`);
              continue;
            }
            if (initPaid > totalFees) {
              errors.push(`Row ${idx + 1} (${studentId}): Paid Fees cannot exceed Total Fees.`);
              continue;
            }

            const info = db
              .prepare(
                `INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, backspace_allowed, is_handicap, is_active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, '', ?, ?, ?, ?, ?)`
              )
              .run(studentId, fullName, instituteId, hashPassword(password), JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, getIstDateStr(), totalFees, backspaceAllowed, isHandicap, isActive, now);

            if (initPaid > 0) {
              db.prepare(
                `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at)
                 VALUES (?, 1, ?, ?, 'Excel Bulk Admission', ?)`
              ).run(studentId, initPaid, initMode, now);
            }
            syncAndFetchStudentRow(Number(info.lastInsertRowid));
            inserted++;
          }

          writeServerAutoBackup();
          return sendJson(res, 201, { ok: true, inserted, updated, skipped, errors });
        }

        const adminInstAddMatch = pathname.match(/^\/api\/admin\/students\/(\d+)\/installments$/);
        if (method === 'POST' && adminInstAddMatch) {
          const id = Number(adminInstAddMatch[1]);
          const stu = syncAndFetchStudentRow(id);
          if (!stu) return sendJson(res, 404, { error: 'Student not found.' });
          if (stu.fees.totalFees <= 0) {
            return sendJson(res, 400, { error: 'Set student Total Fees before adding an installment.' });
          }
          if (stu.fees.installmentCount >= MAX_FEE_INSTALLMENTS) {
            return sendJson(res, 400, { error: `Maximum ${MAX_FEE_INSTALLMENTS} installments allowed per student.` });
          }
          const body = await readJsonBody(req);
          const amount = Math.round(Number(body.amount || 0));
          const paymentMode = String(body.paymentMode || 'Cash').trim() || 'Cash';
          const note = String(body.note || '').trim();
          const paidAt = body.paidAt ? String(body.paidAt) : new Date().toISOString();
          if (!Number.isFinite(amount) || amount <= 0) {
            return sendJson(res, 400, { error: 'Installment amount must be greater than ₹0.' });
          }
          if (amount > stu.fees.remainingFees) {
            return sendJson(res, 400, { error: `Amount cannot exceed remaining fees (₹${stu.fees.remainingFees}).` });
          }
          const nextNo = stu.fees.installmentCount + 1;
          db.prepare(
            `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(stu.studentId, nextNo, amount, paymentMode, note, paidAt);

          const updated = syncAndFetchStudentRow(id);
          writeServerAutoBackup();
          return sendJson(res, 201, { student: updated });
        }

        const adminInstDelMatch = pathname.match(/^\/api\/admin\/installments\/(\d+)$/);
        if (method === 'DELETE' && adminInstDelMatch) {
          const instRowId = Number(adminInstDelMatch[1]);
          const row = db.prepare('SELECT id, student_id AS studentId FROM fee_installments WHERE id = ?').get(instRowId);
          if (!row) return sendJson(res, 404, { error: 'Installment not found.' });
          db.prepare('DELETE FROM fee_installments WHERE id = ?').run(instRowId);
          const remainingRows = db
            .prepare('SELECT id FROM fee_installments WHERE student_id = ? ORDER BY installment_no ASC, id ASC')
            .all(row.studentId);
          remainingRows.forEach((r, idx) => {
            db.prepare('UPDATE fee_installments SET installment_no = ? WHERE id = ?').run(idx + 1, r.id);
          });
          const updated = syncAndFetchStudentRow(row.studentId, true);
          writeServerAutoBackup();
          return sendJson(res, 200, { ok: true, student: updated });
        }

        const adminStudentMatch = pathname.match(/^\/api\/admin\/students\/(\d+)$/);
        if (adminStudentMatch) {
          const id = Number(adminStudentMatch[1]);
          const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id);
          if (!existing) {
            return sendJson(res, 404, { error: 'Student not found.' });
          }
          if (method === 'PUT') {
            const body = await readJsonBody(req);
            const fullName = String(body.fullName ?? existing.full_name).trim();
            const instituteId = String(body.instituteId ?? existing.institute_id).trim().toUpperCase();
            const isActive = body.isActive === undefined ? existing.is_active : body.isActive ? 1 : 0;
            const password = body.password ? String(body.password) : '';
            const subjects =
              body.subjects !== undefined ? normalizeSubjects(body.subjects) : parseSubjects(existing.subjects);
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
            const photoData = body.photoData !== undefined ? String(body.photoData) : String(existing.photo_data || '');
            const totalFees =
              body.totalFees !== undefined
                ? Math.max(0, Math.round(Number(body.totalFees) || 0))
                : Number(existing.total_fees) || 0;
            const nextUsedSeconds = body.resetDailyUsage ? 0 : Number(existing.daily_used_seconds) || 0;
            const nextUsageDate = body.resetDailyUsage ? getIstDateStr() : String(existing.usage_date || '');

            if (!fullName) return sendJson(res, 400, { error: 'Full name is required.' });
            if (subjects.length === 0) {
              return sendJson(res, 400, { error: 'Select at least one subject for this student.' });
            }
            if (!Number.isFinite(practiceMinutes) || practiceMinutes < 1 || practiceMinutes > 180) {
              return sendJson(res, 400, { error: 'Practice time must be between 1 and 180 minutes.' });
            }
            if (password && password.length < 4) {
              return sendJson(res, 400, { error: 'Password must be at least 4 characters.' });
            }
            const nextHash = password ? hashPassword(password) : existing.password_hash;
            db.prepare(
              `UPDATE students SET full_name = ?, institute_id = ?, password_hash = ?, subjects = ?, practice_minutes = ?, daily_access_minutes = ?, daily_used_seconds = ?, usage_date = ?, photo_data = ?, total_fees = ?, backspace_allowed = ?, is_handicap = ?, is_active = ? WHERE id = ?`
            ).run(fullName, instituteId, nextHash, JSON.stringify(subjects), practiceMinutes, dailyAccessMinutes, nextUsedSeconds, nextUsageDate, photoData, totalFees, backspaceAllowed, isHandicap, isActive, id);

            if (!isActive) {
              db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(existing.student_id);
            }

            const student = syncAndFetchStudentRow(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { student });
          }
          if (method === 'DELETE') {
            db.prepare('DELETE FROM fee_installments WHERE student_id = ?').run(existing.student_id);
            db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(existing.student_id);
            db.prepare('DELETE FROM students WHERE id = ?').run(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { ok: true });
          }
        }

        // --- Admin Notifications ---
        if (method === 'GET' && pathname === '/api/admin/notifications') {
          const notifications = db
            .prepare(
              `SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt
               FROM notifications ORDER BY id DESC`
            )
            .all();
          return sendJson(res, 200, { notifications });
        }

        if (method === 'POST' && pathname === '/api/admin/notifications') {
          const body = await readJsonBody(req);
          const instituteId = String(body.instituteId || 'ALL').trim().toUpperCase();
          const title = String(body.title || '').trim();
          const message = String(body.message || '').trim();
          const isActive = body.isActive === undefined ? 1 : body.isActive ? 1 : 0;
          if (!title || !message) {
            return sendJson(res, 400, { error: 'Notification title and message are required.' });
          }
          const now = new Date().toISOString();
          const info = db
            .prepare(`INSERT INTO notifications (institute_id, title, message, is_active, created_at) VALUES (?, ?, ?, ?, ?)`)
            .run(instituteId, title, message, isActive, now);
          const notification = db
            .prepare(`SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt FROM notifications WHERE id = ?`)
            .get(Number(info.lastInsertRowid));
          writeServerAutoBackup();
          return sendJson(res, 201, { notification });
        }

        const adminNoticeMatch = pathname.match(/^\/api\/admin\/notifications\/(\d+)$/);
        if (adminNoticeMatch) {
          const id = Number(adminNoticeMatch[1]);
          const existing = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id);
          if (!existing) return sendJson(res, 404, { error: 'Notification not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(req);
            const instituteId = String(body.instituteId ?? existing.institute_id).trim().toUpperCase();
            const title = String(body.title ?? existing.title).trim();
            const message = String(body.message ?? existing.message).trim();
            const isActive = body.isActive === undefined ? existing.is_active : body.isActive ? 1 : 0;
            if (!title || !message) return sendJson(res, 400, { error: 'Title and message are required.' });
            db.prepare(`UPDATE notifications SET institute_id = ?, title = ?, message = ?, is_active = ? WHERE id = ?`).run(
              instituteId,
              title,
              message,
              isActive,
              id
            );
            const notification = db
              .prepare(`SELECT id, institute_id AS instituteId, title, message, is_active AS isActive, created_at AS createdAt FROM notifications WHERE id = ?`)
              .get(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { notification });
          }
          if (method === 'DELETE') {
            db.prepare('DELETE FROM notifications WHERE id = ?').run(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { ok: true });
          }
        }

        const loadGroupStats = () => {
          const groupRows = db
            .prepare(
              `SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt
               FROM passage_groups
               ORDER BY CASE language WHEN 'eng' THEN 1 WHEN 'mar' THEN 2 ELSE 3 END, speed ASC, id ASC`
            )
            .all();
          const baseGroups = groupRows.length > 0 ? groupRows : DEFAULT_PASSAGE_GROUPS.map((g, i) => ({ id: i + 1, ...g, isActive: 1 }));
          const rawCounts = db
            .prepare('SELECT language, speed, COUNT(*) AS count FROM passages GROUP BY language, speed')
            .all();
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
          const { groupCounts, dashboardStats } = loadGroupStats();
          return sendJson(res, 200, { groups: groupCounts, dashboardStats });
        }

        if (method === 'POST' && pathname === '/api/admin/groups') {
          const body = await readJsonBody(req);
          const language = String(body.language || '').trim().toLowerCase();
          const speed = Number(body.speed || 0);
          if (!VALID_LANGUAGES.has(language)) return sendJson(res, 400, { error: 'Language must be eng, mar, or hin.' });
          if (!VALID_SPEEDS.has(speed)) return sendJson(res, 400, { error: 'Speed must be 30, 40, 50, or 60 WPM.' });
          const key = `${language}-${speed}`;
          const langLabel = language === 'eng' ? 'English' : language === 'mar' ? 'Marathi' : 'Hindi';
          const label = String(body.label || `${langLabel} ${speed} WPM`).trim();
          const existing = db.prepare('SELECT id FROM passage_groups WHERE group_key = ?').get(key);
          if (existing) {
            return sendJson(res, 409, { error: `Group "${key}" already exists.` });
          }
          const now = new Date().toISOString();
          const info = db
            .prepare(`INSERT INTO passage_groups (group_key, label, language, speed, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)`)
            .run(key, label, language, speed, now);
          const group = db
            .prepare(`SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt FROM passage_groups WHERE id = ?`)
            .get(Number(info.lastInsertRowid));
          return sendJson(res, 201, { group });
        }

        const adminGroupMatch = pathname.match(/^\/api\/admin\/groups\/(\d+)$/);
        if (adminGroupMatch) {
          const id = Number(adminGroupMatch[1]);
          const existing = db.prepare('SELECT id, group_key AS key, label, language, speed, is_active AS isActive FROM passage_groups WHERE id = ?').get(id);
          if (!existing) return sendJson(res, 404, { error: 'Group not found.' });
          if (method === 'PUT') {
            const body = await readJsonBody(req);
            const label = String(body.label ?? existing.label).trim() || existing.label;
            const isActive = body.isActive === undefined ? Number(existing.isActive) : body.isActive ? 1 : 0;
            db.prepare('UPDATE passage_groups SET label = ?, is_active = ? WHERE id = ?').run(label, isActive, id);
            const group = db
              .prepare('SELECT id, group_key AS key, label, language, speed, is_active AS isActive, created_at AS createdAt FROM passage_groups WHERE id = ?')
              .get(id);
            return sendJson(res, 200, { group });
          }
          if (method === 'DELETE') {
            const pCount = db
              .prepare('SELECT COUNT(*) AS cnt FROM passages WHERE language = ? AND speed = ?')
              .get(existing.language, existing.speed).cnt;
            if (pCount > 0) {
              return sendJson(res, 400, { error: `Cannot delete "${existing.label}" because it still contains ${pCount} passages.` });
            }
            db.prepare('DELETE FROM passage_groups WHERE id = ?').run(id);
            return sendJson(res, 200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/passages') {
          const groupParam = (urlObj.searchParams.get('group') || '').trim().toLowerCase();
          const languageParam = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
          const speedParam = Number(urlObj.searchParams.get('speed') || 0);
          const search = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const fromDate = (urlObj.searchParams.get('fromDate') || '').trim();
          const toDate = (urlObj.searchParams.get('toDate') || '').trim();

          const { groupCounts, dashboardStats } = loadGroupStats();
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

          let passages = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount,
                      is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
               FROM passages
               WHERE ${clauses.join(' AND ')}
               ORDER BY id DESC`
            )
            .all(...params);
          if (fromDate || toDate) {
            passages = passages.filter((p) => {
              const ms = Date.parse(p.createdAt || '');
              if (!Number.isFinite(ms)) return false;
              const ymd = getIstDateStr(ms);
              if (fromDate && ymd < fromDate) return false;
              if (toDate && ymd > toDate) return false;
              return true;
            });
          }
          return sendJson(res, 200, {
            passages,
            totalCount,
            filteredCount: passages.length,
            groupCounts,
            dashboardStats
          });
        }

        if (method === 'POST' && pathname === '/api/admin/passages') {
          const body = await readJsonBody(req);
          const validated = validatePassageInput(body);
          if (validated.error) {
            return sendJson(res, 400, { error: validated.error });
          }
          const { title, language, speed, content, wordCount, isActive } = validated.data;
          const now = new Date().toISOString();
          const info = db
            .prepare(
              `INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(title, language, speed, content, wordCount, isActive, now, now);

          const passage = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount,
                      is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
               FROM passages WHERE id = ?`
            )
            .get(Number(info.lastInsertRowid));
          writeServerAutoBackup();
          return sendJson(res, 201, { passage });
        }

        if (method === 'POST' && pathname === '/api/admin/passages/bulk') {
          const body = await readJsonBody(req);
          const items = Array.isArray(body.passages) ? body.passages : [];
          const skipDuplicates = body.skipDuplicates !== false;
          if (items.length === 0) {
            return sendJson(res, 400, { error: 'Provide a non-empty passages array.' });
          }

          const existingSet = new Set();
          if (skipDuplicates) {
            const existingRows = db.prepare('SELECT language, speed, content FROM passages').all();
            for (const row of existingRows) {
              existingSet.add(`${row.language}:${row.speed}:${normalizePassageFingerprint(row.content)}`);
            }
          }

          const now = new Date().toISOString();
          const stmt = db.prepare(
            `INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          );

          let inserted = 0;
          let skippedDuplicates = 0;
          const errors = [];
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
            stmt.run(title, language, speed, content, wordCount, isActive, now, now);
            inserted++;
          }

          writeServerAutoBackup();
          return sendJson(res, 201, { inserted, skippedDuplicates, errors });
        }

        if (method === 'POST' && pathname === '/api/admin/passages/bulk-delete') {
          const body = await readJsonBody(req);
          const rawIds = Array.isArray(body.ids) ? body.ids : [];
          const ids = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
          if (ids.length === 0) {
            return sendJson(res, 400, { error: 'Select at least one valid passage ID to delete.' });
          }
          let deletedCount = 0;
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50);
            const placeholders = chunk.map(() => '?').join(',');
            const info = db.prepare(`DELETE FROM passages WHERE id IN (${placeholders})`).run(...chunk);
            deletedCount += Number(info?.changes || 0);
          }
          writeServerAutoBackup();
          return sendJson(res, 200, { ok: true, deletedCount });
        }

        const adminPassageMatch = pathname.match(/^\/api\/admin\/passages\/(\d+)$/);
        if (adminPassageMatch) {
          const id = Number(adminPassageMatch[1]);
          const existing = db.prepare('SELECT id FROM passages WHERE id = ?').get(id);
          if (!existing) {
            return sendJson(res, 404, { error: 'Passage not found.' });
          }

          if (method === 'PUT') {
            const body = await readJsonBody(req);
            const validated = validatePassageInput(body);
            if (validated.error) {
              return sendJson(res, 400, { error: validated.error });
            }
            const { title, language, speed, content, wordCount, isActive } = validated.data;
            const now = new Date().toISOString();
            db.prepare(
              `UPDATE passages
               SET title = ?, language = ?, speed = ?, content = ?, word_count = ?, is_active = ?, updated_at = ?
               WHERE id = ?`
            ).run(title, language, speed, content, wordCount, isActive, now, id);

            const passage = db
              .prepare(
                `SELECT id, title, language, speed, content, word_count AS wordCount,
                        is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
                 FROM passages WHERE id = ?`
              )
              .get(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { passage });
          }

          if (method === 'DELETE') {
            db.prepare('DELETE FROM passages WHERE id = ?').run(id);
            writeServerAutoBackup();
            return sendJson(res, 200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/cloud-status') {
          return sendJson(res, 200, {
            mode: 'server',
            configured: true,
            dirty: false,
            message: 'Permanent Disk SQLite + Auto-Backup connected (PC/Server restart ke baad bhi sab passages safe rahenge).'
          });
        }

        if (method === 'GET' && pathname === '/api/admin/backup') {
          return sendJson(res, 200, buildFullBackupSnapshot());
        }

        if (method === 'POST' && pathname === '/api/admin/restore') {
          const body = await readJsonBody(req, 10 * 1024 * 1024);
          const mode = body.mode === 'replace' ? 'replace' : 'merge';
          const backupObj = Array.isArray(body.backup) ? { passages: body.backup } : body.backup && typeof body.backup === 'object' ? body.backup : body;

          const rawPassages = Array.isArray(backupObj.passages) ? backupObj.passages : [];
          const rawStudents = Array.isArray(backupObj.students) ? backupObj.students : [];
          const rawInstitutes = Array.isArray(backupObj.institutes) ? backupObj.institutes : [];
          const rawPortal = backupObj.portal && typeof backupObj.portal === 'object' ? backupObj.portal : null;

          if (rawPassages.length === 0 && rawStudents.length === 0 && rawInstitutes.length === 0 && !rawPortal) {
            return sendJson(res, 400, { error: 'Backup file does not contain valid passages, students, or institutes.' });
          }

          const now = new Date().toISOString();
          let restoredPassages = 0;
          let restoredStudents = 0;
          let restoredInstitutes = 0;

          db.exec('BEGIN IMMEDIATE');
          try {
            if (rawInstitutes.length > 0) {
              const upInst = db.prepare(`
                INSERT INTO institutes (id, name, address, photo_data, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name = excluded.name,
                  address = excluded.address,
                  photo_data = excluded.photo_data,
                  updated_at = excluded.updated_at
              `);
              for (const inst of rawInstitutes) {
                const id = String(inst?.id || '').trim().toUpperCase();
                const name = String(inst?.name || '').trim();
                const address = String(inst?.address || '').trim();
                if (!id || !name || !address) continue;
                upInst.run(id, name, address, String(inst.photoData || ''), String(inst.updatedAt || now));
                restoredInstitutes++;
              }
            }

            if (rawPassages.length > 0) {
              if (mode === 'replace') {
                db.prepare('DELETE FROM passages').run();
              }
              const existingKeys = new Set(
                db
                  .prepare('SELECT title, language, speed, content FROM passages')
                  .all()
                  .map((p) => `${p.title}::${p.language}::${p.speed}::${p.content}`)
              );
              const insPassage = db.prepare(`
                INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
              `);
              for (const rawP of rawPassages) {
                const validated = validatePassageInput(rawP || {});
                if (validated.error) continue;
                const { title, language, speed, content, wordCount, isActive } = validated.data;
                const dedupeKey = `${title}::${language}::${speed}::${content}`;
                if (mode === 'merge' && existingKeys.has(dedupeKey)) continue;
                existingKeys.add(dedupeKey);
                insPassage.run(
                  title,
                  language,
                  speed,
                  content,
                  wordCount,
                  isActive,
                  String(rawP.createdAt || now),
                  String(rawP.updatedAt || now)
                );
                restoredPassages++;
              }
            }

            if (rawStudents.length > 0) {
              if (mode === 'replace') {
                db.prepare('DELETE FROM fee_installments').run();
                db.prepare('DELETE FROM student_sessions').run();
                db.prepare('DELETE FROM students').run();
              }
              const upStudent = db.prepare(`
                INSERT INTO students (student_id, full_name, institute_id, password_hash, subjects, practice_minutes, daily_access_minutes, daily_used_seconds, usage_date, photo_data, total_fees, receipt_number, receipt_date, backspace_allowed, is_handicap, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(student_id) DO UPDATE SET
                  full_name = excluded.full_name,
                  institute_id = excluded.institute_id,
                  password_hash = excluded.password_hash,
                  subjects = excluded.subjects,
                  practice_minutes = excluded.practice_minutes,
                  daily_access_minutes = excluded.daily_access_minutes,
                  daily_used_seconds = excluded.daily_used_seconds,
                  usage_date = excluded.usage_date,
                  photo_data = excluded.photo_data,
                  total_fees = excluded.total_fees,
                  receipt_number = excluded.receipt_number,
                  receipt_date = excluded.receipt_date,
                  backspace_allowed = excluded.backspace_allowed,
                  is_handicap = excluded.is_handicap,
                  is_active = excluded.is_active
              `);
              for (const stu of rawStudents) {
                const studentId = String(stu?.studentId || '').trim().toUpperCase();
                const fullName = String(stu?.fullName || '').trim();
                const instituteId = String(stu?.instituteId || '').trim().toUpperCase();
                if (studentId.length < 3 || !fullName || !instituteId) continue;
                const instExists = db.prepare('SELECT id FROM institutes WHERE id = ?').get(instituteId);
                if (!instExists) continue;
                const pwdHash =
                  stu.passwordHash && String(stu.passwordHash).includes(':')
                    ? String(stu.passwordHash)
                    : hashPassword(String(stu.password || '123456'));
                const subjects = normalizeSubjects(stu.subjects);
                const finalSubjects = subjects.length > 0 ? subjects : ['eng-30'];
                const isHandicap = parseHandicapStatus(stu.isHandicap ?? stu.is_handicap, 0);
                const practiceMinutes = examMinutesForHandicap(isHandicap);
                const dailyAccessMinutes = Math.max(0, Math.min(1440, Math.round(Number(stu.dailyAccessMinutes ?? 0) || 0)));
                const dailyUsedSeconds = Math.max(0, Math.round(Number(stu.dailyUsedSeconds ?? 0) || 0));
                const usageDate = String(stu.usageDate || '');
                const photoData = String(stu.photoData || '');
                const totalFees = Math.max(0, Math.round(Number(stu.totalFees ?? stu.fees?.totalFees ?? 0) || 0));
                const receiptNumber = String(stu.receiptNumber ?? stu.fees?.receiptNumber ?? '');
                const receiptDate = String(stu.receiptDate ?? stu.fees?.receiptDate ?? '');
                const backspaceAllowed = parseBackspaceAllowed(stu.backspaceAllowed ?? stu.backspace_allowed, 1);
                const isActive = stu.isActive === undefined ? 1 : stu.isActive ? 1 : 0;
                upStudent.run(
                  studentId,
                  fullName,
                  instituteId,
                  pwdHash,
                  JSON.stringify(finalSubjects),
                  practiceMinutes,
                  dailyAccessMinutes,
                  dailyUsedSeconds,
                  usageDate,
                  photoData,
                  totalFees,
                  receiptNumber,
                  receiptDate,
                  backspaceAllowed,
                  isHandicap,
                  isActive,
                  String(stu.createdAt || now)
                );
                const instList = Array.isArray(stu.installments) ? stu.installments : Array.isArray(stu.fees?.installments) ? stu.fees.installments : null;
                if (instList) {
                  db.prepare('DELETE FROM fee_installments WHERE student_id = ?').run(studentId);
                  instList.slice(0, MAX_FEE_INSTALLMENTS).forEach((ins, idx) => {
                    const amt = Math.max(0, Math.round(Number(ins?.amount || 0)));
                    if (amt <= 0) return;
                    db.prepare(
                      `INSERT INTO fee_installments (student_id, installment_no, amount, payment_mode, note, paid_at)
                       VALUES (?, ?, ?, ?, ?, ?)`
                    ).run(
                      studentId,
                      idx + 1,
                      amt,
                      String(ins.paymentMode || 'Cash'),
                      String(ins.note || ''),
                      String(ins.paidAt || now)
                    );
                  });
                }
                if (!isActive) {
                  db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(studentId);
                }
                restoredStudents++;
              }
            }

            if (Array.isArray(backupObj.notifications)) {
              if (mode === 'replace') db.prepare('DELETE FROM notifications').run();
              for (const n of backupObj.notifications) {
                if (!n?.title || !n?.message) continue;
                db.prepare(`INSERT INTO notifications (institute_id, title, message, is_active, created_at) VALUES (?, ?, ?, ?, ?)`).run(
                  String(n.instituteId || 'ALL').toUpperCase(),
                  String(n.title),
                  String(n.message),
                  n.isActive === undefined ? 1 : n.isActive ? 1 : 0,
                  String(n.createdAt || now)
                );
              }
            }

            if (Array.isArray(backupObj.attendanceLogs)) {
              if (mode === 'replace') db.prepare('DELETE FROM attendance_logs').run();
              const upAtt = db.prepare(
                `INSERT OR IGNORE INTO attendance_logs (session_token, student_id, full_name, institute_id, login_date, login_at, last_active_at, logout_at, duration_seconds, status)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              );
              for (const a of backupObj.attendanceLogs) {
                const tok = String(a?.sessionToken || '').trim();
                const sid = String(a?.studentId || '').trim().toUpperCase();
                if (!tok || !sid) continue;
                upAtt.run(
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
                );
              }
            }

            if (rawPortal) {
              const pOnline = rawPortal.manualOnline !== undefined ? rawPortal.manualOnline : rawPortal.online;
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online', ?)`).run(
                pOnline ? '1' : '0'
              );
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_duration_minutes', ?)`).run(
                String(Math.max(0, Number(rawPortal.durationMinutes || 0) || 0))
              );
              db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online_until', ?)`).run(
                rawPortal.onlineUntil ? String(rawPortal.onlineUntil) : ''
              );
              if (rawPortal.message) {
                db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('offline_message', ?)`).run(
                  String(rawPortal.message)
                );
              }
            }

            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }

          writeServerAutoBackup();
          return sendJson(res, 200, {
            ok: true,
            mode,
            counts: {
              passages: restoredPassages,
              students: restoredStudents,
              institutes: restoredInstitutes
            }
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
          const records = db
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
            .all(...params);
          const { summary, studentTotals } = summarizeAttendanceRecords(records);
          return sendJson(res, 200, { records, summary, studentTotals });
        }

        if (method === 'GET' && pathname === '/api/admin/sessions') {
          const nowMs = Date.now();
          const allSess = db
            .prepare(
              `SELECT token, student_id AS studentId, institute_id AS instituteId, expires_at AS expiresAt,
                      ip_address AS ipAddress, device_info AS deviceInfo, last_seen_at AS lastSeenAt, login_at AS loginAt
               FROM student_sessions`
            )
            .all();
          const activeByStudent = new Map();
          for (const row of allSess) {
            const att = db
              .prepare('SELECT id, login_at AS loginAt, last_active_at AS lastActiveAt, duration_seconds AS durationSeconds, logout_at AS logoutAt FROM attendance_logs WHERE session_token = ?')
              .get(row.token);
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
              db.prepare('DELETE FROM student_sessions WHERE token = ?').run(row.token);
              if (att && !att.logoutAt) {
                const closeIso = lastSeenMs > 0 ? new Date(lastSeenMs).toISOString() : new Date(nowMs).toISOString();
                const loginMs = Date.parse(att.loginAt || closeIso);
                const elapsed = Number.isFinite(loginMs)
                  ? Math.max(0, Math.min(86400, Math.round((Date.parse(closeIso) - loginMs) / 1000)))
                  : 0;
                const dur = Math.max(Number(att.durationSeconds) || 0, elapsed);
                db.prepare(
                  `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'DISCONNECTED' WHERE id = ?`
                ).run(closeIso, closeIso, dur, att.id);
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

          const allStudents = db
            .prepare(
              `SELECT id, student_id AS studentId, full_name AS fullName, institute_id AS instituteId,
                      daily_access_minutes AS dailyAccessMinutes, daily_used_seconds AS dailyUsedSeconds,
                      usage_date AS usageDate, is_active AS isActive
               FROM students ORDER BY id DESC`
            )
            .all();
          const latestAttRows = db
            .prepare(
              `SELECT a.student_id AS studentId, a.login_date AS loginDate, a.login_at AS loginAt,
                      a.last_active_at AS lastActiveAt, a.logout_at AS logoutAt, a.duration_seconds AS durationSeconds,
                      a.status, a.ip_address AS ipAddress, a.device_info AS deviceInfo
               FROM attendance_logs a
               INNER JOIN (
                 SELECT student_id, MAX(id) AS maxId FROM attendance_logs GROUP BY student_id
               ) latest ON a.id = latest.maxId`
            )
            .all();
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

          return sendJson(res, 200, {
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
          const body = await readJsonBody(req);
          const studentId = String(body.studentId || '').trim().toUpperCase();
          if (!studentId) {
            return sendJson(res, 400, { error: 'Student ID is required.' });
          }
          const delInfo = db.prepare('DELETE FROM student_sessions WHERE UPPER(student_id) = ?').run(studentId);
          const nowMs = Date.now();
          const nowIso = new Date(nowMs).toISOString();
          const openLogs = db
            .prepare(`SELECT id, login_at AS loginAt, duration_seconds AS durationSeconds FROM attendance_logs WHERE UPPER(student_id) = ? AND logout_at = ''`)
            .all(studentId);
          for (const log of openLogs) {
            const loginMs = Date.parse(log.loginAt || nowIso);
            const elapsed = Number.isFinite(loginMs) ? Math.max(0, Math.min(86400, Math.round((nowMs - loginMs) / 1000))) : 0;
            const dur = Math.max(Number(log.durationSeconds) || 0, elapsed);
            db.prepare(
              `UPDATE attendance_logs SET logout_at = ?, last_active_at = ?, duration_seconds = ?, status = 'FORCE_LOGOUT' WHERE id = ?`
            ).run(nowIso, nowIso, dur, log.id);
          }
          return sendJson(res, 200, {
            ok: true,
            studentId,
            closedCount: Math.max(Number(delInfo?.changes || 0), openLogs.length)
          });
        }

        if (method === 'GET' && pathname === '/api/admin/attempts') {
          const instituteId = (urlObj.searchParams.get('instituteId') || '').trim().toUpperCase();
          const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();
          const language = (urlObj.searchParams.get('language') || '').trim().toLowerCase();
          const speed = Number(urlObj.searchParams.get('speed') || 0);
          const passageIdParam = (urlObj.searchParams.get('passageId') || '').replace(/^#/, '').trim();
          const fromDate = (urlObj.searchParams.get('fromDate') || '').trim();
          const toDate = (urlObj.searchParams.get('toDate') || '').trim();
          const clauses = ['1 = 1'];
          const params = [];
          if (instituteId) {
            clauses.push('UPPER(institute) = ?');
            params.push(instituteId);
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
          let attempts = db
            .prepare(
              `SELECT id, passage_id AS passageId, passage_title AS passageTitle,
                      student_id AS studentId, student_name AS studentName, institute, language, speed, timed,
                      elapsed_seconds AS elapsedSeconds, marks, total_marks AS totalMarks,
                      mistakes, gross_wpm AS grossWpm, net_wpm AS netWpm, accuracy,
                      result_label AS resultLabel, created_at AS createdAt
               FROM attempts
               WHERE ${clauses.join(' AND ')}
               ORDER BY id DESC
               LIMIT 1000`
            )
            .all(...params);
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
          return sendJson(res, 200, { attempts });
        }

        if (method === 'POST' && pathname === '/api/admin/attempts/bulk-delete') {
          const body = await readJsonBody(req);
          const rawIds = Array.isArray(body.ids) ? body.ids : [];
          const ids = Array.from(new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)));
          if (ids.length === 0) {
            return sendJson(res, 400, { error: 'Select at least one valid result ID to delete.' });
          }
          let deletedCount = 0;
          for (let i = 0; i < ids.length; i += 50) {
            const chunk = ids.slice(i, i + 50);
            const placeholders = chunk.map(() => '?').join(',');
            const info = db.prepare(`DELETE FROM attempts WHERE id IN (${placeholders})`).run(...chunk);
            deletedCount += Number(info?.changes || 0);
          }
          return sendJson(res, 200, { ok: true, deletedCount });
        }

        const adminAttemptMatch = pathname.match(/^\/api\/admin\/attempts\/(\d+)$/);
        if (method === 'DELETE' && adminAttemptMatch) {
          const targetId = Number(adminAttemptMatch[1]);
          const info = db.prepare('DELETE FROM attempts WHERE id = ?').run(targetId);
          if ((info?.changes || 0) === 0) {
            return sendJson(res, 404, { error: 'Result not found.' });
          }
          return sendJson(res, 200, { ok: true, deletedCount: Number(info.changes || 0) });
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
          const questions = db
            .prepare(
              `SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail,
                      subject, message, attachment, attachment_2 AS attachment2, is_active AS isActive, created_at AS createdAt
               FROM email_questions WHERE ${clauses.join(' AND ')} ORDER BY id DESC`
            )
            .all(...params);
          return sendJson(res, 200, { questions });
        }

        if (method === 'POST' && pathname === '/api/admin/emails') {
          const body = await readJsonBody(req);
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
            return sendJson(res, 400, { error: 'Valid language (eng/mar/hin) and speed (30/40) required.' });
          }
          if (!toEmail || !subject || !message) {
            return sendJson(res, 400, { error: 'TO email, Subject, and Message are required.' });
          }
          const now = new Date().toISOString();
          const info = db
            .prepare(
              `INSERT INTO email_questions (language, speed, to_email, cc_email, bcc_email, subject, message, attachment, attachment_2, is_active, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
            )
            .run(language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, now);
          const id = Number(info.lastInsertRowid || 0);
          return sendJson(res, 201, {
            ok: true,
            id,
            question: { id, language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, isActive: 1, createdAt: now }
          });
        }

        const adminEmailMatch = pathname.match(/^\/api\/admin\/emails\/(\d+)$/);
        if (adminEmailMatch && method === 'PUT') {
          const targetId = Number(adminEmailMatch[1]);
          const body = await readJsonBody(req);
          const existing = db.prepare('SELECT id FROM email_questions WHERE id = ?').get(targetId);
          if (!existing) return sendJson(res, 404, { error: 'Email question not found.' });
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
            return sendJson(res, 400, { error: 'Valid language, speed, TO email, Subject, and Message are required.' });
          }
          db.prepare(
            `UPDATE email_questions SET language = ?, speed = ?, to_email = ?, cc_email = ?, bcc_email = ?, subject = ?, message = ?, attachment = ?, attachment_2 = ?, is_active = ? WHERE id = ?`
          ).run(language, speed, toEmail, ccEmail, bccEmail, subject, message, attachment, attachment2, isActive, targetId);
          return sendJson(res, 200, { ok: true, id: targetId });
        }

        if (adminEmailMatch && method === 'DELETE') {
          const targetId = Number(adminEmailMatch[1]);
          const info = db.prepare('DELETE FROM email_questions WHERE id = ?').run(targetId);
          if ((info?.changes || 0) === 0) return sendJson(res, 404, { error: 'Email question not found.' });
          return sendJson(res, 200, { ok: true, deletedCount: Number(info.changes || 0) });
        }

        if (method === 'GET' && pathname === '/api/admin/email-attempts') {
          const attempts = db
            .prepare(
              `SELECT id, question_id AS questionId, student_id AS studentId, student_name AS studentName,
                      institute, language, speed, marks, total_marks AS totalMarks, mistakes,
                      result_label AS resultLabel, attachment_answer AS attachmentAnswer,
                      attachment_2_answer AS attachment2Answer, created_at AS createdAt
               FROM email_attempts ORDER BY id DESC LIMIT 300`
            )
            .all();
          return sendJson(res, 200, { attempts });
        }

        const adminEmailAttemptMatch = pathname.match(/^\/api\/admin\/email-attempts\/(\d+)$/);
        if (adminEmailAttemptMatch && method === 'DELETE') {
          const targetId = Number(adminEmailAttemptMatch[1]);
          const info = db.prepare('DELETE FROM email_attempts WHERE id = ?').run(targetId);
          if ((info?.changes || 0) === 0) return sendJson(res, 404, { error: 'Email attempt not found.' });
          return sendJson(res, 200, { ok: true, deletedCount: Number(info.changes || 0) });
        }

        return sendJson(res, 404, { error: 'Admin endpoint not found.' });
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
        const rows = db
          .prepare(
            `SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail,
                    subject, message, attachment, attachment_2 AS attachment2, created_at AS createdAt
             FROM email_questions
             WHERE ${clauses.join(' AND ')}
             ORDER BY id ASC`
          )
          .all(...params);
        const stSess = getStudentSession(db, req);
        const statusByQ = new Map();
        if (stSess && stSess.studentId) {
          const attRows = db
            .prepare(
              `SELECT question_id AS questionId, result_label AS resultLabel
               FROM email_attempts
               WHERE UPPER(student_id) = ?
               ORDER BY id ASC`
            )
            .all(String(stSess.studentId).toUpperCase());
          for (const a of attRows) {
            if (a.questionId) statusByQ.set(Number(a.questionId), String(a.resultLabel || '').toUpperCase());
          }
        }
        return sendJson(res, 200, {
          questions: rows.map((q) => ({ ...q, attemptStatus: statusByQ.get(Number(q.id)) || '' }))
        });
      }

      if (method === 'POST' && pathname === '/api/emails/submit') {
        const body = await readJsonBody(req);
        const questionId = Number(body.questionId);
        if (!Number.isInteger(questionId) || questionId <= 0) {
          return sendJson(res, 400, { error: 'Valid questionId is required.' });
        }
        const q = db
          .prepare(
            `SELECT id, language, speed, to_email AS toEmail, cc_email AS ccEmail, bcc_email AS bccEmail,
                    subject, message, attachment, attachment_2 AS attachment2
             FROM email_questions WHERE id = ?`
          )
          .get(questionId);
        if (!q) {
          return sendJson(res, 404, { error: 'Email question not found.' });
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
        const stSess = getStudentSession(db, req);
        const studentId = stSess ? String(stSess.studentId || '').toUpperCase() : '';
        const studentName = stSess ? String(stSess.fullName || 'Student') : 'Guest';
        const institute = stSess ? String(stSess.instituteId || 'GENERAL') : 'GENERAL';
        const info = db
          .prepare(
            `INSERT INTO email_attempts (
              question_id, student_id, student_name, institute, language, speed,
              to_answer, cc_answer, bcc_answer, subject_answer, message_answer,
              attachment_answer, attachment_2_answer, marks, total_marks, mistakes,
              result_label, breakdown_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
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
          );
        return sendJson(res, 200, {
          ok: true,
          attemptId: Number(info.lastInsertRowid || 0),
          evaluation
        });
      }

      // --- Shared modules for browser ---
      if (method === 'GET' && pathname === '/js/diff.js') {
        return sendFile(res, path.resolve(__dirname, './diff.js'));
      }
      if (method === 'GET' && pathname === '/js/email-data.js') {
        return sendFile(res, path.resolve(__dirname, './email-data.js'));
      }

      // --- Clean HTML Page Routes ---
      if (method === 'GET') {
        if (pathname === '/' || pathname === '/index.html') {
          return sendFile(res, path.join(PUBLIC_DIR, 'index.html'));
        }
        if (pathname === '/admin' || pathname === '/admin/') {
          return sendFile(res, path.join(PUBLIC_DIR, 'admin.html'));
        }
        if (pathname === '/result' || pathname === '/result/') {
          return sendFile(res, path.join(PUBLIC_DIR, 'result.html'));
        }
        if (pathname === '/practice' || pathname === '/practice/') {
          return sendFile(res, path.join(PUBLIC_DIR, 'practice.html'));
        }
        if (pathname === '/email' || pathname === '/email/') {
          return sendFile(res, path.join(PUBLIC_DIR, 'email.html'));
        }
        if (/^\/(eng|mar|hin)\/(yes|no)\/(30|40|50|60)\/?$/.test(pathname)) {
          return sendFile(res, path.join(PUBLIC_DIR, 'practice.html'));
        }

        // Static files inside public/
        const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
        const candidate = path.join(PUBLIC_DIR, safeRel);
        if (candidate.startsWith(PUBLIC_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return sendFile(res, candidate);
        }
      }

      return sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const status = err.status || 500;
      sendJson(res, status, { error: err.message || 'Internal server error' });
    }
  });

  return { server, db };
}
