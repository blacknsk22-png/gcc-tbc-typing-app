import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { evaluatePassage } from '../src/diff.js';
import {
  extractPagesFromDocxXml,
  validateImportedPassage,
  normalizeFingerprint
} from '../public/js/passage-import.js';
import { typeRemingtonString, typeCdacIsmString } from '../public/js/remington.js';
import {
  buildSampleXlsxUint8Array,
  buildSampleCsvText,
  parseExcelBufferToRows,
  mapExcelRowsToStudents
} from '../public/js/excel.js';

async function startTestServer(dbPath = ':memory:') {
  const { server, db } = createApp({ dbPath });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    db,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      })
  };
}

test('evaluatePassage scores exact match and errors accurately', () => {
  const exact = evaluatePassage('Hello world today', 'Hello world today', 40, 1, 60);
  assert.equal(exact.marks, 40);
  assert.equal(exact.mistakes, 0);
  assert.equal(exact.resultLabel, 'PASS');
  assert.equal(exact.passed, true);

  const sub = evaluatePassage('Hello world today', 'Hello earth today', 40, 1, 60);
  assert.equal(sub.mistakes, 1);
  assert.equal(sub.marks, 39);
  assert.match(sub.diffHtml, /<del>world<\/del><ins>earth<\/ins>/);

  const longText = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
  const fail = evaluatePassage(longText, 'word0', 40, 1, 60);
  assert.equal(fail.marks, 11);
  assert.equal(fail.resultLabel, 'FAIL');
  assert.equal(fail.passed, false);
});

test('RemingtonGailEngine maps Marathi & Hindi words accurately', () => {
  // Basic consonants + pre-base short-i (f) + long-i (h)
  assert.equal(typeRemingtonString('fd'), 'कि');
  assert.equal(typeRemingtonString('lferh'), 'समिती');
  assert.equal(typeRemingtonString('fopkj'), 'विचार');

  // Half consonants + 'k' halant removal + Marathi ळ, ॲ, ऑ, द्य, क्रि, श्चि
  assert.equal(typeRemingtonString('[kjk'), 'खरा');
  assert.equal(typeRemingtonString('[jk'), 'ख्रा');
  assert.equal(typeRemingtonString('vkW'), 'ऑ');
  assert.equal(typeRemingtonString(',W'), 'ऍ');
  assert.equal(typeRemingtonString('vW'), 'ॲ');
  assert.equal(typeRemingtonString('eGk'), 'मळा');
  assert.equal(typeRemingtonString('fdz;k'), 'क्रिया');
  assert.equal(typeRemingtonString('f{k'), 'क्षि');
  assert.equal(typeRemingtonString('fDr'), 'क्ति');
  assert.equal(typeRemingtonString("fu'fpr"), 'निश्चित');
  assert.equal(typeRemingtonString('m~ksx'), 'उद्योग');
  assert.equal(typeRemingtonString('deZ'), 'कर्म');
  assert.equal(typeRemingtonString('oZ'), 'र्व');
  assert.equal(typeRemingtonString('loZ'), 'सर्व');
  assert.equal(typeRemingtonString('ikz'), 'प्रा');
});

test('CdacIsmMarathiEngine matches C-DAC GIST Floating Keyboard Marathi layout', () => {
  assert.equal(typeCdacIsmString('1234567890'), '१२३४५६७८९०');
  assert.equal(typeCdacIsmString('!@#'), '।/:');
  assert.equal(typeCdacIsmString('$'), 'ऱ्‍');
  assert.equal(typeCdacIsmString('.'), 'ण्‍');
  assert.equal(typeCdacIsmString('>'), 'झ');
  assert.equal(typeCdacIsmString('/'), 'ध्‍');
  assert.equal(typeCdacIsmString('?'), 'घ्‍');
  assert.equal(typeCdacIsmString('['), 'ख्‍');
  assert.equal(typeCdacIsmString('{'), 'क्ष्‍');
  assert.equal(typeCdacIsmString('fd'), 'कि');
  assert.equal(typeCdacIsmString('fopkj'), 'विचार');
  assert.equal(typeCdacIsmString('[kjk'), 'खरा');
  assert.equal(typeCdacIsmString('[k'), 'ख');
  assert.equal(typeCdacIsmString('.k'), 'ण');
  assert.equal(typeCdacIsmString('/k'), 'ध');
  assert.equal(typeCdacIsmString('?k'), 'घ');
  assert.equal(typeCdacIsmString('{k'), 'क्ष');
  assert.equal(typeCdacIsmString('eGk'), 'मळा');
  assert.equal(typeCdacIsmString('a'), 'ं');
  assert.equal(typeCdacIsmString('dA'), 'का');
  assert.equal(typeCdacIsmString('vA'), 'आ');
  assert.equal(typeCdacIsmString('[A'), 'ख');
  assert.equal(typeCdacIsmString('vkW'), 'ऑ');
  assert.equal(typeCdacIsmString('vAW'), 'ऑ');
  assert.equal(typeCdacIsmString('vW'), 'ॲ');
  assert.equal(typeCdacIsmString('q'), 'ु');
  assert.equal(typeCdacIsmString('w'), 'ू');
  assert.equal(typeCdacIsmString('W'), 'ॅ');
  assert.equal(typeCdacIsmString('Q'), 'फ');
  assert.equal(typeCdacIsmString('iQ'), 'फ');
  assert.equal(typeCdacIsmString('fiQ'), 'फि');
  assert.equal(typeCdacIsmString('jQ'), 'रु');
  assert.equal(typeCdacIsmString('mQ'), 'ऊ');
  assert.equal(typeCdacIsmString('mq'), 'ऊ');
  assert.equal(typeCdacIsmString('~'), 'द्य');
  assert.equal(typeCdacIsmString('-'), 'ञ');
  assert.equal(typeCdacIsmString('f[k'), 'खि');
  assert.equal(typeCdacIsmString('f.k'), 'णि');
  assert.equal(typeCdacIsmString('f/k'), 'धि');
  assert.equal(typeCdacIsmString('f?k'), 'घि');
  assert.equal(typeCdacIsmString('f{k'), 'क्षि');
  assert.equal(typeCdacIsmString('f>'), 'झि');
  assert.equal(evaluatePassage('बकऱ्या ध्यान क्षमा सक्षम खरा', typeCdacIsmString('cd$;k /;ku {kek l{ke [kjk'), 40, 1, 60).mistakes, 0);
  // Reph (र् via Shift+Z): both post-consonant (oZ = र्व, loZ = सर्व) and pre-consonant (Zo = र्व)
  assert.equal(typeCdacIsmString('oZ'), 'र्व');
  assert.equal(typeCdacIsmString('Zo'), 'र्व');
  assert.equal(typeCdacIsmString('loZ'), 'सर्व');
  assert.equal(typeCdacIsmString('lokZ'), 'सर्वा');
  assert.equal(typeCdacIsmString('deZ'), 'कर्म');
  assert.equal(typeCdacIsmString('dk;Z'), 'कार्य');
  assert.equal(typeCdacIsmString('iwohZ'), 'पूर्वी');
  assert.equal(typeCdacIsmString('foZ'), 'र्वि');
  assert.equal(typeCdacIsmString('ikz'), 'प्रा');
  assert.equal(typeCdacIsmString('izkFkZuk'), 'प्रार्थना');
});

test('HTML routes render SURAJ PRAJAPATI branding', async () => {
  const app = await startTestServer();
  try {
    for (const route of ['/', '/eng/yes/30/', '/mar/no/40/', '/admin', '/result/']) {
      const res = await fetch(`${app.baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 on ${route}`);
      const html = await res.text();
      assert.match(html, /SURAJ PRAJAPATI/);
      assert.match(html, /Samarth/);
      assert.match(html, /Sumit/);
    }
  } finally {
    await app.close();
  }
});

