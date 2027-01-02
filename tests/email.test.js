import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import {
  ATTACHMENT_FILES,
  STARTER_EMAIL_QUESTIONS,
  evaluateEmail,
  isEmail40Format
} from '../src/email-data.js';

test('Email evaluator matches GCC-TBC 30 WPM video marking scheme (5 marks)', () => {
  const q = STARTER_EMAIL_QUESTIONS.find((x) => x.language === 'hin' && x.speed === 30);
  assert.ok(q);
  assert.equal(ATTACHMENT_FILES.length, 17);
  assert.ok(ATTACHMENT_FILES.includes('project.zip'));
  assert.equal(isEmail40Format(q), false);
  assert.equal(q.attachment, 'Work file.pdf');

  // Perfect 5/5 (TO=1, Subject=1, Message=1, Attachment=1, SEND=1)
  const perfect = evaluateEmail(q, {
    toEmail: q.toEmail,
    subject: q.subject,
    message: q.message,
    attachment: q.attachment
  });
  assert.equal(perfect.totalMarks, 5);
  assert.equal(perfect.marks, 5);
  assert.equal(perfect.breakdown.send.marks, 1);
  assert.equal(perfect.mistakes, 0);
  assert.equal(perfect.resultLabel, 'PASS');

  // 1 char mistake in TO => 0 mark for TO (4/5 total)
  const badTo = evaluateEmail(q, {
    toEmail: 'karale@typingexam.co',
    subject: q.subject,
    message: q.message,
    attachment: q.attachment
  });
  assert.equal(badTo.breakdown.to.marks, 0);
  assert.equal(badTo.marks, 4);

  // 2 word mistakes in Message => 0/1 for Message (4/5 total, exact Hindi 30 video result!)
  const twoMsgMistakes = evaluateEmail(q, {
    toEmail: q.toEmail,
    subject: q.subject,
    message: q.message.replace('धन्यवाद।', 'धन्वाद।').replace('खरीदेंगे।', 'खरिदेंगे।'),
    attachment: q.attachment
  });
  assert.equal(twoMsgMistakes.breakdown.message.mistakes, 2);
  assert.equal(twoMsgMistakes.breakdown.message.marks, 0);
  assert.equal(twoMsgMistakes.marks, 4);
  assert.equal(twoMsgMistakes.resultLabel, 'PASS');
  assert.match(twoMsgMistakes.breakdown.message.diffHtml, /em-diff-del/);
  assert.match(twoMsgMistakes.breakdown.message.diffHtml, /em-diff-ins/);

  // Wrong attachment => 0 mark for attachment (4/5)
  const badAtt = evaluateEmail(q, {
    toEmail: q.toEmail,
    subject: q.subject,
    message: q.message,
    attachment: 'Demo.png'
  });
  assert.equal(badAtt.breakdown.attachment.marks, 0);
  assert.equal(badAtt.marks, 4);

  // Blank answer without SEND confirm => 0/5 FAIL
  const blank = evaluateEmail(
    q,
    { toEmail: '', subject: '', message: '', attachment: '' },
    { sendConfirmed: false }
  );
  assert.equal(blank.marks, 0);
  assert.equal(blank.resultLabel, 'FAIL');
});

