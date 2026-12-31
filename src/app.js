import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { initDb, countWords } from './db.js';
import { evaluatePassage } from './diff.js';
import { getEmailConfig, sendVerificationOtpEmail } from './email.js';
import {
  verifyPassword,
  hashPassword,
  hashOtp,
  verifyOtpHash,
  createSession,
  getSession,
  deleteSession,
  buildSessionCookie,
  clearSessionCookie,
  createStudentSession,
  getStudentSession,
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

  function getPortalStatus() {
    const onlineRow = db.prepare(`SELECT value FROM settings WHERE key = 'portal_online'`).get();
    const msgRow = db.prepare(`SELECT value FROM settings WHERE key = 'offline_message'`).get();
    return {
      online: (onlineRow ? onlineRow.value : '1') === '1',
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
        const body = await readJsonBody(req);
        const instituteId = String(body.instituteId || '').trim().toUpperCase();
        const studentId = String(body.studentId || '').trim().toUpperCase();
        const password = String(body.password || '');

        if (!instituteId || !studentId || !password) {
          return sendJson(res, 400, { error: 'Institute, Student ID, and Password are required.' });
        }

        const student = db
          .prepare(
            `SELECT s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                    s.password_hash AS passwordHash, s.is_active AS isActive,
                    i.name AS instituteName, i.address AS instituteAddress, i.photo_data AS institutePhoto
             FROM students s
             JOIN institutes i ON i.id = s.institute_id
             WHERE UPPER(s.student_id) = ? AND UPPER(s.institute_id) = ?`
          )
          .get(studentId, instituteId);

        if (!student || !verifyPassword(password, student.passwordHash)) {
          return sendJson(res, 401, { error: 'Invalid Institute, Student ID, or Password.' });
        }
        if (!student.isActive) {
          return sendJson(res, 403, { error: 'This student ID is deactivated. Contact SURAJ PRAJAPATI.' });
        }

        const session = createStudentSession(db, student.studentId, student.instituteId);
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
              institutePhoto: student.institutePhoto
            }
          },
          { 'Set-Cookie': buildStudentCookie(session.token) }
        );
      }

      if (method === 'POST' && pathname === '/api/student/logout') {
        deleteStudentSession(db, req);
        return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearStudentCookie() });
      }

      if (method === 'GET' && pathname === '/api/student/me') {
        const student = getStudentSession(db, req);
        if (!student) {
          return sendJson(res, 401, { authenticated: false });
        }
        return sendJson(res, 200, { authenticated: true, student });
      }

      // Require authenticated Student (or Admin testing) for practice & attempt endpoints
      if (isStudentApi) {
        const studentSession = getStudentSession(db, req);
        const adminSession = getSession(db, req);
        if (!studentSession && !adminSession) {
          return sendJson(res, 401, { error: 'Student login required.', loginRequired: true });
        }
      }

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

        const rows = db
          .prepare(
            `SELECT id, title, language, speed, word_count AS wordCount, created_at AS createdAt
             FROM passages
             WHERE ${clauses.join(' AND ')}
             ORDER BY id DESC`
          )
          .all(...params);
        return sendJson(res, 200, { passages: rows });
      }

      if (method === 'GET' && pathname === '/api/passages/random') {
        const language = String(urlObj.searchParams.get('language') || 'eng').toLowerCase();
        const speed = Number(urlObj.searchParams.get('speed') || 30);
        const passageId = urlObj.searchParams.get('passageId');
        const excludeId = Number(urlObj.searchParams.get('excludeId') || 0);

        let passage = null;
        if (passageId) {
          passage = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount
               FROM passages WHERE id = ? AND is_active = 1`
            )
            .get(Number(passageId));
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
              .all(language);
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
        const studentSession = getStudentSession(db, req);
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
          .prepare('SELECT username, display_name, email FROM users WHERE username = ?')
          .get(session.username);
        return sendJson(res, 200, {
          authenticated: true,
          username: user?.username || session.username,
          displayName: user?.display_name || 'SURAJ PRAJAPATI',
          email: user?.email || ''
        });
      }

      // Unauthenticated Forgot Admin Password via Registered Email OTP
      if (method === 'POST' && pathname === '/api/admin/forgot-password/send-otp') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        if (!email) {
          return sendJson(res, 400, { error: 'Enter registered Admin Email ID.' });
        }
        const user = db.prepare('SELECT id, username, email FROM users WHERE LOWER(email) = ? LIMIT 1').get(email);
        if (!user || !user.email) {
          return sendJson(res, 404, { error: 'No Admin account found with this registered email.' });
        }
        const otp = String(crypto.randomInt(100000, 1000000));
        const expiresAt = Date.now() + 10 * 60 * 1000;
        await sendVerificationOtpEmail(db, {
          toEmail: user.email,
          otp,
          purpose: 'Admin Password / User ID Reset'
        });
        db.prepare('UPDATE users SET otp_hash = ?, otp_expires_at = ? WHERE id = ?').run(
          hashOtp(otp),
          expiresAt,
          user.id
        );
        return sendJson(res, 200, { ok: true, message: `Verification OTP sent to ${user.email}.` });
      }

      if (method === 'POST' && pathname === '/api/admin/forgot-password/reset') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const otp = String(body.otp || '').trim();
        const newUsername = String(body.newUsername || '').trim();
        const newPassword = String(body.newPassword || '');

        const user = db
          .prepare('SELECT id, username, otp_hash, otp_expires_at FROM users WHERE LOWER(email) = ? LIMIT 1')
          .get(email);
        if (!user || !user.otp_hash || !verifyOtpHash(otp, user.otp_hash)) {
          return sendJson(res, 400, { error: 'Invalid verification OTP.' });
        }
        if (user.otp_expires_at < Date.now()) {
          return sendJson(res, 400, { error: 'Verification OTP has expired. Request a new one.' });
        }
        if (newPassword && newPassword.length < 4) {
          return sendJson(res, 400, { error: 'New password must be at least 4 characters.' });
        }
        const targetUsername = newUsername || user.username;
        if (!newPassword && targetUsername === user.username) {
          return sendJson(res, 400, { error: 'Provide a new User ID or new Password.' });
        }

        const nextHash = newPassword ? hashPassword(newPassword) : undefined;
        if (nextHash) {
          db.prepare(
            `UPDATE users SET username = ?, password_hash = ?, otp_hash = '', otp_expires_at = 0 WHERE id = ?`
          ).run(targetUsername, nextHash, user.id);
        } else {
          db.prepare(`UPDATE users SET username = ?, otp_hash = '', otp_expires_at = 0 WHERE id = ?`).run(
            targetUsername,
            user.id
          );
        }
        db.prepare('DELETE FROM sessions WHERE username = ?').run(user.username);
        return sendJson(res, 200, { ok: true, username: targetUsername });
      }

      // --- Protected Admin APIs ---
      if (pathname.startsWith('/api/admin/')) {
        const session = getSession(db, req);
        if (!session) {
          return sendJson(res, 401, { error: 'Admin authentication required.' });
        }

        if (method === 'POST' && pathname === '/api/admin/portal-status') {
          const body = await readJsonBody(req);
          const online = body.online ? '1' : '0';
          db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('portal_online', ?)`).run(online);
          if (body.message !== undefined) {
            const msg = String(body.message || '').trim() || 'Practice Portal is currently turned OFF by SURAJ PRAJAPATI.';
            db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('offline_message', ?)`).run(msg);
          }
          return sendJson(res, 200, getPortalStatus());
        }

        if (method === 'GET' && pathname === '/api/admin/email-settings') {
          const user = db.prepare('SELECT username, email FROM users WHERE username = ?').get(session.username);
          const cfg = getEmailConfig(db);
          return sendJson(res, 200, {
            username: user?.username || session.username,
            email: user?.email || '',
            provider: cfg.provider,
            configured: cfg.configured,
            emailjsServiceId: cfg.emailjsServiceId,
            emailjsTemplateId: cfg.emailjsTemplateId,
            emailjsPublicKey: cfg.emailjsPublicKey,
            resendFrom: cfg.resendFrom,
            resendConfigured: Boolean(cfg.resendApiKey)
          });
        }

        if (method === 'POST' && pathname === '/api/admin/email-settings') {
          const body = await readJsonBody(req);
          const currentPassword = String(body.currentPassword || '');
          const user = db
            .prepare('SELECT id, password_hash FROM users WHERE username = ?')
            .get(session.username);
          if (!user || !verifyPassword(currentPassword, user.password_hash)) {
            return sendJson(res, 400, { error: 'Current Admin password is required to save Email settings.' });
          }

          const email = String(body.email || '').trim().toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return sendJson(res, 400, { error: 'Enter a valid Admin Email ID.' });
          }

          db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, user.id);

          const provider = body.provider === 'resend' ? 'resend' : 'emailjs';
          const up = db.prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`);
          up.run('email_provider', provider);
          if (body.emailjsServiceId !== undefined) up.run('emailjs_service_id', String(body.emailjsServiceId).trim());
          if (body.emailjsTemplateId !== undefined) up.run('emailjs_template_id', String(body.emailjsTemplateId).trim());
          if (body.emailjsPublicKey !== undefined) up.run('emailjs_public_key', String(body.emailjsPublicKey).trim());
          if (body.resendApiKey && String(body.resendApiKey).trim()) {
            up.run('resend_api_key', String(body.resendApiKey).trim());
          }
          if (body.resendFrom !== undefined) up.run('resend_from', String(body.resendFrom).trim());

          return sendJson(res, 200, { ok: true, email, configured: getEmailConfig(db).configured });
        }

        if (method === 'POST' && pathname === '/api/admin/send-otp') {
          const user = db
            .prepare('SELECT id, email FROM users WHERE username = ?')
            .get(session.username);
          if (!user || !user.email) {
            return sendJson(res, 400, {
              error: 'Save your Admin Email ID and EmailJS/Resend configuration first.'
            });
          }
          const otp = String(crypto.randomInt(100000, 1000000));
          const expiresAt = Date.now() + 10 * 60 * 1000;
          await sendVerificationOtpEmail(db, {
            toEmail: user.email,
            otp,
            purpose: 'Admin User ID / Password Change'
          });
          db.prepare('UPDATE users SET otp_hash = ?, otp_expires_at = ? WHERE id = ?').run(
            hashOtp(otp),
            expiresAt,
            user.id
          );
          return sendJson(res, 200, { ok: true, message: `OTP sent to ${user.email}` });
        }

        if (method === 'POST' && pathname === '/api/admin/change-credentials') {
          const body = await readJsonBody(req);
          const otp = String(body.otp || '').trim();
          const newUsername = String(body.newUsername || '').trim();
          const newPassword = String(body.newPassword || '');

          const user = db
            .prepare('SELECT id, username, otp_hash, otp_expires_at FROM users WHERE username = ?')
            .get(session.username);
          if (!user || !user.otp_hash || !verifyOtpHash(otp, user.otp_hash)) {
            return sendJson(res, 400, { error: 'Invalid Email verification OTP.' });
          }
          if (user.otp_expires_at < Date.now()) {
            return sendJson(res, 400, { error: 'Verification OTP expired. Please request a new OTP.' });
          }
          if (newUsername && newUsername.length < 3) {
            return sendJson(res, 400, { error: 'User ID must be at least 3 characters.' });
          }
          if (newPassword && newPassword.length < 4) {
            return sendJson(res, 400, { error: 'New password must be at least 4 characters.' });
          }
          const targetUsername = newUsername || user.username;
          if (!newPassword && targetUsername === user.username) {
            return sendJson(res, 400, { error: 'Enter a new User ID or new Password to update.' });
          }

          if (newPassword) {
            db.prepare(
              `UPDATE users SET username = ?, password_hash = ?, otp_hash = '', otp_expires_at = 0 WHERE id = ?`
            ).run(targetUsername, hashPassword(newPassword), user.id);
          } else {
            db.prepare(`UPDATE users SET username = ?, otp_hash = '', otp_expires_at = 0 WHERE id = ?`).run(
              targetUsername,
              user.id
            );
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
              `SELECT id, name, address, photo_data AS photoData, updated_at AS updatedAt
               FROM institutes ORDER BY CASE id WHEN 'SAMARTH' THEN 1 WHEN 'SUMIT' THEN 2 ELSE 3 END`
            )
            .all();
          return sendJson(res, 200, { institutes });
        }

        const adminInstMatch = pathname.match(/^\/api\/admin\/institutes\/([A-Za-z0-9_-]+)$/);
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
          const students = db
            .prepare(
              `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                      s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
               FROM students s
               JOIN institutes i ON i.id = s.institute_id
               WHERE ${clauses.join(' AND ')}
               ORDER BY s.id DESC`
            )
            .all(...params);
          return sendJson(res, 200, { students });
        }

        if (method === 'POST' && pathname === '/api/admin/students') {
          const body = await readJsonBody(req);
          const studentId = String(body.studentId || '').trim().toUpperCase();
          const fullName = String(body.fullName || '').trim();
          const instituteId = String(body.instituteId || '').trim().toUpperCase();
          const password = String(body.password || '');

          if (!studentId || studentId.length < 3) {
            return sendJson(res, 400, { error: 'Student ID (min 3 chars) is required.' });
          }
          if (!fullName) {
            return sendJson(res, 400, { error: 'Student full name is required.' });
          }
          const inst = db.prepare('SELECT id FROM institutes WHERE id = ?').get(instituteId);
          if (!inst) {
            return sendJson(res, 400, { error: 'Valid Institute (SAMARTH or SUMIT) is required.' });
          }
          if (password.length < 4) {
            return sendJson(res, 400, { error: 'Password must be at least 4 characters.' });
          }
          const duplicate = db.prepare('SELECT id FROM students WHERE UPPER(student_id) = ?').get(studentId);
          if (duplicate) {
            return sendJson(res, 409, { error: `Student ID "${studentId}" already exists.` });
          }

          const now = new Date().toISOString();
          const info = db
            .prepare(
              `INSERT INTO students (student_id, full_name, institute_id, password_hash, is_active, created_at)
               VALUES (?, ?, ?, ?, 1, ?)`
            )
            .run(studentId, fullName, instituteId, hashPassword(password), now);

          const student = db
            .prepare(
              `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                      s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
               FROM students s JOIN institutes i ON i.id = s.institute_id WHERE s.id = ?`
            )
            .get(Number(info.lastInsertRowid));
          return sendJson(res, 201, { student });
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

            if (!fullName) return sendJson(res, 400, { error: 'Full name is required.' });
            if (password && password.length < 4) {
              return sendJson(res, 400, { error: 'Password must be at least 4 characters.' });
            }
            const nextHash = password ? hashPassword(password) : existing.password_hash;
            db.prepare(
              `UPDATE students SET full_name = ?, institute_id = ?, password_hash = ?, is_active = ? WHERE id = ?`
            ).run(fullName, instituteId, nextHash, isActive, id);

            if (!isActive) {
              db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(existing.student_id);
            }

            const student = db
              .prepare(
                `SELECT s.id, s.student_id AS studentId, s.full_name AS fullName, s.institute_id AS instituteId,
                        s.is_active AS isActive, s.created_at AS createdAt, i.name AS instituteName
                 FROM students s JOIN institutes i ON i.id = s.institute_id WHERE s.id = ?`
              )
              .get(id);
            return sendJson(res, 200, { student });
          }
          if (method === 'DELETE') {
            db.prepare('DELETE FROM student_sessions WHERE student_id = ?').run(existing.student_id);
            db.prepare('DELETE FROM students WHERE id = ?').run(id);
            return sendJson(res, 200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/passages') {
          const language = urlObj.searchParams.get('language');
          const speed = urlObj.searchParams.get('speed');
          const search = (urlObj.searchParams.get('q') || '').trim().toLowerCase();

          const clauses = ['1 = 1'];
          const params = [];
          if (language && VALID_LANGUAGES.has(language)) {
            clauses.push('language = ?');
            params.push(language);
          }
          if (speed && VALID_SPEEDS.has(Number(speed))) {
            clauses.push('speed = ?');
            params.push(Number(speed));
          }
          if (search) {
            clauses.push('(LOWER(title) LIKE ? OR LOWER(content) LIKE ?)');
            params.push(`%${search}%`, `%${search}%`);
          }

          const passages = db
            .prepare(
              `SELECT id, title, language, speed, content, word_count AS wordCount,
                      is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
               FROM passages
               WHERE ${clauses.join(' AND ')}
               ORDER BY id DESC`
            )
            .all(...params);
          return sendJson(res, 200, { passages });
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
          return sendJson(res, 201, { passage });
        }

        if (method === 'POST' && pathname === '/api/admin/passages/bulk') {
          const body = await readJsonBody(req);
          const items = Array.isArray(body.passages) ? body.passages : [];
          if (items.length === 0) {
            return sendJson(res, 400, { error: 'Provide a non-empty passages array.' });
          }

          const now = new Date().toISOString();
          const stmt = db.prepare(
            `INSERT INTO passages (title, language, speed, content, word_count, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          );

          let inserted = 0;
          const errors = [];
          for (let idx = 0; idx < items.length; idx++) {
            const validated = validatePassageInput(items[idx] || {});
            if (validated.error) {
              errors.push(`Item ${idx + 1}: ${validated.error}`);
              continue;
            }
            const { title, language, speed, content, wordCount, isActive } = validated.data;
            stmt.run(title, language, speed, content, wordCount, isActive, now, now);
            inserted++;
          }

          return sendJson(res, 201, { inserted, errors });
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
            return sendJson(res, 200, { passage });
          }

          if (method === 'DELETE') {
            db.prepare('DELETE FROM passages WHERE id = ?').run(id);
            return sendJson(res, 200, { ok: true });
          }
        }

        if (method === 'GET' && pathname === '/api/admin/attempts') {
          const instituteId = (urlObj.searchParams.get('instituteId') || '').trim().toUpperCase();
          const clauses = ['1 = 1'];
          const params = [];
          if (instituteId) {
            clauses.push('institute = ?');
            params.push(instituteId);
          }
          const attempts = db
            .prepare(
              `SELECT id, passage_id AS passageId, passage_title AS passageTitle,
                      student_id AS studentId, student_name AS studentName, institute, language, speed, timed,
                      elapsed_seconds AS elapsedSeconds, marks, total_marks AS totalMarks,
                      mistakes, gross_wpm AS grossWpm, net_wpm AS netWpm, accuracy,
                      result_label AS resultLabel, created_at AS createdAt
               FROM attempts
               WHERE ${clauses.join(' AND ')}
               ORDER BY id DESC
               LIMIT 100`
            )
            .all(...params);
          return sendJson(res, 200, { attempts });
        }

        const adminAttemptMatch = pathname.match(/^\/api\/admin\/attempts\/(\d+)$/);
        if (method === 'DELETE' && adminAttemptMatch) {
          db.prepare('DELETE FROM attempts WHERE id = ?').run(Number(adminAttemptMatch[1]));
          return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 404, { error: 'Admin endpoint not found.' });
      }

      // --- Shared diff module for browser ---
      if (method === 'GET' && pathname === '/js/diff.js') {
        return sendFile(res, path.resolve(__dirname, './diff.js'));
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