test('Admin authentication, strict student login, institutes, email OTP credentials change, and practice flow', async () => {
  const app = await startTestServer();
  try {
    // 1. Both institutes exist with names, addresses, and photos
    const instRes = await fetch(`${app.baseUrl}/api/institutes`);
    assert.equal(instRes.status, 200);
    const instData = await instRes.json();
    assert.equal(instData.institutes.length, 2);
    assert.equal(instData.institutes[0].id, 'SAMARTH');
    assert.match(instData.institutes[0].address, /Ashoknagar, Satpur, Nashik/);
    assert.equal(instData.institutes[1].id, 'SUMIT');
    assert.match(instData.institutes[1].address, /Pawan Nagar, Nashik/);

    // 2. Unauthenticated practice & admin routes are blocked (401)
    assert.equal((await fetch(`${app.baseUrl}/api/passages`)).status, 401);
    assert.equal((await fetch(`${app.baseUrl}/api/admin/passages`)).status, 401);

    // 3. Student login succeeds for demo SAMARTH101 and rejects wrong institute/password
    const badStuLogin = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SAMARTH101', password: '123456' })
    });
    assert.equal(badStuLogin.status, 401);

    const stuLoginRes = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SAMARTH101', password: '123456' })
    });
    assert.equal(stuLoginRes.status, 200);
    const stuCookie = stuLoginRes.headers.get('set-cookie').split(';')[0];

    const listRes = await fetch(`${app.baseUrl}/api/passages`, { headers: { Cookie: stuCookie } });
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(listData.passages.length >= 10);

    // 4. Login with admin credentials
    const loginRes = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 4b. Admin can update institute photo & create a SUMIT student
    const updInst = await fetch(`${app.baseUrl}/api/admin/institutes/SUMIT`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Sumit Computer Typing Institute',
        address: 'Pawan Nagar, Nashik',
        photoData: 'data:image/png;base64,iVBORw0KGgo='
      })
    });
    assert.equal(updInst.status, 200);
    assert.equal((await updInst.json()).institute.photoData, 'data:image/png;base64,iVBORw0KGgo=');

    const newStuRes = await fetch(`${app.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        instituteId: 'SUMIT',
        studentId: 'SUMIT202',
        fullName: 'Rahul Patil',
        password: 'pass123',
        dailyAccessMinutes: 120,
        backspaceAllowed: false,
        isHandicap: true,
        subjects: ['eng-50', 'mar-30']
      })
    });
    assert.equal(newStuRes.status, 201);
    const createdStudent = (await newStuRes.json()).student;
    assert.deepEqual(createdStudent.subjects, ['eng-50', 'mar-30']);
    assert.equal(createdStudent.dailyAccessMinutes, 120);
    assert.equal(createdStudent.remainingSeconds, 7200);
    assert.equal(createdStudent.backspaceAllowed, false);
    assert.equal(createdStudent.isHandicap, true);
    assert.equal(createdStudent.practiceMinutes, 10);

    const sumitLogin = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT202', password: 'pass123' })
    });
    assert.equal(sumitLogin.status, 200);
    const sumitLoginData = await sumitLogin.json();
    assert.deepEqual(sumitLoginData.student.subjects, ['eng-50', 'mar-30']);
    assert.equal(sumitLoginData.student.dailyAccessMinutes, 120);
    assert.equal(sumitLoginData.student.backspaceAllowed, false);
    assert.equal(sumitLoginData.student.isHandicap, true);
    assert.equal(sumitLoginData.student.practiceMinutes, 10);
    const sumitCookie = sumitLogin.headers.get('set-cookie').split(';')[0];

    const meBeforeBksp = await fetch(`${app.baseUrl}/api/student/me`, { headers: { Cookie: sumitCookie } });
    const meBeforeBkspJson = await meBeforeBksp.json();
    assert.equal(meBeforeBkspJson.student.backspaceAllowed, false);
    assert.equal(meBeforeBkspJson.student.isHandicap, true);
    assert.equal(meBeforeBkspJson.student.practiceMinutes, 10);

    // Admin can toggle Backspace ON/OFF and Handicap Yes/No (auto 10 Min / 7 Min) for an existing student anytime
    const enableBksp = await fetch(`${app.baseUrl}/api/admin/students/${createdStudent.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ backspaceAllowed: true, isHandicap: false })
    });
    assert.equal(enableBksp.status, 200);
    const bkspHandicapUpdJson = await enableBksp.json();
    assert.equal(bkspHandicapUpdJson.student.backspaceAllowed, true);
    assert.equal(bkspHandicapUpdJson.student.isHandicap, false);
    assert.equal(bkspHandicapUpdJson.student.practiceMinutes, 7);
    const meAfterBksp = await fetch(`${app.baseUrl}/api/student/me`, { headers: { Cookie: sumitCookie } });
    const meAfterBkspJson = await meAfterBksp.json();
    assert.equal(meAfterBkspJson.student.backspaceAllowed, true);
    assert.equal(meAfterBkspJson.student.isHandicap, false);
    assert.equal(meAfterBkspJson.student.practiceMinutes, 7);

    // Assigned subject succeeds, unassigned subject is blocked (403)
    const allowedRand = await fetch(`${app.baseUrl}/api/passages/random?language=eng&speed=50`, {
      headers: { Cookie: sumitCookie }
    });
    assert.equal(allowedRand.status, 200);

    const blockedSubject = await fetch(`${app.baseUrl}/api/passages/random?language=hin&speed=30`, {
      headers: { Cookie: sumitCookie }
    });
    assert.equal(blockedSubject.status, 403);

    const blockedSpeed = await fetch(`${app.baseUrl}/api/passages/random?language=eng&speed=30`, {
      headers: { Cookie: sumitCookie }
    });
    assert.equal(blockedSpeed.status, 403);

    // Admin can block & unblock a student with 1 click
    const blockStu = await fetch(`${app.baseUrl}/api/admin/students/${createdStudent.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(blockStu.status, 200);
    assert.equal((await blockStu.json()).student.isActive, 0);

    const blockedLogin = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT202', password: 'pass123' })
    });
    assert.equal(blockedLogin.status, 403);

    // Admin unblocks student, modifies daily hours (180 = 3 Hours) and updates subjects
    const updStu = await fetch(`${app.baseUrl}/api/admin/students/${createdStudent.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ isActive: true, dailyAccessMinutes: 1, subjects: ['eng-50', 'mar-30', 'mar-40'] })
    });
    assert.equal(updStu.status, 200);
    const updStuJson = (await updStu.json()).student;
    assert.equal(updStuJson.isActive, 1);
    assert.equal(updStuJson.dailyAccessMinutes, 1);
    assert.deepEqual(updStuJson.subjects, ['eng-50', 'mar-30', 'mar-40']);

    // Re-login after unblock & verify ping tracks daily usage and enforces daily limit
    const sumitRelogin = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT202', password: 'pass123' })
    });
    assert.equal(sumitRelogin.status, 200);
    const activeSumitCookie = sumitRelogin.headers.get('set-cookie').split(';')[0];

    const ping1 = await fetch(`${app.baseUrl}/api/student/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: activeSumitCookie },
      body: JSON.stringify({ deltaSeconds: 40 })
    });
    assert.equal(ping1.status, 200);
    assert.equal((await ping1.json()).access.remainingSeconds, 20);

    const ping2 = await fetch(`${app.baseUrl}/api/student/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: activeSumitCookie },
      body: JSON.stringify({ deltaSeconds: 25 })
    });
    assert.equal(ping2.status, 403);
    assert.equal((await ping2.json()).dailyLimitReached, true);

    const quotaBlockedLogin = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT202', password: 'pass123' })
    });
    assert.equal(quotaBlockedLogin.status, 403);

    // Admin resets daily usage & updates to 3 Hours (180 min)
    const resetStu = await fetch(`${app.baseUrl}/api/admin/students/${createdStudent.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ dailyAccessMinutes: 180, resetDailyUsage: true })
    });
    assert.equal(resetStu.status, 200);
    assert.equal((await resetStu.json()).student.remainingSeconds, 10800);

    const sumitRelogin2 = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT202', password: 'pass123' })
    });
    assert.equal(sumitRelogin2.status, 200);
    const activeSumitCookieFinal = sumitRelogin2.headers.get('set-cookie').split(';')[0];

    // 5. Add a new custom passage
    const createRes = await fetch(`${app.baseUrl}/api/admin/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Custom Nashik Passage',
        language: 'eng',
        speed: 50,
        content: 'Nashik is famous for its pleasant climate and typing institutes.'
      })
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).passage;
    assert.equal(created.title, 'Custom Nashik Passage');
    assert.equal(created.wordCount, 10);

    // 5. Update the passage
    const updateRes = await fetch(`${app.baseUrl}/api/admin/passages/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'Updated Nashik Passage',
        language: 'eng',
        speed: 50,
        content: 'Nashik is famous for its pleasant climate and dedicated typing institutes.',
        isActive: true
      })
    });
    assert.equal(updateRes.status, 200);
    const updated = (await updateRes.json()).passage;
    assert.equal(updated.title, 'Updated Nashik Passage');
    assert.equal(updated.wordCount, 11);

    // 6. Bulk import passages
    const bulkRes = await fetch(`${app.baseUrl}/api/admin/passages/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        passages: [
          { title: 'Bulk Marathi', language: 'mar', speed: 30, content: 'मराठी टायपिंग सराव उतारा.' },
          { title: 'Bulk Hindi', language: 'hin', speed: 40, content: 'हिंदी टंकण अभ्यास गद्यांश।' }
        ]
      })
    });
    assert.equal(bulkRes.status, 201);
    const bulkData = await bulkRes.json();
    assert.equal(bulkData.inserted, 2);

    // 7. Submit a student practice attempt (as authenticated SUMIT202 student)
    const attemptRes = await fetch(`${app.baseUrl}/api/attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: activeSumitCookieFinal },
      body: JSON.stringify({
        passageId: created.id,
        typedText: 'Nashik is famous for its pleasant climate and dedicated typing institutes.',
        timed: 'yes',
        elapsedSeconds: 30
      })
    });
    assert.equal(attemptRes.status, 201);
    const attemptData = await attemptRes.json();
    assert.equal(attemptData.evaluation.marks, 40);
    assert.equal(attemptData.evaluation.resultLabel, 'PASS');

    // 8. Fetch saved result
    const getAttemptRes = await fetch(`${app.baseUrl}/api/attempts/${attemptData.attemptId}`, {
      headers: { Cookie: activeSumitCookieFinal }
    });
    assert.equal(getAttemptRes.status, 200);
    const fetchedAttempt = await getAttemptRes.json();
    assert.equal(fetchedAttempt.attempt.studentName, 'Rahul Patil');
    assert.equal(fetchedAttempt.attempt.institute, 'SUMIT');

    // 9. Delete the custom passage
    const delRes = await fetch(`${app.baseUrl}/api/admin/passages/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie }
    });
    assert.equal(delRes.status, 200);

    // 10. Portal ON/OFF toggle from Admin
    const offRes = await fetch(`${app.baseUrl}/api/admin/portal-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ online: false, message: 'Closed for maintenance' })
    });
    assert.equal(offRes.status, 200);
    assert.equal((await offRes.json()).online, false);

    const blockedApi = await fetch(`${app.baseUrl}/api/passages`);
    assert.equal(blockedApi.status, 503);

    const offlineHome = await fetch(`${app.baseUrl}/`);
    assert.equal(offlineHome.status, 200);
    assert.match(await offlineHome.text(), /Portal Offline/);

    // Admin remains accessible to turn portal back ON with 90-min timer (1.5 hr)
    const timedOnRes = await fetch(`${app.baseUrl}/api/admin/portal-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ online: true, durationMinutes: 90 })
    });
    assert.equal(timedOnRes.status, 200);
    const timedData = await timedOnRes.json();
    assert.equal(timedData.online, true);
    assert.equal(timedData.durationMinutes, 90);
    assert.ok(timedData.remainingSeconds > 5000);

    // Expired Portal Auto-Timer automatically turns portal OFF and blocks students
    const expiredRes = await fetch(`${app.baseUrl}/api/admin/portal-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        online: true,
        durationMinutes: 60,
        onlineUntil: new Date(Date.now() - 5000).toISOString()
      })
    });
    assert.equal(expiredRes.status, 200);
    assert.equal((await expiredRes.json()).online, false);

    const expiredBlocked = await fetch(`${app.baseUrl}/api/passages`);
    assert.equal(expiredBlocked.status, 503);

    // Restore Portal to Unlimited ON
    const onRes = await fetch(`${app.baseUrl}/api/admin/portal-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ online: true, durationMinutes: 0 })
    });
    assert.equal(onRes.status, 200);
    assert.equal((await onRes.json()).online, true);
    // 11. Change Admin Password & User ID using current password
    const badPwdRes = await fetch(`${app.baseUrl}/api/admin/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ currentPassword: 'wrong', newUsername: 'suraj_admin', newPassword: 'newpass99' })
    });
    assert.equal(badPwdRes.status, 400);

    const okPwdRes = await fetch(`${app.baseUrl}/api/admin/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ currentPassword: 'Surajnsk', newUsername: 'suraj_admin', newPassword: 'newpass99' })
    });
    assert.equal(okPwdRes.status, 200);
    assert.equal((await okPwdRes.json()).username, 'suraj_admin');

    const newLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'suraj_admin', password: 'newpass99' })
    });
    assert.equal(newLogin.status, 200);
    const updatedAdminCookie = newLogin.headers.get('set-cookie').split(';')[0];

    // 12. Cloud status & Full Backup / Restore (merge + replace)
    const cloudRes = await fetch(`${app.baseUrl}/api/admin/cloud-status`, {
      headers: { Cookie: updatedAdminCookie }
    });
    assert.equal(cloudRes.status, 200);
    assert.equal((await cloudRes.json()).mode, 'server');

    const backupRes = await fetch(`${app.baseUrl}/api/admin/backup`, {
      headers: { Cookie: updatedAdminCookie }
    });
    assert.equal(backupRes.status, 200);
    const backup = await backupRes.json();
    assert.equal(backup.format, 'gcctbc-typing-backup-v1');
    assert.ok(backup.passages.length >= 2);
    assert.ok(backup.students.some((s) => s.studentId === 'SUMIT202'));

    // Merge restore same backup adds 0 duplicate passages
    const mergeSameRes = await fetch(`${app.baseUrl}/api/admin/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: updatedAdminCookie },
      body: JSON.stringify({ mode: 'merge', backup })
    });
    assert.equal(mergeSameRes.status, 200);
    assert.equal((await mergeSameRes.json()).counts.passages, 0);

    // Add a temporary extra passage then Replace-restore original backup
    await fetch(`${app.baseUrl}/api/admin/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: updatedAdminCookie },
      body: JSON.stringify({
        title: 'Temp Passage Before Restore',
        language: 'eng',
        speed: 40,
        content: 'Temporary content that replace restore should remove.',
        isActive: true
      })
    });

    const replaceRes = await fetch(`${app.baseUrl}/api/admin/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: updatedAdminCookie },
      body: JSON.stringify({ mode: 'replace', backup })
    });
    assert.equal(replaceRes.status, 200);
    const replaceData = await replaceRes.json();
    assert.equal(replaceData.counts.passages, backup.passages.length);

    const afterPassagesRes = await fetch(`${app.baseUrl}/api/admin/passages`, {
      headers: { Cookie: updatedAdminCookie }
    });
    const afterPassages = (await afterPassagesRes.json()).passages;
    assert.ok(!afterPassages.some((p) => p.title === 'Temp Passage Before Restore'));
  } finally {
    await app.close();
  }
});

test('Uploaded speed passages persist across server/PC restarts and auto-backup recovery', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'gcctbc-persist-'));
  const dbFile = path.join(tmpRoot, 'typing.db');
  try {
    // Run 1: upload passage and shut down server (simulating PC / server restart)
    const run1 = await startTestServer(dbFile);
    const login1 = await fetch(`${run1.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const cookie1 = login1.headers.get('set-cookie').split(';')[0];

    const addRes = await fetch(`${run1.baseUrl}/api/admin/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({
        title: 'Permanent Exam Passage 2026',
        language: 'eng',
        speed: 40,
        content: 'Uploaded passages remain safely saved after PC and server restarts.',
        isActive: true
      })
    });
    assert.equal(addRes.status, 201);
    await run1.close();

    // Run 2: restart server with same DB path and confirm passage is preserved
    const run2 = await startTestServer(dbFile);
    const login2 = await fetch(`${run2.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const cookie2 = login2.headers.get('set-cookie').split(';')[0];
    const list2 = await (await fetch(`${run2.baseUrl}/api/admin/passages`, { headers: { Cookie: cookie2 } })).json();
    assert.ok(list2.passages.some((p) => p.title === 'Permanent Exam Passage 2026'));
    await run2.close();

    // Run 3: remove typing.db files leaving auto-backup.json, verify auto-recovery on startup
    const autoBak = path.join(tmpRoot, 'auto-backup.json');
    assert.ok(fs.existsSync(autoBak));
    for (const f of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }

    const run3 = await startTestServer(dbFile);
    const login3 = await fetch(`${run3.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const cookie3 = login3.headers.get('set-cookie').split(';')[0];
    const list3 = await (await fetch(`${run3.baseUrl}/api/admin/passages`, { headers: { Cookie: cookie3 } })).json();
    assert.ok(list3.passages.some((p) => p.title === 'Permanent Exam Passage 2026'));
    await run3.close();
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Student optional photo, 5-installment fees, auto receipt generation & class notifications', async () => {
  const app = await startTestServer();
  try {
    const loginRes = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 1. Create class notifications (ALL + SAMARTH + SUMIT)
    const nAll = await fetch(`${app.baseUrl}/api/admin/notifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ instituteId: 'ALL', title: 'Exam Schedule', message: 'GCC-TBC exam forms open!' })
    });
    assert.equal(nAll.status, 201);

    const nSumitOnly = await fetch(`${app.baseUrl}/api/admin/notifications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ instituteId: 'SUMIT', title: 'Sumit Batch', message: 'Only for Sumit students' })
    });
    assert.equal(nSumitOnly.status, 201);

    // 2. Create Samarth student WITHOUT photo (optional) and 5000 total fees, 1000 initial paid
    const createRes = await fetch(`${app.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        instituteId: 'SAMARTH',
        studentId: 'SAMFEE01',
        fullName: 'Kiran Deshmukh',
        password: 'pass123',
        subjects: ['eng-30'],
        totalFees: 5000,
        initialPaidAmount: 1000,
        initialPaymentMode: 'Cash'
      })
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).student;
    assert.equal(created.photoData, '');
    assert.equal(created.fees.totalFees, 5000);
    assert.equal(created.fees.paidFees, 1000);
    assert.equal(created.fees.remainingFees, 4000);
    assert.equal(created.fees.feeStatus, 'PENDING');
    assert.equal(created.fees.receiptNumber, '');

    // 3. Student login sees pending fees + ONLY matching notifications (ALL, not SUMIT)
    const stuLogin1 = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SAMFEE01', password: 'pass123' })
    });
    assert.equal(stuLogin1.status, 200);
    const stuData1 = (await stuLogin1.json()).student;
    assert.equal(stuData1.fees.remainingFees, 4000);
    assert.equal(stuData1.fees.feeStatus, 'PENDING');
    assert.ok(stuData1.notifications.some((n) => n.title === 'Exam Schedule'));
    assert.ok(!stuData1.notifications.some((n) => n.title === 'Sumit Batch'));

    // 4. Add installments #2..#4, verify 6th installment rejected cleanly
    for (const amt of [1000, 1000, 1000]) {
      const r = await fetch(`${app.baseUrl}/api/admin/students/${created.id}/installments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ amount: amt, paymentMode: 'UPI / Online' })
      });
      assert.equal(r.status, 201);
    }

    // Overpayment check (> remaining 1000)
    const overPay = await fetch(`${app.baseUrl}/api/admin/students/${created.id}/installments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ amount: 1500, paymentMode: 'Cash' })
    });
    assert.equal(overPay.status, 400);

    // Installment #5 completes fees and auto-generates institute receipt number
    const inst5Res = await fetch(`${app.baseUrl}/api/admin/students/${created.id}/installments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ amount: 1000, paymentMode: 'Cash', note: 'Final payment' })
    });
    assert.equal(inst5Res.status, 201);
    const paidStu = (await inst5Res.json()).student;
    assert.equal(paidStu.fees.paidFees, 5000);
    assert.equal(paidStu.fees.remainingFees, 0);
    assert.equal(paidStu.fees.installmentCount, 5);
    assert.equal(paidStu.fees.feeStatus, 'PAID');
    assert.match(paidStu.fees.receiptNumber, /^SAMARTH-\d{4}$/);

    // 6th installment blocked (max 5)
    const inst6Res = await fetch(`${app.baseUrl}/api/admin/students/${created.id}/installments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ amount: 100 })
    });
    assert.equal(inst6Res.status, 400);

    // Optional student photo update also persists
    const photoUpdate = await fetch(`${app.baseUrl}/api/admin/students/${created.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ photoData: 'data:image/jpeg;base64,TESTPHOTO' })
    });
    assert.equal(photoUpdate.status, 200);
    assert.equal((await photoUpdate.json()).student.photoData, 'data:image/jpeg;base64,TESTPHOTO');

    // Logout first session (Single PC Login Restriction), then re-login confirms receipt & photo appear on Student portal too
    const stu1Cookie = stuLogin1.headers.get('set-cookie').split(';')[0];
    await fetch(`${app.baseUrl}/api/student/logout`, { method: 'POST', headers: { Cookie: stu1Cookie } });
    const stuLogin2 = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SAMFEE01', password: 'pass123' })
    });
    const stuData2 = (await stuLogin2.json()).student;
    assert.equal(stuData2.photoData, 'data:image/jpeg;base64,TESTPHOTO');
    assert.equal(stuData2.fees.feeStatus, 'PAID');
    assert.equal(stuData2.fees.receiptNumber, paidStu.fees.receiptNumber);

    // Delete 5th installment reverts student to PENDING and clears receipt
    const lastInstId = paidStu.fees.installments[4].id;
    const delInst = await fetch(`${app.baseUrl}/api/admin/installments/${lastInstId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    });
    assert.equal(delInst.status, 200);
    const reverted = (await delInst.json()).student;
    assert.equal(reverted.fees.feeStatus, 'PENDING');
    assert.equal(reverted.fees.remainingFees, 1000);
    assert.equal(reverted.fees.receiptNumber, '');
  } finally {
    await app.close();
  }
});

