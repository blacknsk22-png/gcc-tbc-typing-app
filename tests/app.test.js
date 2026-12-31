import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { evaluatePassage } from '../src/diff.js';
import { typeRemingtonString, typeCdacIsmString } from '../public/js/remington.js';

async function startTestServer() {
  const { server, db } = createApp({ dbPath: ':memory:' });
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
  assert.equal(typeCdacIsmString('fd'), 'कि');
  assert.equal(typeCdacIsmString('fopkj'), 'विचार');
  assert.equal(typeCdacIsmString('[jk'), 'खरा');
  assert.equal(typeCdacIsmString('eGk'), 'मळा');
  assert.equal(typeCdacIsmString('vA'), 'ऑ');
  assert.equal(typeCdacIsmString('vW'), 'ॲ');
  assert.equal(typeCdacIsmString('~'), 'द्य');
  assert.equal(typeCdacIsmString('-'), 'ञ');
  assert.equal(typeCdacIsmString('f.'), 'णि');
  assert.equal(typeCdacIsmString('f/'), 'धि');
  assert.equal(typeCdacIsmString('f?'), 'घि');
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
      assert.match(html, /Sumit &amp; Samarth|Sumit & Samarth/);
    }
  } finally {
    await app.close();
  }
});

test('Admin authentication, passage CRUD, bulk import, and practice attempt flow', async () => {
  const app = await startTestServer();
  try {
    // 1. Starter passages exist
    const listRes = await fetch(`${app.baseUrl}/api/passages`);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.ok(listData.passages.length >= 10);

    // 2. Protected admin route rejects unauthenticated access
    const unauth = await fetch(`${app.baseUrl}/api/admin/passages`);
    assert.equal(unauth.status, 401);

    // 3. Login with default admin credentials
    const loginRes = await fetch(`${app.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    // 4. Add a new custom passage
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

    // 7. Submit a student practice attempt for the newly created passage
    const attemptRes = await fetch(`${app.baseUrl}/api/attempts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        passageId: created.id,
        typedText: 'Nashik is famous for its pleasant climate and dedicated typing institutes.',
        timed: 'yes',
        elapsedSeconds: 30,
        studentName: 'Suraj Student'
      })
    });
    assert.equal(attemptRes.status, 201);
    const attemptData = await attemptRes.json();
    assert.equal(attemptData.evaluation.marks, 40);
    assert.equal(attemptData.evaluation.resultLabel, 'PASS');

    // 8. Fetch saved result
    const getAttemptRes = await fetch(`${app.baseUrl}/api/attempts/${attemptData.attemptId}`);
    assert.equal(getAttemptRes.status, 200);
    const fetchedAttempt = await getAttemptRes.json();
    assert.equal(fetchedAttempt.attempt.studentName, 'Suraj Student');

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

    // Admin remains accessible to turn portal back ON
    const onRes = await fetch(`${app.baseUrl}/api/admin/portal-status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ online: true })
    });
    assert.equal(onRes.status, 200);
    assert.equal((await onRes.json()).online, true);
  } finally {
    await app.close();
  }
});