test('Email evaluator matches GCC-TBC 40 WPM video marking scheme (CC, BCC, 2 Attachments, 5 marks)', () => {
  const q = STARTER_EMAIL_QUESTIONS.find((x) => x.language === 'mar' && x.speed === 40 && x.subject.includes('ट्रॅक्टर'));
  assert.ok(q, 'Marathi 40 Tractor & Trolley video question should exist');
  assert.equal(isEmail40Format(q), true);
  assert.equal(q.ccEmail, 'arunpaper@cc.in');
  assert.equal(q.bccEmail, 'dpali@itwizz.in');
  assert.equal(q.attachment, 'Invitation Card.pdf');
  assert.equal(q.attachment2, 'Delivery.xls');

  const perfect = evaluateEmail(q, {
    toEmail: q.toEmail,
    ccEmail: q.ccEmail,
    bccEmail: q.bccEmail,
    subject: q.subject,
    message: q.message,
    attachment: q.attachment,
    attachment2: q.attachment2
  });
  assert.equal(perfect.totalMarks, 5);
  assert.equal(perfect.marks, 5);
  assert.equal(perfect.breakdown.to.marks, 0.5);
  assert.equal(perfect.breakdown.cc.marks, 0.5);
  assert.equal(perfect.breakdown.bcc.marks, 0.5);
  assert.equal(perfect.breakdown.subject.marks, 0.5);
  assert.equal(perfect.breakdown.message.marks, 1);
  assert.equal(perfect.breakdown.attachment.marks, 0.5);
  assert.equal(perfect.breakdown.attachment2.marks, 0.5);
  assert.equal(perfect.breakdown.send.marks, 1);
  assert.equal(perfect.resultLabel, 'PASS');

  // Missing CC + wrong Attachment 2 + 1 message mistake => deduct 0.5 + 0.5 + 0.5 = 1.5 => 3.5/5 PASS
  const partial = evaluateEmail(q, {
    toEmail: q.toEmail,
    ccEmail: '',
    bccEmail: q.bccEmail,
    subject: q.subject,
    message: q.message.replace('सहकार्य', 'सहकार'),
    attachment: q.attachment,
    attachment2: 'Demo.png'
  });
  assert.equal(partial.breakdown.cc.marks, 0);
  assert.equal(partial.breakdown.attachment2.marks, 0);
  assert.equal(partial.breakdown.message.marks, 0.5);
  assert.equal(partial.marks, 3.5);
  assert.equal(partial.resultLabel, 'PASS');
});

test('Email Practice HTML route, shared JS module, and 30/40 API endpoints work end-to-end', async () => {
  const { server, db } = createApp({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    // HTML page
    const pageRes = await fetch(`${baseUrl}/email`);
    assert.equal(pageRes.status, 200);
    const html = await pageRes.text();
    assert.match(html, /EMAIL PRACTICE/);
    assert.match(html, /emAttachModal/);
    assert.match(html, /emACc/);
    assert.match(html, /emABcc/);
    assert.match(html, /emAAttachment2/);

    // Shared browser module
    const modRes = await fetch(`${baseUrl}/js/email-data.js`);
    assert.equal(modRes.status, 200);

    // Fetch Hindi 30 questions
    const list30Res = await fetch(`${baseUrl}/api/emails?language=hin&speed=30`);
    assert.equal(list30Res.status, 200);
    const list30 = await list30Res.json();
    assert.ok(list30.questions.length >= 5);

    // Fetch Marathi 40 questions (must include CC, BCC, attachment2)
    const list40Res = await fetch(`${baseUrl}/api/emails?language=mar&speed=40`);
    assert.equal(list40Res.status, 200);
    const list40 = await list40Res.json();
    assert.ok(list40.questions.length >= 4);
    const m40 = list40.questions[0];
    assert.ok(m40.ccEmail && m40.bccEmail && m40.attachment && m40.attachment2);

    // Submit exact 40 WPM answer
    const subRes = await fetch(`${baseUrl}/api/emails/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        questionId: m40.id,
        toEmail: m40.toEmail,
        ccEmail: m40.ccEmail,
        bccEmail: m40.bccEmail,
        subject: m40.subject,
        message: m40.message,
        attachment: m40.attachment,
        attachment2: m40.attachment2,
        sendConfirmed: true
      })
    });
    assert.equal(subRes.status, 200);
    const subData = await subRes.json();
    assert.equal(subData.ok, true);
    assert.equal(subData.evaluation.marks, 5);
    assert.equal(subData.evaluation.mode, '40');
    assert.equal(subData.evaluation.resultLabel, 'PASS');
  } finally {
    await new Promise((resolve) => server.close(() => { db.close(); resolve(); }));
  }
});