test('Bulk create students from Excel (.xlsx and .csv) with fees, subjects, and duplicate handling', async () => {
  // 1. Round-trip .xlsx workbook generation & parsing
  const xlsxBytes = buildSampleXlsxUint8Array();
  const parsedXlsxRows = await parseExcelBufferToRows(xlsxBytes.buffer, 'students.xlsx');
  const mappedXlsx = mapExcelRowsToStudents(parsedXlsxRows);
  assert.equal(mappedXlsx.length, 2);
  assert.equal(mappedXlsx[0].studentId, 'SAMARTH201');
  assert.deepEqual(mappedXlsx[0].subjects, ['eng-30', 'mar-30']);
  assert.equal(mappedXlsx[0].dailyAccessMinutes, 120);
  assert.equal(mappedXlsx[0].totalFees, 4000);
  assert.equal(mappedXlsx[0].initialPaidAmount, 1500);
  assert.equal(mappedXlsx[0].backspaceAllowed, true);
  assert.equal(mappedXlsx[0].isHandicap, false);
  assert.equal(mappedXlsx[0].practiceMinutes, 7);
  assert.equal(mappedXlsx[1].studentId, 'SUMIT201');
  assert.equal(mappedXlsx[1].dailyAccessMinutes, 0);
  assert.equal(mappedXlsx[1].backspaceAllowed, false);
  assert.equal(mappedXlsx[1].isHandicap, true);
  assert.equal(mappedXlsx[1].practiceMinutes, 10);

  // 2. Parse CSV with flexible headings
  const csvBytes = new TextEncoder().encode(buildSampleCsvText());
  const parsedCsvRows = await parseExcelBufferToRows(csvBytes.buffer, 'students.csv');
  const mappedCsv = mapExcelRowsToStudents(parsedCsvRows);
  assert.equal(mappedCsv.length, 2);

  // 3. Import via POST /api/admin/students/bulk
  const app = await startTestServer();
  try {
    const loginRes = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = loginRes.headers.get('set-cookie').split(';')[0];

    const bulkRes = await fetch(`${app.baseUrl}/api/admin/students/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ students: mappedXlsx, mode: 'skip' })
    });
    assert.equal(bulkRes.status, 201);
    const bulkJson = await bulkRes.json();
    assert.equal(bulkJson.inserted, 2);
    assert.equal(bulkJson.skipped, 0);

    // Re-import in skip mode skips existing
    const skipRes = await fetch(`${app.baseUrl}/api/admin/students/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ students: mappedXlsx, mode: 'skip' })
    });
    assert.equal((await skipRes.json()).skipped, 2);

    // Update mode updates existing student details
    const modified = mappedXlsx.map((s) => (s.studentId === 'SAMARTH201' ? { ...s, fullName: 'Aarav Updated' } : s));
    const updRes = await fetch(`${app.baseUrl}/api/admin/students/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ students: modified, mode: 'update' })
    });
    assert.equal((await updRes.json()).updated, 2);

    // Both students can log in immediately; SUMIT201 paid in full gets automatic receipt!
    const loginSumit = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'SUMIT201', password: 'pass5678' })
    });
    assert.equal(loginSumit.status, 200);
    const sumitStu = (await loginSumit.json()).student;
    assert.equal(sumitStu.fees.feeStatus, 'PAID');
    assert.match(sumitStu.fees.receiptNumber, /^SUMIT-\d{4}$/);

    // Verify 50/150-passage packs are seeded across English 30/40/50/60, Marathi 30/40, and Hindi 30/40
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
      const pRes = await fetch(`${app.baseUrl}/api/admin/passages?language=${check.language}&speed=${check.speed}`, {
        headers: { Cookie: adminCookie }
      });
      const matching = (await pRes.json()).passages.filter((p) => p.wordCount === check.words);
      assert.ok(matching.length >= check.min, `Expected >= ${check.min} ${check.language}-${check.speed} ${check.words}w passages, got ${matching.length}`);
    }
    const hin30Res = await fetch(`${app.baseUrl}/api/admin/passages?language=hin&speed=30`, {
      headers: { Cookie: adminCookie }
    });
    const hin30Adv = (await hin30Res.json()).passages.filter((p) => p.wordCount >= 160 && p.wordCount <= 180);
    assert.ok(hin30Adv.length >= 200, `Expected >= 200 hin-30 160-180w passages, got ${hin30Adv.length}`);
    const hin40Res = await fetch(`${app.baseUrl}/api/admin/passages?language=hin&speed=40`, {
      headers: { Cookie: adminCookie }
    });
    const hin40Adv = (await hin40Res.json()).passages.filter((p) => p.wordCount >= 180 && p.wordCount <= 200);
    assert.ok(hin40Adv.length >= 250, `Expected >= 250 hin-40 180-200w passages, got ${hin40Adv.length}`);
    const eng30Res = await fetch(`${app.baseUrl}/api/admin/passages?language=eng&speed=30`, {
      headers: { Cookie: adminCookie }
    });
    const eng30ShortAdv = (await eng30Res.json()).passages.filter((p) => p.wordCount >= 150 && p.wordCount <= 170);
    assert.ok(eng30ShortAdv.length >= 50, `Expected >= 50 eng-30 150-170w passages, got ${eng30ShortAdv.length}`);
  } finally {
    await app.close();
  }
});

test('Automatic student attendance tracking records login, heartbeat usage, logout, multiple daily sessions, filters & backup/restore', async () => {
  const app = await startTestServer();
  try {
    const adminLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    // Session 1: login -> ping (30s) -> logout
    const login1 = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SAMARTH101', password: '123456' })
    });
    assert.equal(login1.status, 200);
    const cookie1 = login1.headers.get('set-cookie').split(';')[0];

    const ping1 = await fetch(`${app.baseUrl}/api/student/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie1 },
      body: JSON.stringify({ deltaSeconds: 30 })
    });
    assert.equal(ping1.status, 200);

    const logout1 = await fetch(`${app.baseUrl}/api/student/logout`, {
      method: 'POST',
      headers: { Cookie: cookie1 }
    });
    assert.equal(logout1.status, 200);

    // Session 2 on same day stays ACTIVE
    const login2 = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SAMARTH101', password: '123456' })
    });
    assert.equal(login2.status, 200);

    const attRes = await fetch(`${app.baseUrl}/api/admin/attendance?studentId=SAMARTH101`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(attRes.status, 200);
    const att = await attRes.json();
    assert.equal(att.records.length, 2);
    assert.equal(att.summary.totalSessions, 2);
    assert.equal(att.summary.uniqueStudents, 1);
    assert.equal(att.summary.activeNow, 1);
    assert.ok(att.records.some((r) => r.status === 'LOGGED_OUT' && r.logoutAt && r.durationSeconds >= 30));
    assert.ok(att.records.some((r) => r.status === 'ACTIVE' && !r.logoutAt));

    // Backup & Restore preserves attendance logs
    const backup = await (await fetch(`${app.baseUrl}/api/admin/backup`, { headers: { Cookie: adminCookie } })).json();
    assert.ok(Array.isArray(backup.attendanceLogs) && backup.attendanceLogs.length === 2);
    const restore = await fetch(`${app.baseUrl}/api/admin/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ mode: 'replace', backup })
    });
    assert.equal(restore.status, 200);
    const afterRestore = await (await fetch(`${app.baseUrl}/api/admin/attendance`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(afterRestore.records.length, 2);
  } finally {
    await app.close();
  }
});

test('Admin Student Results search, filter, single delete, bulk delete & security enforcement', async () => {
  const app = await startTestServer();
  try {
    const adminLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    // Create students in SAMARTH and SUMIT with distinct subjects
    const s1Res = await fetch(`${app.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        instituteId: 'SAMARTH',
        studentId: 'DELTEST1',
        fullName: 'Asha Kulkarni',
        password: 'pass123',
        subjects: ['eng-30', 'mar-30']
      })
    });
    assert.equal(s1Res.status, 201);

    const s2Res = await fetch(`${app.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        instituteId: 'SUMIT',
        studentId: 'DELTEST2',
        fullName: 'Rohan Pawar',
        password: 'pass123',
        subjects: ['eng-40']
      })
    });
    assert.equal(s2Res.status, 201);

    const stu1Login = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'DELTEST1', password: 'pass123' })
    });
    const stu1Cookie = stu1Login.headers.get('set-cookie').split(';')[0];

    const stu2Login = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SUMIT', studentId: 'DELTEST2', password: 'pass123' })
    });
    const stu2Cookie = stu2Login.headers.get('set-cookie').split(';')[0];

    // Grab one passage per language/speed and submit 4 attempts
    const pEng30 = (await (await fetch(`${app.baseUrl}/api/passages?language=eng&speed=30`, { headers: { Cookie: stu1Cookie } })).json()).passages[0];
    const pMar30 = (await (await fetch(`${app.baseUrl}/api/passages?language=mar&speed=30`, { headers: { Cookie: stu1Cookie } })).json()).passages[0];
    const pEng40 = (await (await fetch(`${app.baseUrl}/api/passages?language=eng&speed=40`, { headers: { Cookie: stu2Cookie } })).json()).passages[0];

    const submit = async (cookie, passage, elapsedSeconds = 120) => {
      const r = await fetch(`${app.baseUrl}/api/attempts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ passageId: passage.id, typedText: passage.content, elapsedSeconds, timed: false })
      });
      assert.equal(r.status, 201);
      return (await r.json()).attemptId;
    };

    const a1 = await submit(stu1Cookie, pEng30);
    const a2 = await submit(stu1Cookie, pEng30);
    const a3 = await submit(stu1Cookie, pMar30);
    const a4 = await submit(stu2Cookie, pEng40);

    // Security: unauthenticated & student-only requests must get 401
    assert.equal((await fetch(`${app.baseUrl}/api/admin/attempts/${a1}`, { method: 'DELETE' })).status, 401);
    assert.equal(
      (await fetch(`${app.baseUrl}/api/admin/attempts/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [a1, a2] })
      })).status,
      401
    );
    assert.equal((await fetch(`${app.baseUrl}/api/admin/attempts/${a1}`, { method: 'DELETE', headers: { Cookie: stu1Cookie } })).status, 401);
    assert.equal(
      (await fetch(`${app.baseUrl}/api/admin/attempts/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: stu1Cookie },
        body: JSON.stringify({ ids: [a1, a2] })
      })).status,
      401
    );

    // Search & filter checks
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const allRes = await (await fetch(`${app.baseUrl}/api/admin/attempts`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(allRes.attempts.length, 4);

    const byName = await (await fetch(`${app.baseUrl}/api/admin/attempts?q=rohan`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byName.attempts.length, 1);
    assert.equal(byName.attempts[0].id, a4);

    const bySid = await (await fetch(`${app.baseUrl}/api/admin/attempts?q=DELTEST1`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(bySid.attempts.length, 3);

    const byPassageId = await (await fetch(`${app.baseUrl}/api/admin/attempts?passageId=${pMar30.id}`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byPassageId.attempts.length, 1);
    assert.equal(byPassageId.attempts[0].id, a3);
    assert.equal(byPassageId.attempts[0].passageId, pMar30.id);

    const byPassageIdQ = await (await fetch(`${app.baseUrl}/api/admin/attempts?q=%23${pEng40.id}`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byPassageIdQ.attempts.length, 1);
    assert.equal(byPassageIdQ.attempts[0].id, a4);

    const byInst = await (await fetch(`${app.baseUrl}/api/admin/attempts?instituteId=SUMIT`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byInst.attempts.length, 1);

    const byLangSpeed = await (await fetch(`${app.baseUrl}/api/admin/attempts?language=mar&speed=30`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byLangSpeed.attempts.length, 1);
    assert.equal(byLangSpeed.attempts[0].id, a3);

    const byToday = await (await fetch(`${app.baseUrl}/api/admin/attempts?fromDate=${todayIst}&toDate=${todayIst}`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byToday.attempts.length, 4);

    const byPast = await (await fetch(`${app.baseUrl}/api/admin/attempts?fromDate=2020-01-01&toDate=2020-01-02`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(byPast.attempts.length, 0);

    // Single delete returns 200 once and 404 on repeat
    const del1 = await fetch(`${app.baseUrl}/api/admin/attempts/${a1}`, { method: 'DELETE', headers: { Cookie: adminCookie } });
    assert.equal(del1.status, 200);
    assert.equal((await del1.json()).deletedCount, 1);

    const del1Again = await fetch(`${app.baseUrl}/api/admin/attempts/${a1}`, { method: 'DELETE', headers: { Cookie: adminCookie } });
    assert.equal(del1Again.status, 404);

    // Bulk delete rejects empty / invalid IDs with 400
    const badBulk = await fetch(`${app.baseUrl}/api/admin/attempts/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ ids: ['bad', -1, 0] })
    });
    assert.equal(badBulk.status, 400);

    // Bulk delete removes only selected results (a2, a3), keeping other student's result (a4) intact
    const bulkDel = await fetch(`${app.baseUrl}/api/admin/attempts/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ ids: [a2, a3, a2] })
    });
    assert.equal(bulkDel.status, 200);
    assert.equal((await bulkDel.json()).deletedCount, 2);

    const remaining = await (await fetch(`${app.baseUrl}/api/admin/attempts`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(remaining.attempts.length, 1);
    assert.equal(remaining.attempts[0].id, a4);
    assert.equal(remaining.attempts[0].studentId, 'DELTEST2');
  } finally {
    await app.close();
  }
});

test('Admin Speed Passages group-wise counts (all 8 groups), auto-update on add/delete, and multi-filters', async () => {
  const app = await startTestServer();
  try {
    const adminLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    const initial = await (await fetch(`${app.baseUrl}/api/admin/passages`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(initial.groupCounts.length, 8);
    assert.deepEqual(
      initial.groupCounts.map((g) => g.key),
      ['eng-30', 'eng-40', 'eng-50', 'eng-60', 'mar-30', 'mar-40', 'hin-30', 'hin-40']
    );
    const sumCounts = initial.groupCounts.reduce((acc, g) => acc + g.count, 0);
    assert.equal(sumCounts, initial.totalCount);
    assert.equal(initial.filteredCount, initial.totalCount);

    const eng40Before = initial.groupCounts.find((g) => g.key === 'eng-40').count;

    // Add a unique passage in eng-40 -> count auto-increases by 1
    const addRes = await fetch(`${app.baseUrl}/api/admin/passages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: 'GroupCountProbe2027',
        language: 'eng',
        speed: 40,
        content: 'Testing automatic group-wise passage count and structured filters in admin panel.',
        isActive: true
      })
    });
    assert.equal(addRes.status, 201);
    const createdId = (await addRes.json()).passage.id;

    // Filter by group + search query -> filteredCount is 1, while groupCounts reflect all 8 groups
    const byGroupAndQ = await (
      await fetch(`${app.baseUrl}/api/admin/passages?group=eng-40&q=GroupCountProbe2027`, {
        headers: { Cookie: adminCookie }
      })
    ).json();
    assert.equal(byGroupAndQ.filteredCount, 1);
    assert.equal(byGroupAndQ.passages[0].id, createdId);
    assert.equal(byGroupAndQ.totalCount, initial.totalCount + 1);
    assert.equal(byGroupAndQ.groupCounts.find((g) => g.key === 'eng-40').count, eng40Before + 1);

    // Language-only & Speed-only filters
    const byLangMar = await (await fetch(`${app.baseUrl}/api/admin/passages?language=mar`, { headers: { Cookie: adminCookie } })).json();
    const expectedMar =
      byGroupAndQ.groupCounts.find((g) => g.key === 'mar-30').count +
      byGroupAndQ.groupCounts.find((g) => g.key === 'mar-40').count;
    assert.equal(byLangMar.filteredCount, expectedMar);

    const bySpeed60 = await (await fetch(`${app.baseUrl}/api/admin/passages?speed=60`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(bySpeed60.filteredCount, byGroupAndQ.groupCounts.find((g) => g.key === 'eng-60').count);

    // Date filter (IST today matches newly added passage; past date returns 0)
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const byToday = await (
      await fetch(`${app.baseUrl}/api/admin/passages?q=GroupCountProbe2027&fromDate=${todayIst}&toDate=${todayIst}`, {
        headers: { Cookie: adminCookie }
      })
    ).json();
    assert.equal(byToday.filteredCount, 1);

    const byPast = await (
      await fetch(`${app.baseUrl}/api/admin/passages?fromDate=2020-01-01&toDate=2020-01-02`, {
        headers: { Cookie: adminCookie }
      })
    ).json();
    assert.equal(byPast.filteredCount, 0);

    // Conflicting filters intersect cleanly -> 0
    const conflict = await (
      await fetch(`${app.baseUrl}/api/admin/passages?group=eng-40&language=hin`, {
        headers: { Cookie: adminCookie }
      })
    ).json();
    assert.equal(conflict.filteredCount, 0);

    // Delete added passage -> count auto-decrements back
    const delRes = await fetch(`${app.baseUrl}/api/admin/passages/${createdId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    });
    assert.equal(delRes.status, 200);

    const afterDel = await (await fetch(`${app.baseUrl}/api/admin/passages`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(afterDel.totalCount, initial.totalCount);
    assert.equal(afterDel.groupCounts.find((g) => g.key === 'eng-40').count, eng40Before);
  } finally {
    await app.close();
  }
});

test('evaluatePassage enforces mandatory Tab key and Space marking rules (max 1 mark per paragraph)', () => {
  const q = '\tFirst paragraph begins here.\n\tSecond paragraph continues.\n\tThird paragraph concludes.';

  // 1. All paragraphs start with exactly one Tab key -> 0 extra deduction
  const ok = evaluatePassage(q, q, 40, 1, 60);
  assert.equal(ok.tabSpaceMistakes, 0);
  assert.equal(ok.wordMistakes, 0);
  assert.equal(ok.mistakes, 0);
  assert.equal(ok.marks, 40);
  assert.equal(ok.paragraphTabChecks.length, 3);
  assert.ok(ok.paragraphTabChecks.every((c) => c.valid && c.penalty === 0));
  assert.ok(ok.diffHtml.startsWith('\t'), 'diffHtml should preserve leading paragraph Tab on Para 1');
  assert.ok(ok.diffHtml.includes('\n\tSecond paragraph'), 'diffHtml should preserve paragraph Tab on Para 2');
  assert.ok(ok.diffHtml.includes('\n\tThird paragraph'), 'diffHtml should preserve paragraph Tab on Para 3');

  // 2. Missing Tab key on paragraph 2 only -> 1 mark deducted
  const missP2 = evaluatePassage(
    q,
    '\tFirst paragraph begins here.\nSecond paragraph continues.\n\tThird paragraph concludes.',
    40,
    1,
    60
  );
  assert.equal(missP2.tabSpaceMistakes, 1);
  assert.equal(missP2.marks, 39);
  assert.equal(missP2.paragraphTabChecks[1].penalty, 1);
  assert.match(missP2.diffHtml, /Para 2: Missing Tab Key \(-1\)/);

  // 3. Tab key + extra Space -> 1 mark deducted
  const tabSpace = evaluatePassage(
    q,
    '\t First paragraph begins here.\n\tSecond paragraph continues.\n \tThird paragraph concludes.',
    40,
    1,
    60
  );
  assert.equal(tabSpace.tabSpaceMistakes, 2);
  assert.equal(tabSpace.marks, 38);

  // 4. Multiple extra Spaces inside a paragraph (valid Tab) -> only 1 mark deducted
  const multiSpace = evaluatePassage(
    q,
    '\tFirst   paragraph   begins here.\n\tSecond paragraph continues.\n\tThird paragraph concludes.',
    40,
    1,
    60
  );
  assert.equal(multiSpace.tabSpaceMistakes, 1);
  assert.equal(multiSpace.marks, 39);

  // 5. Multiple Tab + Space errors in the SAME paragraph -> capped at MAX 1 mark per paragraph
  const combinedSamePara = evaluatePassage(
    q,
    '   First   paragraph   begins here.\n\t  Second   paragraph  continues.\nThird   paragraph   concludes.',
    40,
    1,
    60
  );
  assert.equal(combinedSamePara.tabSpaceMistakes, 3);
  assert.equal(combinedSamePara.wordMistakes, 0);
  assert.equal(combinedSamePara.marks, 37);
  assert.ok(combinedSamePara.paragraphTabChecks.every((c) => c.penalty === 1));

  // 6. All 3 paragraphs missing Tab -> 3 marks deducted (even combined with word errors)
  const missingAndWord = evaluatePassage(
    q,
    'First paragraph begins here.\nSecond paragraph continues.\nThird wrong concludes.',
    40,
    1,
    60
  );
  assert.equal(missingAndWord.tabSpaceMistakes, 3);
  assert.equal(missingAndWord.wordMistakes, 1);
  assert.equal(missingAndWord.mistakes, 4);
  assert.equal(missingAndWord.marks, 36);
});

test('Single PC Login Restriction, Force Logout, Device/IP Tracking & Daily Time Expiry Auto-Logout', async () => {
  const app = await startTestServer();
  try {
    const adminLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    // Create student with 1-minute (60s) daily limit
    const createRes = await fetch(`${app.baseUrl}/api/admin/students`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        instituteId: 'SAMARTH',
        studentId: 'SINGLEPC1',
        fullName: 'Single PC Student',
        password: 'pass123',
        subjects: ['eng-30'],
        dailyAccessMinutes: 1
      })
    });
    assert.equal(createRes.status, 201);

    // 1. Login from PC 1
    const pc1Login = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0',
        'X-Forwarded-For': '103.10.20.30'
      },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SINGLEPC1', password: 'pass123' })
    });
    assert.equal(pc1Login.status, 200);
    const pc1Cookie = pc1Login.headers.get('set-cookie').split(';')[0];

    // 2. Attempt login from PC 2 while PC 1 is active -> blocked with 409 & exact EN+HI message
    const pc2Blocked = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0',
        'X-Forwarded-For': '103.10.20.99'
      },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SINGLEPC1', password: 'pass123' })
    });
    assert.equal(pc2Blocked.status, 409);
    const pc2Json = await pc2Blocked.json();
    assert.equal(pc2Json.alreadyLoggedIn, true);
    assert.match(pc2Json.error, /Already Logged In on Another PC/);
    assert.match(pc2Json.error, /पहले से किसी दूसरे कंप्यूटर पर लॉगिन है/);

    // 3. Admin Login & Time Management tab shows active session with IP & Device details
    const sessRes = await fetch(`${app.baseUrl}/api/admin/sessions`, { headers: { Cookie: adminCookie } });
    assert.equal(sessRes.status, 200);
    const sessJson = await sessRes.json();
    const stuRow = sessJson.students.find((s) => s.studentId === 'SINGLEPC1');
    assert.ok(stuRow);
    assert.equal(stuRow.isLoggedIn, true);
    assert.equal(stuRow.dailyLoginStatus, 'LOGGED_IN');
    assert.equal(stuRow.activeSession.ipAddress, '103.10.20.30');
    assert.match(stuRow.activeSession.deviceInfo, /Windows 10\/11.*Chrome/);

    // 4. Admin Force Logout kicks PC 1 and allows PC 2 to login
    const forceRes = await fetch(`${app.baseUrl}/api/admin/sessions/force-logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ studentId: 'SINGLEPC1' })
    });
    assert.equal(forceRes.status, 200);
    assert.equal((await fetch(`${app.baseUrl}/api/student/me`, { headers: { Cookie: pc1Cookie } })).status, 401);

    const pc2Login = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '103.10.20.99' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SINGLEPC1', password: 'pass123' })
    });
    assert.equal(pc2Login.status, 200);
    const pc2Cookie = pc2Login.headers.get('set-cookie').split(';')[0];

    // 5. Daily Time Limit expiry triggers automatic logout + exact EN+HI message + blocks same-day re-login
    const ping1 = await fetch(`${app.baseUrl}/api/student/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pc2Cookie },
      body: JSON.stringify({ deltaSeconds: 45 })
    });
    assert.equal(ping1.status, 200);

    const ping2 = await fetch(`${app.baseUrl}/api/student/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: pc2Cookie },
      body: JSON.stringify({ deltaSeconds: 20 })
    });
    assert.equal(ping2.status, 403);
    const ping2Json = await ping2.json();
    assert.equal(ping2Json.dailyLimitReached, true);
    assert.match(ping2Json.error, /Your Daily Login Time Has Expired/);
    assert.match(ping2Json.error, /आज के लिए आपका निर्धारित समय पूरा हो चुका है/);

    // Session is destroyed & same-day re-login blocked
    assert.equal((await fetch(`${app.baseUrl}/api/student/me`, { headers: { Cookie: pc2Cookie } })).status, 401);
    const retryToday = await fetch(`${app.baseUrl}/api/student/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instituteId: 'SAMARTH', studentId: 'SINGLEPC1', password: 'pass123' })
    });
    assert.equal(retryToday.status, 403);
    const retryJson = await retryToday.json();
    assert.match(retryJson.error, /Your Daily Login Time Has Expired/);
    assert.match(retryJson.error, /कल ही दोबारा लॉगिन कर सकेंगे/);

    // Admin Attendance log records FORCE_LOGOUT and AUTO_CLOSED with IP/device
    const att = await (await fetch(`${app.baseUrl}/api/admin/attendance?studentId=SINGLEPC1`, { headers: { Cookie: adminCookie } })).json();
    assert.ok(att.records.some((r) => r.status === 'FORCE_LOGOUT' && r.ipAddress === '103.10.20.30'));
    assert.ok(att.records.some((r) => r.status === 'AUTO_CLOSED' && r.ipAddress === '103.10.20.99'));
  } finally {
    await app.close();
  }
});

