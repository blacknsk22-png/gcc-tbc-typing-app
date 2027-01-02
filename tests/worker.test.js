import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../cloudflare/worker.js';

function createD1Shim(sqlite) {
  return {
    prepare(sql) {
      let params = [];
      const stmtObj = {
        bind(...args) {
          params = args;
          return stmtObj;
        },
        async first() {
          const row = sqlite.prepare(sql).get(...params);
          return row === undefined ? null : row;
        },
        async all() {
          const results = sqlite.prepare(sql).all(...params);
          return { results };
        },
        async run() {
          const info = sqlite.prepare(sql).run(...params);
          return {
            meta: { last_row_id: Number(info.lastInsertRowid || 0), changes: Number(info.changes || 0) },
            lastInsertRowid: Number(info.lastInsertRowid || 0)
          };
        }
      };
      return stmtObj;
    }
  };
}

async function callWorker(db, path, { method = 'GET', body = null, headers = {} } = {}) {
  const req = new Request(`https://gcc-tbc-typing-api.test${path}`, {
    method,
    headers: {
      ...(body !== null ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    ...(body !== null ? { body: JSON.stringify(body) } : {})
  });
  const res = await worker.fetch(req, { DB: db, ADMIN_DEFAULT_PASSWORD: 'Surajnsk' });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}

test('Cloudflare Worker + D1 handles CORS, cross-device admin/student auth, passage persistence, portal auto-timer, and backup/restore', async () => {
  const sqlite = new DatabaseSync(':memory:');
  const d1 = createD1Shim(sqlite);
  try {
    // 1. CORS preflight
    const preflight = await callWorker(d1, '/api/passages', { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');

    // 2. Health & Institutes seeded cleanly
    const health = await callWorker(d1, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.developer, 'SURAJ PRAJAPATI');

    // 3. Admin login returns bearer adminToken
    const loginRes = await callWorker(d1, '/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'Surajnsk' }
    });
    assert.equal(loginRes.status, 200);
    const adminToken = loginRes.json.adminToken;
    assert.ok(adminToken && adminToken.length > 20);

    const cloudSt = await callWorker(d1, '/api/admin/cloud-status', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(cloudSt.status, 200);
    assert.equal(cloudSt.json.mode, 'server');

    // 4. PC #1 uploads speed passage -> PC #2 (fresh admin login token) sees it immediately
    const addPas = await callWorker(d1, '/api/admin/passages', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        title: 'Cloudflare D1 Speed Passage',
        language: 'eng',
        speed: 40,
        content: 'This passage is stored permanently in central Cloudflare D1 database.',
        isActive: true
      }
    });
    assert.equal(addPas.status, 201);

    const pc2Login = await callWorker(d1, '/api/admin/login', {
      method: 'POST',
      body: { username: 'admin', password: 'Surajnsk' }
    });
    const pc2Token = pc2Login.json.adminToken;
    const pc2Passages = await callWorker(d1, '/api/admin/passages', {
      headers: { 'X-Admin-Token': pc2Token }
    });
    assert.equal(pc2Passages.status, 200);
    assert.ok(pc2Passages.json.passages.some((p) => p.title === 'Cloudflare D1 Speed Passage'));

    // 5. Create student with 2-hour daily quota, login via X-Student-Token, verify subject gating & ping quota
    const addStu = await callWorker(d1, '/api/admin/students', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        instituteId: 'SAMARTH',
        studentId: 'SAMARTH900',
        fullName: 'Cloud Student',
        password: 'pass123',
        dailyAccessMinutes: 120,
        subjects: ['eng-40']
      }
    });
    assert.equal(addStu.status, 201);
    assert.equal(addStu.json.student.dailyAccessMinutes, 120);
    assert.equal(addStu.json.student.remainingSeconds, 7200);

    const stuLogin = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { instituteId: 'SAMARTH', studentId: 'SAMARTH900', password: 'pass123' }
    });
    assert.equal(stuLogin.status, 200);
    const stuToken = stuLogin.json.studentToken;
    assert.ok(stuToken);

    const pingOk = await callWorker(d1, '/api/student/ping', {
      method: 'POST',
      headers: { 'X-Student-Token': stuToken },
      body: { deltaSeconds: 30 }
    });
    assert.equal(pingOk.status, 200);
    assert.equal(pingOk.json.access.remainingSeconds, 7170);

    // Modify student daily limit to 1 min -> exhaust -> blocks, then resetDailyUsage restores
    await callWorker(d1, `/api/admin/students/${addStu.json.student.id}`, {
      method: 'PUT',
      headers: { 'X-Admin-Token': adminToken },
      body: { dailyAccessMinutes: 1 }
    });
    const pingExhaust = await callWorker(d1, '/api/student/ping', {
      method: 'POST',
      headers: { 'X-Student-Token': stuToken },
      body: { deltaSeconds: 35 }
    });
    assert.equal(pingExhaust.status, 403);
    assert.equal(pingExhaust.json.dailyLimitReached, true);

    await callWorker(d1, `/api/admin/students/${addStu.json.student.id}`, {
      method: 'PUT',
      headers: { 'X-Admin-Token': adminToken },
      body: { dailyAccessMinutes: 180, resetDailyUsage: true }
    });
    const stuRelogin = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { instituteId: 'SAMARTH', studentId: 'SAMARTH900', password: 'pass123' }
    });
    assert.equal(stuRelogin.status, 200);
    const activeStuToken = stuRelogin.json.studentToken;
    assert.equal(stuRelogin.json.student.remainingSeconds, 10800);

    const stuPassages = await callWorker(d1, '/api/passages?language=eng&speed=40', {
      headers: { 'X-Student-Token': activeStuToken }
    });
    assert.equal(stuPassages.status, 200);
    assert.ok(stuPassages.json.passages.some((p) => p.title === 'Cloudflare D1 Speed Passage'));

    const forbidden = await callWorker(d1, '/api/passages?language=mar&speed=30', {
      headers: { 'X-Student-Token': activeStuToken }
    });
    assert.equal(forbidden.status, 403);

    // 6. Portal Auto-Timer blocks expired students automatically
    const expiredPortal = await callWorker(d1, '/api/admin/portal-status', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        online: true,
        durationMinutes: 60,
        onlineUntil: new Date(Date.now() - 5000).toISOString()
      }
    });
    assert.equal(expiredPortal.status, 200);
    assert.equal(expiredPortal.json.online, false);

    const blockedStu = await callWorker(d1, '/api/passages?language=eng&speed=40', {
      headers: { 'X-Student-Token': activeStuToken }
    });
    assert.equal(blockedStu.status, 503);

    await callWorker(d1, '/api/admin/portal-status', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { online: true, durationMinutes: 0 }
    });

    // 7. Backup & Restore
    const backup = await callWorker(d1, '/api/admin/backup', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(backup.status, 200);
    assert.equal(backup.json.format, 'gcctbc-typing-backup-v1');
    assert.ok(backup.json.passages.some((p) => p.title === 'Cloudflare D1 Speed Passage'));

    const restore = await callWorker(d1, '/api/admin/restore', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { mode: 'replace', backup: backup.json }
    });
    assert.equal(restore.status, 200);
    assert.equal(restore.json.counts.passages, backup.json.passages.length);

    // 8. Worker D1: Optional photo, 5 installments, auto receipt & notifications
    const noticeRes = await callWorker(d1, '/api/admin/notifications', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { instituteId: 'SAMARTH', title: 'Samarth Notice', message: 'Lab opens at 7 AM' }
    });
    assert.equal(noticeRes.status, 201);

    const feeStuRes = await callWorker(d1, '/api/admin/students', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        instituteId: 'SAMARTH',
        studentId: 'SAMARTH950',
        fullName: 'Priya Jadhav',
        password: 'pass123',
        subjects: ['eng-30'],
        backspaceAllowed: false,
        isHandicap: true,
        photoData: 'data:image/jpeg;base64,WORKERPHOTO',
        totalFees: 3000,
        initialPaidAmount: 1000
      }
    });
    assert.equal(feeStuRes.status, 201);
    assert.equal(feeStuRes.json.student.backspaceAllowed, false);
    assert.equal(feeStuRes.json.student.isHandicap, true);
    assert.equal(feeStuRes.json.student.practiceMinutes, 10);
    assert.equal(feeStuRes.json.student.fees.remainingFees, 2000);
    assert.equal(feeStuRes.json.student.photoData, 'data:image/jpeg;base64,WORKERPHOTO');

    const toggleWorkerBksp = await callWorker(d1, `/api/admin/students/${feeStuRes.json.student.id}`, {
      method: 'PUT',
      headers: { 'X-Admin-Token': adminToken },
      body: { backspaceAllowed: true, isHandicap: false }
    });
    assert.equal(toggleWorkerBksp.status, 200);
    assert.equal(toggleWorkerBksp.json.student.backspaceAllowed, true);
    assert.equal(toggleWorkerBksp.json.student.isHandicap, false);
    assert.equal(toggleWorkerBksp.json.student.practiceMinutes, 7);
    const toggleWorkerBkspOff = await callWorker(d1, `/api/admin/students/${feeStuRes.json.student.id}`, {
      method: 'PUT',
      headers: { 'X-Admin-Token': adminToken },
      body: { backspaceAllowed: false, isHandicap: true }
    });
    assert.equal(toggleWorkerBkspOff.status, 200);
    assert.equal(toggleWorkerBkspOff.json.student.backspaceAllowed, false);
    assert.equal(toggleWorkerBkspOff.json.student.isHandicap, true);
    assert.equal(toggleWorkerBkspOff.json.student.practiceMinutes, 10);

    const instComplete = await callWorker(d1, `/api/admin/students/${feeStuRes.json.student.id}/installments`, {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { amount: 2000, paymentMode: 'UPI / Online', note: 'Final' }
    });
    assert.equal(instComplete.status, 201);
    assert.equal(instComplete.json.student.fees.feeStatus, 'PAID');
    assert.match(instComplete.json.student.fees.receiptNumber, /^SAMARTH-\d{4}$/);

    // Login WITHOUT instituteId — backend automatically resolves the student's assigned institute
    const feeStuLogin = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { studentId: 'SAMARTH950', password: 'pass123' }
    });
    assert.equal(feeStuLogin.status, 200);
    assert.equal(feeStuLogin.json.student.instituteId, 'SAMARTH');
    assert.ok(String(feeStuLogin.json.student.instituteName || '').includes('Samarth'));
    assert.equal(feeStuLogin.json.student.backspaceAllowed, false);
    assert.equal(feeStuLogin.json.student.isHandicap, true);
    assert.equal(feeStuLogin.json.student.practiceMinutes, 10);
    assert.equal(feeStuLogin.json.student.fees.receiptNumber, instComplete.json.student.fees.receiptNumber);
    assert.ok(feeStuLogin.json.student.notifications.some((n) => n.title === 'Samarth Notice'));

    // Verify >10 active notifications ALL persist (no silent LIMIT 10 drop) & sync via /api/student/ping until deleted
    const extraNoticeIds = [];
    for (let i = 1; i <= 11; i++) {
      const r = await callWorker(d1, '/api/admin/notifications', {
        method: 'POST',
        headers: { 'X-Admin-Token': adminToken },
        body: { instituteId: 'SAMARTH', title: `Persistent #${i}`, message: `Body ${i}` }
      });
      assert.equal(r.status, 201);
      extraNoticeIds.push(r.json.notification.id);
    }
    const sumitOnlyNotice = await callWorker(d1, '/api/admin/notifications', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { instituteId: 'SUMIT', title: 'Sumit Secret', message: 'Hidden from Samarth' }
    });
    assert.equal(sumitOnlyNotice.status, 201);

    const pingWithNotices = await callWorker(d1, '/api/student/ping', {
      method: 'POST',
      headers: { 'X-Student-Token': feeStuLogin.json.studentToken },
      body: { deltaSeconds: 5 }
    });
    assert.equal(pingWithNotices.status, 200);
    assert.ok(pingWithNotices.json.notifications.length >= 12);
    assert.ok(pingWithNotices.json.notifications.some((n) => n.title === 'Samarth Notice'));
    assert.ok(pingWithNotices.json.notifications.some((n) => n.title === 'Persistent #1'));
    assert.ok(!pingWithNotices.json.notifications.some((n) => n.title === 'Sumit Secret'));

    // Delete 1 notice -> only that notice stops showing on live ping
    const delFirst = await callWorker(d1, `/api/admin/notifications/${extraNoticeIds[0]}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(delFirst.status, 200);
    const pingAfterDel = await callWorker(d1, '/api/student/ping', {
      method: 'POST',
      headers: { 'X-Student-Token': feeStuLogin.json.studentToken },
      body: { deltaSeconds: 5 }
    });
    assert.equal(pingAfterDel.status, 200);
    assert.ok(!pingAfterDel.json.notifications.some((n) => n.title === 'Persistent #1'));
    assert.ok(pingAfterDel.json.notifications.some((n) => n.title === 'Samarth Notice'));
    assert.ok(pingAfterDel.json.notifications.some((n) => n.title === 'Persistent #11'));

    // 9. Worker D1 Bulk Excel Student Import
    const bulkStuRes = await callWorker(d1, '/api/admin/students/bulk', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        mode: 'skip',
        students: [
          {
            studentId: 'BULKX01',
            fullName: 'Excel Bulk One',
            instituteId: 'SAMARTH',
            password: 'excel123',
            subjects: ['eng-30', 'mar-30'],
            dailyAccessMinutes: 120,
            totalFees: 2000,
            initialPaidAmount: 2000
          }
        ]
      }
    });
    assert.equal(bulkStuRes.status, 201);
    assert.equal(bulkStuRes.json.inserted, 1);

    const bulkLogin = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { instituteId: 'SAMARTH', studentId: 'BULKX01', password: 'excel123' }
    });
    assert.equal(bulkLogin.status, 200);
    assert.equal(bulkLogin.json.student.fees.feeStatus, 'PAID');
    assert.match(bulkLogin.json.student.fees.receiptNumber, /^SAMARTH-\d{4}$/);

    // 10. Worker D1 Automatic Attendance Tracking (login -> ping -> logout + multi-session + filters)
    const bulkToken = bulkLogin.json.studentToken;
    const wPing = await callWorker(d1, '/api/student/ping', {
      method: 'POST',
      headers: { 'X-Student-Token': bulkToken },
      body: { deltaSeconds: 25 }
    });
    assert.equal(wPing.status, 200);
    const wLogout = await callWorker(d1, '/api/student/logout', {
      method: 'POST',
      headers: { 'X-Student-Token': bulkToken }
    });
    assert.equal(wLogout.status, 200);

    const wAtt = await callWorker(d1, '/api/admin/attendance?studentId=BULKX01', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(wAtt.status, 200);
    assert.equal(wAtt.json.records.length, 1);
    assert.equal(wAtt.json.records[0].status, 'LOGGED_OUT');
    assert.ok(wAtt.json.records[0].logoutAt);
    assert.ok(wAtt.json.records[0].durationSeconds >= 25);
    assert.equal(wAtt.json.studentTotals.length, 1);

    // Verify 50/150-passage packs are seeded in Worker D1 across English 30/40/50/60, Marathi 30/40, and Hindi 30/40
    for (const check of [
      { language: 'eng', speed: 30, words: 210, min: 150 },
      { language: 'eng', speed: 40, words: 280, min: 50 },
      { language: 'eng', speed: 40, words: 250, min: 100 },
      { language: 'eng', speed: 50, words: 350, min: 50 },
      { language: 'eng', speed: 50, words: 320, min: 100 },
      { language: 'eng', speed: 60, words: 450, min: 150 },
      { language: 'mar', speed: 30, words: 210, min: 50 },
      { language: 'mar', speed: 30, words: 180, min: 100 },
      { language: 'mar', speed: 40, words: 280, min: 50 },
      { language: 'mar', speed: 40, words: 250, min: 100 },
      { language: 'hin', speed: 30, words: 210, min: 50 },
      { language: 'hin', speed: 40, words: 280, min: 50 }
    ]) {
      const wRes = await callWorker(d1, `/api/admin/passages?language=${check.language}&speed=${check.speed}`, {
        headers: { 'X-Admin-Token': adminToken }
      });
      assert.equal(wRes.status, 200);
      const count = wRes.json.passages.filter((p) => p.wordCount === check.words).length;
      assert.ok(count >= check.min, `Expected >= ${check.min} ${check.language}-${check.speed} ${check.words}w passages in D1, got ${count}`);
    }
    const hin30WRes = await callWorker(d1, '/api/admin/passages?language=hin&speed=30', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(hin30WRes.status, 200);
    const hin30AdvCount = hin30WRes.json.passages.filter((p) => p.wordCount >= 160 && p.wordCount <= 180).length;
    assert.ok(hin30AdvCount >= 200, `Expected >= 200 hin-30 160-180w passages in D1, got ${hin30AdvCount}`);
    const hin40WRes = await callWorker(d1, '/api/admin/passages?language=hin&speed=40', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(hin40WRes.status, 200);
    const hin40AdvCount = hin40WRes.json.passages.filter((p) => p.wordCount >= 180 && p.wordCount <= 200).length;
    assert.ok(hin40AdvCount >= 250, `Expected >= 250 hin-40 180-200w passages in D1, got ${hin40AdvCount}`);
    const eng30WRes = await callWorker(d1, '/api/admin/passages?language=eng&speed=30', {
      headers: { 'X-Admin-Token': adminToken }
    });
    assert.equal(eng30WRes.status, 200);
    const eng30ShortAdvCount = eng30WRes.json.passages.filter((p) => p.wordCount >= 150 && p.wordCount <= 170).length;
    assert.ok(eng30ShortAdvCount >= 50, `Expected >= 50 eng-30 150-170w passages in D1, got ${eng30ShortAdvCount}`);

    // 11. Worker D1: Admin Student Results search, filter, single delete, bulk delete & security
    const wStu2Res = await callWorker(d1, '/api/admin/students', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        instituteId: 'SUMIT',
        studentId: 'WDEL02',
        fullName: 'Vikram Shinde',
        password: 'pass123',
        subjects: ['eng-40']
      }
    });
    assert.equal(wStu2Res.status, 201);
    const wStu2Login = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { instituteId: 'SUMIT', studentId: 'WDEL02', password: 'pass123' }
    });
    const wStu2Token = wStu2Login.json.studentToken;

    const wStu1Relogin = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      body: { instituteId: 'SAMARTH', studentId: 'BULKX01', password: 'excel123' }
    });
    const wStu1Token = wStu1Relogin.json.studentToken;

    const wEng30 = (await callWorker(d1, '/api/passages?language=eng&speed=30', { headers: { 'X-Student-Token': wStu1Token } })).json.passages[0];
    const wMar30 = (await callWorker(d1, '/api/passages?language=mar&speed=30', { headers: { 'X-Student-Token': wStu1Token } })).json.passages[0];
    const wEng40 = (await callWorker(d1, '/api/passages?language=eng&speed=40', { headers: { 'X-Student-Token': wStu2Token } })).json.passages[0];

    const wSubmit = async (tok, passage) => {
      const r = await callWorker(d1, '/api/attempts', {
        method: 'POST',
        headers: { 'X-Student-Token': tok },
        body: { passageId: passage.id, typedText: passage.content, elapsedSeconds: 90, timed: false }
      });
      assert.equal(r.status, 201);
      return r.json.attemptId;
    };

    const wa1 = await wSubmit(wStu1Token, wEng30);
    const wa2 = await wSubmit(wStu1Token, wEng30);
    const wa3 = await wSubmit(wStu1Token, wMar30);
    const wa4 = await wSubmit(wStu2Token, wEng40);

    // Unauthenticated & student tokens must be rejected with 401
    assert.equal((await callWorker(d1, `/api/admin/attempts/${wa1}`, { method: 'DELETE' })).status, 401);
    assert.equal((await callWorker(d1, '/api/admin/attempts/bulk-delete', { method: 'POST', body: { ids: [wa1, wa2] } })).status, 401);
    assert.equal((await callWorker(d1, `/api/admin/attempts/${wa1}`, { method: 'DELETE', headers: { 'X-Student-Token': wStu1Token } })).status, 401);
    assert.equal((await callWorker(d1, '/api/admin/attempts/bulk-delete', { method: 'POST', headers: { 'X-Student-Token': wStu1Token }, body: { ids: [wa1, wa2] } })).status, 401);

    // Filter checks
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    assert.equal((await callWorker(d1, '/api/admin/attempts?q=vikram', { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 1);
    assert.equal((await callWorker(d1, '/api/admin/attempts?instituteId=SAMARTH', { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 3);
    assert.equal((await callWorker(d1, '/api/admin/attempts?language=mar&speed=30', { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 1);
    const wByPid = (await callWorker(d1, `/api/admin/attempts?passageId=${wMar30.id}`, { headers: { 'X-Admin-Token': adminToken } })).json.attempts;
    assert.equal(wByPid.length, 1);
    assert.equal(wByPid[0].passageId, wMar30.id);
    assert.equal((await callWorker(d1, `/api/admin/attempts?q=${encodeURIComponent('#' + wEng40.id)}`, { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 1);
    assert.equal((await callWorker(d1, `/api/admin/attempts?fromDate=${todayIst}&toDate=${todayIst}`, { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 4);
    assert.equal((await callWorker(d1, '/api/admin/attempts?fromDate=2020-01-01&toDate=2020-01-02', { headers: { 'X-Admin-Token': adminToken } })).json.attempts.length, 0);

    // Single delete + 404 repeat
    const wDel1 = await callWorker(d1, `/api/admin/attempts/${wa1}`, { method: 'DELETE', headers: { 'X-Admin-Token': adminToken } });
    assert.equal(wDel1.status, 200);
    assert.equal(wDel1.json.deletedCount, 1);
    assert.equal((await callWorker(d1, `/api/admin/attempts/${wa1}`, { method: 'DELETE', headers: { 'X-Admin-Token': adminToken } })).status, 404);

    // Bulk delete empty -> 400; valid -> exact count & others preserved
    assert.equal((await callWorker(d1, '/api/admin/attempts/bulk-delete', { method: 'POST', headers: { 'X-Admin-Token': adminToken }, body: { ids: [] } })).status, 400);
    const wBulkDel = await callWorker(d1, '/api/admin/attempts/bulk-delete', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { ids: [wa2, wa3, wa2] }
    });
    assert.equal(wBulkDel.status, 200);
    assert.equal(wBulkDel.json.deletedCount, 2);

    const wRemaining = (await callWorker(d1, '/api/admin/attempts', { headers: { 'X-Admin-Token': adminToken } })).json.attempts;
    assert.equal(wRemaining.length, 1);
    assert.equal(wRemaining[0].id, wa4);
    assert.equal(wRemaining[0].studentId, 'WDEL02');

    // 12. Worker D1: Speed Passages group-wise counts (8 groups), auto add/delete & multi-filters
    const wInitP = (await callWorker(d1, '/api/admin/passages', { headers: { 'X-Admin-Token': adminToken } })).json;
    assert.equal(wInitP.groupCounts.length, 8);
    assert.equal(wInitP.groupCounts.reduce((s, g) => s + g.count, 0), wInitP.totalCount);
    const wEng40Before = wInitP.groupCounts.find((g) => g.key === 'eng-40').count;

    const wAddP = await callWorker(d1, '/api/admin/passages', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        title: 'WorkerGroupProbe2027',
        language: 'eng',
        speed: 40,
        content: 'Cloudflare D1 automatic group count probe text for typing exam portal.',
        isActive: true
      }
    });
    assert.equal(wAddP.status, 201);
    const wProbeId = wAddP.json.passage.id;

    const wFilt = (
      await callWorker(d1, `/api/admin/passages?group=eng-40&q=WorkerGroupProbe2027&fromDate=${todayIst}&toDate=${todayIst}`, {
        headers: { 'X-Admin-Token': adminToken }
      })
    ).json;
    assert.equal(wFilt.filteredCount, 1);
    assert.equal(wFilt.totalCount, wInitP.totalCount + 1);
    assert.equal(wFilt.groupCounts.find((g) => g.key === 'eng-40').count, wEng40Before + 1);

    const wPast = (
      await callWorker(d1, '/api/admin/passages?fromDate=2020-01-01&toDate=2020-01-02', {
        headers: { 'X-Admin-Token': adminToken }
      })
    ).json;
    assert.equal(wPast.filteredCount, 0);

    await callWorker(d1, `/api/admin/passages/${wProbeId}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Token': adminToken }
    });
    const wAfterDelP = (await callWorker(d1, '/api/admin/passages', { headers: { 'X-Admin-Token': adminToken } })).json;
    assert.equal(wAfterDelP.totalCount, wInitP.totalCount);
    assert.equal(wAfterDelP.groupCounts.find((g) => g.key === 'eng-40').count, wEng40Before);

    // 13. Worker D1: Tab Key & Space marking rule applied on POST /api/attempts and GET /api/attempts/:id
    const fullEng30 = (await callWorker(d1, '/api/admin/passages?group=eng-30', { headers: { 'X-Admin-Token': adminToken } })).json.passages.find((p) => p.id === wEng30.id);
    const tabBadText = fullEng30.content.replace(/^\t/, '').replace('\n\t', '\n\t ');
    const wTabAttempt = await callWorker(d1, '/api/attempts', {
      method: 'POST',
      headers: { 'X-Student-Token': wStu1Token },
      body: { passageId: fullEng30.id, typedText: tabBadText, elapsedSeconds: 120, timed: false }
    });
    assert.equal(wTabAttempt.status, 201);
    assert.equal(wTabAttempt.json.evaluation.tabSpaceMistakes, 2);
    assert.equal(wTabAttempt.json.evaluation.marks, 38);

    const wTabGet = await callWorker(d1, `/api/attempts/${wTabAttempt.json.attemptId}`, {
      headers: { 'X-Student-Token': wStu1Token }
    });
    assert.equal(wTabGet.status, 200);
    assert.equal(wTabGet.json.evaluation.tabSpaceMistakes, 2);
    assert.equal(wTabGet.json.evaluation.paragraphTabChecks[0].penalty, 1);
    assert.equal(wTabGet.json.evaluation.paragraphTabChecks[1].penalty, 1);

    // 14. Worker D1: Single PC Login Restriction, Admin Sessions & Force Logout
    const wPc2Blocked = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '10.20.30.40', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0' },
      body: { instituteId: 'SUMIT', studentId: 'WDEL02', password: 'pass123' }
    });
    assert.equal(wPc2Blocked.status, 409);
    assert.equal(wPc2Blocked.json.alreadyLoggedIn, true);
    assert.match(wPc2Blocked.json.error, /Already Logged In on Another PC/);

    const wSess = await callWorker(d1, '/api/admin/sessions', { headers: { 'X-Admin-Token': adminToken } });
    assert.equal(wSess.status, 200);
    assert.ok(wSess.json.students.some((s) => s.studentId === 'WDEL02' && s.isLoggedIn));

    const wForce = await callWorker(d1, '/api/admin/sessions/force-logout', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { studentId: 'WDEL02' }
    });
    assert.equal(wForce.status, 200);
    assert.equal((await callWorker(d1, '/api/student/me', { headers: { 'X-Student-Token': wStu2Token } })).status, 401);

    const wPc2Ok = await callWorker(d1, '/api/student/login', {
      method: 'POST',
      headers: { 'CF-Connecting-IP': '10.20.30.40', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/126.0' },
      body: { instituteId: 'SUMIT', studentId: 'WDEL02', password: 'pass123' }
    });
    assert.equal(wPc2Ok.status, 200);

    // 15. Worker D1: Dynamic WPM groups CRUD & duplicate-safe bulk passage import
    const wGroups = (await callWorker(d1, '/api/admin/groups', { headers: { 'X-Admin-Token': adminToken } })).json;
    assert.equal(wGroups.groups.length, 8);
    assert.equal(wGroups.dashboardStats.totalLanguages, 3);
    const wAddG = await callWorker(d1, '/api/admin/groups', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { language: 'hin', speed: 50, label: 'Hindi 50 WPM' }
    });
    assert.equal(wAddG.status, 201);
    const wGid = wAddG.json.group.id;
    const wBulk = await callWorker(d1, '/api/admin/passages/bulk', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        skipDuplicates: true,
        passages: [
          { title: 'W Hin 50 One', language: 'hin', speed: 50, content: '\tहिंदी ५० शब्द प्रति मिनट अभ्यास गद्यांश सुरक्षित युनिकोड।' },
          { title: 'W Hin 50 Dup', language: 'hin', speed: 50, content: '\tहिंदी ५० शब्द प्रति मिनट अभ्यास गद्यांश सुरक्षित युनिकोड।' }
        ]
      }
    });
    assert.equal(wBulk.status, 201);
    assert.equal(wBulk.json.inserted, 1);
    assert.equal(wBulk.json.skippedDuplicates, 1);
    assert.equal((await callWorker(d1, `/api/admin/groups/${wGid}`, { method: 'DELETE', headers: { 'X-Admin-Token': adminToken } })).status, 400);

    // Worker D1: bulk-delete passages
    assert.equal(
      (await callWorker(d1, '/api/admin/passages/bulk-delete', { method: 'POST', body: { ids: [1] } })).status,
      401
    );
    assert.equal(
      (await callWorker(d1, '/api/admin/passages/bulk-delete', { method: 'POST', headers: { 'X-Admin-Token': adminToken }, body: { ids: [] } })).status,
      400
    );
    await callWorker(d1, '/api/admin/passages/bulk', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: {
        passages: [
          { title: 'WBD1', language: 'hin', speed: 50, content: '\tबल्क डिलीट परीक्षण उतारा एक हिंदी युनिकोड।' },
          { title: 'WBD2', language: 'hin', speed: 50, content: '\tबल्क डिलीट परीक्षण उतारा दो हिंदी युनिकोड।' }
        ]
      }
    });
    const wBdIds = (await callWorker(d1, '/api/admin/passages?q=WBD', { headers: { 'X-Admin-Token': adminToken } })).json.passages.map((p) => p.id);
    assert.equal(wBdIds.length, 2);
    const wBdDel = await callWorker(d1, '/api/admin/passages/bulk-delete', {
      method: 'POST',
      headers: { 'X-Admin-Token': adminToken },
      body: { ids: wBdIds }
    });
    assert.equal(wBdDel.status, 200);
    assert.equal(wBdDel.json.deletedCount, 2);
  } finally {
    sqlite.close();
  }
});