test('Passage Management System: dynamic WPM groups CRUD, dashboard stats, Word (.docx) page-wise XML parser, validator & duplicate-safe bulk import', async () => {
  // 1. Word (.docx) XML page-wise splitter handles explicit break, pageBreakBefore, lastRenderedPageBreak & Unicode
  const sampleXml = `
    <w:document><w:body>
      <w:p><w:r><w:tab/><w:t>First English speed passage with enough words to pass automatic validation smoothly today.</w:t></w:r></w:p>
      <w:p><w:r><w:br w:type="page"/></w:r></w:p>
      <w:p><w:r><w:tab/><w:t>मराठी गती उतारा आणि हिंदी टायपिंग सराव पृष्ठ दोन साठी सुरक्षित युनिकोड मजकूर उपलब्ध आहे.</w:t></w:r></w:p>
      <w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Third page passage separated cleanly via paragraph page break before element for testing.</w:t></w:r></w:p>
      <w:p><w:r><w:br w:type="page"/></w:r></w:p>
      <w:p><w:r><w:t>   </w:t></w:r></w:p>
    </w:body></w:document>
  `;
  const pages = extractPagesFromDocxXml(sampleXml);
  assert.equal(pages.length, 4);
  assert.ok(pages[0].text.startsWith('\tFirst English'));
  assert.ok(pages[1].text.includes('मराठी गती उतारा'));
  assert.ok(pages[2].text.includes('Third page passage'));

  // 2. Validator detects OK, EMPTY, DUPLICATE, language mismatch, multi-passage & scanned PDF
  const seen = new Set();
  const dbFp = new Set([normalizeFingerprint(pages[2].text)]);
  const v1 = validateImportedPassage(pages[0], { language: 'eng', existingFingerprints: dbFp, seenInBatch: seen });
  assert.equal(v1.status, 'OK');
  assert.equal(v1.selected, true);
  assert.ok(v1.wordCount >= 12 && v1.avgWordLength > 0);

  const v2 = validateImportedPassage(pages[1], { language: 'mar', existingFingerprints: dbFp, seenInBatch: seen });
  assert.equal(v2.status, 'OK');

  const v2Mismatch = validateImportedPassage(pages[1], { language: 'eng', existingFingerprints: new Set(), seenInBatch: new Set() });
  assert.equal(v2Mismatch.status, 'ERROR');

  const v3Dup = validateImportedPassage(pages[2], { language: 'eng', existingFingerprints: dbFp, seenInBatch: seen });
  assert.equal(v3Dup.status, 'DUPLICATE');
  assert.equal(v3Dup.selected, false);

  const v4Empty = validateImportedPassage(pages[3], { language: 'eng', existingFingerprints: dbFp, seenInBatch: seen });
  assert.equal(v4Empty.status, 'EMPTY');

  const vScan = validateImportedPassage({ pageNumber: 5, text: '', isScanned: true }, { language: 'hin' });
  assert.equal(vScan.status, 'SCANNED');

  const vMulti = validateImportedPassage(
    { pageNumber: 6, text: 'Passage 1\nSome sample English text with many words inside.\nPassage 2\nAnother passage on same page.' },
    { language: 'eng' }
  );
  assert.equal(vMulti.status, 'ERROR');

  // 3. Backend dynamic groups CRUD & duplicate-safe bulk import
  const app = await startTestServer();
  try {
    const adminLogin = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'Surajnsk' })
    });
    const adminCookie = adminLogin.headers.get('set-cookie').split(';')[0];

    const gList = await (await fetch(`${app.baseUrl}/api/admin/groups`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(gList.groups.length, 8);
    assert.equal(gList.dashboardStats.totalLanguages, 3);
    assert.equal(gList.dashboardStats.totalGroups, 8);
    assert.ok(gList.dashboardStats.englishCount > 0 && gList.dashboardStats.marathiCount > 0 && gList.dashboardStats.hindiCount > 0);

    // Create custom group mar-50
    const addG = await fetch(`${app.baseUrl}/api/admin/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ language: 'mar', speed: 50, label: 'Marathi 50 Custom' })
    });
    assert.equal(addG.status, 201);
    const gid = (await addG.json()).group.id;

    // Duplicate group rejected
    assert.equal(
      (await fetch(`${app.baseUrl}/api/admin/groups`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ language: 'mar', speed: 50 })
      })).status,
      409
    );

    // Rename group
    const editG = await fetch(`${app.baseUrl}/api/admin/groups/${gid}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ label: 'Marathi 50 WPM' })
    });
    assert.equal(editG.status, 200);
    assert.equal((await editG.json()).group.label, 'Marathi 50 WPM');

    // Bulk import with duplicate skip
    const bulk1 = await fetch(`${app.baseUrl}/api/admin/passages/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        skipDuplicates: true,
        passages: [
          { title: 'Bulk Mar 50 One', language: 'mar', speed: 50, content: '\tमराठी ५० गती परीक्षा सराव उतारा क्रमांक एक अचूक युनिकोड मजकूर.' },
          { title: 'Bulk Mar 50 Dup', language: 'mar', speed: 50, content: '\tमराठी ५० गती परीक्षा सराव उतारा क्रमांक एक अचूक युनिकोड मजकूर.' }
        ]
      })
    });
    assert.equal(bulk1.status, 201);
    const b1Json = await bulk1.json();
    assert.equal(b1Json.inserted, 1);
    assert.equal(b1Json.skippedDuplicates, 1);

    // Cannot delete non-empty group
    assert.equal((await fetch(`${app.baseUrl}/api/admin/groups/${gid}`, { method: 'DELETE', headers: { Cookie: adminCookie } })).status, 400);

    // Remove passage, then delete empty group cleanly
    const pRes = await (await fetch(`${app.baseUrl}/api/admin/passages?group=mar-50`, { headers: { Cookie: adminCookie } })).json();
    assert.equal(pRes.passages.length, 1);
    await fetch(`${app.baseUrl}/api/admin/passages/${pRes.passages[0].id}`, { method: 'DELETE', headers: { Cookie: adminCookie } });
    assert.equal((await fetch(`${app.baseUrl}/api/admin/groups/${gid}`, { method: 'DELETE', headers: { Cookie: adminCookie } })).status, 200);

    // Bulk delete passages: security 401, empty 400, exact deletedCount & unselected preserved
    const addBulkTest = await (
      await fetch(`${app.baseUrl}/api/admin/passages/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({
          skipDuplicates: true,
          passages: [
            { title: 'BD One', language: 'eng', speed: 30, content: '\tBulk delete probe passage number one for verification.' },
            { title: 'BD Two', language: 'eng', speed: 30, content: '\tBulk delete probe passage number two for verification.' },
            { title: 'BD Keep', language: 'eng', speed: 30, content: '\tBulk delete keep passage number three untouched.' }
          ]
        })
      })
    ).json();
    assert.equal(addBulkTest.inserted, 3);
    const listBd = (await (await fetch(`${app.baseUrl}/api/admin/passages?q=Bulk%20delete%20`, { headers: { Cookie: adminCookie } })).json()).passages;
    const bdIds = listBd.filter((p) => p.title !== 'BD Keep').map((p) => p.id);
    assert.equal(bdIds.length, 2);

    assert.equal(
      (await fetch(`${app.baseUrl}/api/admin/passages/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: bdIds })
      })).status,
      401
    );
    assert.equal(
      (await fetch(`${app.baseUrl}/api/admin/passages/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ ids: [] })
      })).status,
      400
    );
    const bdDelRes = await fetch(`${app.baseUrl}/api/admin/passages/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ ids: [...bdIds, bdIds[0]] })
    });
    assert.equal(bdDelRes.status, 200);
    assert.equal((await bdDelRes.json()).deletedCount, 2);

    const afterBd = (await (await fetch(`${app.baseUrl}/api/admin/passages?q=Bulk%20delete%20`, { headers: { Cookie: adminCookie } })).json()).passages;
    assert.equal(afterBd.length, 1);
    assert.equal(afterBd[0].title, 'BD Keep');
  } finally {
    await app.close();
  }
});
