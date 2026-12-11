import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'school-test-'));
process.env.DATA_DIR = tmp;
process.env.BASE_URL = 'https://school.example';
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test';
process.env.ADMIN_PASSWORD = 'admin-pass-123';
delete process.env.WHATSAPP_TOKEN;

const { openDb, one, all, run } = await import('../server/db.js');
const svc = await import('../server/services.js');
const { sendQueued } = await import('../server/messages.js');
const { tick } = await import('../server/scheduler.js');
const { todayIST, addDays } = await import('../server/time.js');
const { ensureAdmin } = await import('../server/auth.js');
const { createApp } = await import('../server/app.js');
const { receiptPdf, reportCardPdf, amountInWords } = await import('../server/pdf.js');

openDb(':memory:');
ensureAdmin();
run("UPDATE settings SET value = 'SES' WHERE key = 'app_prefix'");

const msgs = (kind) => all('SELECT * FROM messages WHERE kind = ? ORDER BY id', kind);
const today = todayIST();
const istAt = (hhmm, date = today) => new Date(`${date}T${hhmm}:00+05:30`);

let server;
let base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('admission: numbered application and WhatsApp confirmation', () => {
  const a = svc.submitApplication({ student_name: 'Aarav Patil', class_applied: '5', parent_mobile: '98765 43210', gender: 'M' });
  assert.equal(a.app_no, 'SES-0001');
  const b = svc.submitApplication({ student_name: 'Meera Jadhav', class_applied: '5', parent_mobile: '+91 9876543211' });
  assert.equal(b.app_no, 'SES-0002');
  const m = msgs('admission_received');
  assert.equal(m.length, 2);
  assert.equal(m[0].to_mobile, '919876543210');
  assert.match(m[0].preview, /Application No: SES-0001/);
  assert.throws(() => svc.submitApplication({ student_name: 'X Y', class_applied: '5', parent_mobile: '12345' }), /valid 10-digit/);
  assert.throws(() => svc.submitApplication({ student_name: 'X Y', class_applied: '99', parent_mobile: '9876543210' }), /valid class/);
});

test('approve: student enrolled and billed for upcoming fees of the class', () => {
  svc.createFeePlan({ title: 'Term 2 fees', classes: ['5'], amount: 12500, due_date: addDays(today, 30) });
  svc.createFeePlan({ title: 'Old fees', classes: ['5'], amount: 100, due_date: addDays(today, -30) });
  const app = one("SELECT id FROM applications WHERE app_no = 'SES-0001'");
  const st = svc.approveApplication(app.id, { section: 'A' });
  assert.equal(st.adm_no, 'ADM-0001');
  assert.equal(st.roll_no, '1');
  assert.equal(one('SELECT status FROM applications WHERE id = ?', app.id).status, 'approved');
  const inv = all('SELECT title FROM invoices WHERE student_id = ?', st.id).map((r) => r.title);
  assert.deepEqual(inv, ['Term 2 fees'], 'only fees still to come are billed to a new student');
  assert.throws(() => svc.approveApplication(app.id, {}), /Already approved/);
});

test('fees: payment gives a receipt once, and sends it on WhatsApp with the PDF', async () => {
  const inv = one("SELECT * FROM invoices WHERE title = 'Term 2 fees'");
  const paid = svc.recordPayment(inv.id, { method: 'UPI', reference: 'UPI123' });
  assert.equal(paid.status, 'paid');
  assert.equal(paid.receipt_no, 'RCPT-0001');
  svc.recordPayment(inv.id, { method: 'UPI' }); // second call (webhook + redirect) changes nothing
  const r = msgs('fee_receipt');
  assert.equal(r.length, 1);
  assert.equal(r[0].document_url, `https://school.example/receipt/${inv.token}.pdf`);
  assert.match(r[0].preview, /₹12,500/);
  const pdf = await receiptPdf(svc.invoiceWithStudent('i.id = ?', inv.id));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(amountInWords(12500), 'Twelve Thousand Five Hundred');
});

test('fees: reminders go on the configured days, once each', () => {
  const st = svc.createStudent({ name: 'Rohan Shinde', class: '6', parent_mobile: '9822000001', gender: 'M' });
  svc.createFeePlan({ title: 'Bus fees', classes: ['6'], amount: 3000, due_date: addDays(today, 3) });
  svc.createFeePlan({ title: 'Lab fees', classes: ['6'], amount: 500, due_date: addDays(today, 5) });
  const before = msgs('fee_reminder').length;
  assert.equal(svc.runFeeReminders(today), 1, 'only the fee due in 3 days');
  assert.equal(svc.runFeeReminders(today), 0, 'not twice on the same offset');
  const m = msgs('fee_reminder').at(-1);
  assert.equal(msgs('fee_reminder').length, before + 1);
  assert.match(m.preview, /Bus fees: ₹3,000/);
  assert.match(m.preview, /https:\/\/school\.example\/pay\//);
  assert.equal(svc.runFeeReminders(addDays(today, 2)), 1, 'lab fees: 3 days before its due date');
  assert.equal(svc.runFeeReminders(addDays(today, 3)), 1, 'bus fees: on the due date');
  assert.ok(st.id);
});

test('attendance: absent alerts at the set time, once, only for absentees', () => {
  run("UPDATE settings SET value = '23:59' WHERE key = 'attendance_notify_time'");
  const girl = svc.createStudent({ name: 'Sara Khan', class: '7', parent_mobile: '9822000002', gender: 'F' });
  const boy = svc.createStudent({ name: 'Ishaan Kulkarni', class: '7', parent_mobile: '9822000003', gender: 'M' });
  const r = svc.saveAttendance({ date: today, class: '7', section: 'A', entries: [{ student_id: girl.id, status: 'A' }, { student_id: boy.id, status: 'P' }] });
  assert.equal(r.notified, 0, 'before the alert time nothing is sent');
  const n0 = msgs('absent_alert').length;
  tick(istAt('23:58'));
  assert.equal(msgs('absent_alert').length, n0);
  tick(istAt('23:59'));
  const alerts = msgs('absent_alert');
  assert.equal(alerts.length, n0 + 1);
  assert.match(alerts.at(-1).preview, /Sara Khan aaj .* school nahi aayi/);
  tick(istAt('23:59'));
  assert.equal(msgs('absent_alert').length, n0 + 1, 'no repeat');
  // Correction after the alert keeps the record but sends nothing new.
  svc.saveAttendance({ date: today, class: '7', section: 'A', entries: [{ student_id: girl.id, status: 'P' }, { student_id: boy.id, status: 'P' }] });
  assert.equal(msgs('absent_alert').length, n0 + 1);
  assert.throws(() => svc.saveAttendance({ date: addDays(today, 1), class: '7', section: 'A', entries: [] }), /future/);
  run("UPDATE settings SET value = '10:00' WHERE key = 'attendance_notify_time'");
});

test('result: cannot publish with missing marks; publish sends report card links', async () => {
  const exam = svc.createExam({ name: 'Annual Result 2027', class: '5', subjects: [{ name: 'English', max: 100 }, { name: 'Maths', max: 100 }] });
  const st = one("SELECT * FROM students WHERE name = 'Aarav Patil'");
  svc.saveMarks(exam.id, [{ student_id: st.id, subject: 'English', marks: 92 }]);
  assert.throws(() => svc.publishExam(exam.id), /Marks missing/);
  assert.throws(() => svc.saveMarks(exam.id, [{ student_id: st.id, subject: 'Maths', marks: 120 }]), /between 0 and 100/);
  svc.saveMarks(exam.id, [{ student_id: st.id, subject: 'Maths', marks: 88 }]);
  const res = svc.studentResult(one('SELECT * FROM exams WHERE id = ?', exam.id), st.id);
  assert.equal(res.percent, 90);
  assert.equal(res.pass, true);
  assert.equal(svc.publishExam(exam.id).sent, 1);
  const m = msgs('result_published').at(-1);
  assert.match(m.document_url, new RegExp(`/report/${exam.id}/${st.id}/`));
  const sig = m.document_url.split('/').pop().replace('.pdf', '');
  assert.ok(svc.checkResultSig(exam.id, st.id, sig));
  assert.ok(!svc.checkResultSig(exam.id, st.id + 1, sig), 'a link cannot be reused for another student');
  const pdf = await reportCardPdf({ exam: one('SELECT * FROM exams WHERE id = ?', exam.id), student: st, result: res });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('notice: one message per parent, siblings counted once', () => {
  svc.createStudent({ name: 'Sibling Shinde', class: '3', parent_mobile: '9822000001' }); // same parent as Rohan
  const active = one('SELECT COUNT(DISTINCT parent_mobile) AS n FROM students WHERE active = 1').n;
  const r = svc.sendNotice({ title: 'Kal school band rahega.', body: '' });
  assert.equal(r.recipients, active);
  assert.equal(all('SELECT * FROM messages WHERE ref = ?', `notice:${r.id}`).length, active);
  const cls = svc.sendNotice({ title: 'Class 7 picnic', audience: '7' });
  assert.equal(cls.recipients, 2);
});

test('without API keys: messages wait for one-tap sending from the school WhatsApp', async () => {
  const { markSentByPhone, phoneLink } = await import('../server/messages.js');
  assert.equal(await sendQueued(1000), 0, 'nothing is sent automatically without keys');
  assert.equal(one("SELECT COUNT(*) AS n FROM messages WHERE status = 'queued'").n, 0);
  const receipt = one("SELECT * FROM messages WHERE kind = 'fee_receipt' LIMIT 1");
  assert.equal(receipt.status, 'manual');
  const link = phoneLink(receipt);
  assert.ok(link.startsWith(`https://api.whatsapp.com/send?phone=${receipt.to_mobile}&text=`));
  const text = decodeURIComponent(link.split('&text=')[1]);
  assert.match(text, /Payment received/);
  assert.match(text, /https:\/\/school\.example\/receipt\/.+\.pdf/, 'the PDF goes as a link');
  assert.ok(markSentByPhone(receipt.id));
  assert.equal(one('SELECT status FROM messages WHERE id = ?', receipt.id).status, 'sent');
  assert.ok(!markSentByPhone(receipt.id), 'already sent');
});

test('http: Razorpay webhook marks the fee paid only with a valid signature', async () => {
  const inv = one("SELECT * FROM invoices WHERE status = 'unpaid' LIMIT 1");
  run("UPDATE invoices SET rzp_link_id = 'plink_TEST' WHERE id = ?", inv.id);
  const body = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_TEST' } }, payment: { entity: { id: 'pay_ABC' } } } });
  const bad = await fetch(`${base}/api/webhooks/razorpay`, { method: 'POST', body, headers: { 'x-razorpay-signature': 'nope', 'content-type': 'application/json' } });
  assert.equal(bad.status, 401);
  assert.equal(one('SELECT status FROM invoices WHERE id = ?', inv.id).status, 'unpaid');
  const sig = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');
  const ok = await fetch(`${base}/api/webhooks/razorpay`, { method: 'POST', body, headers: { 'x-razorpay-signature': sig, 'content-type': 'application/json' } });
  assert.equal(ok.status, 200);
  const after = one('SELECT * FROM invoices WHERE id = ?', inv.id);
  assert.equal(after.status, 'paid');
  assert.equal(after.reference, 'pay_ABC');
  const pdf = await fetch(`${base}/receipt/${inv.token}.pdf`);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
});

test('http: staff area needs login; writes must be JSON; public lookups work', async () => {
  assert.equal((await fetch(`${base}/api/staff/dashboard`)).status, 401);
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin-pass-123' }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const dash = await (await fetch(`${base}/api/staff/dashboard`, { headers: { cookie } })).json();
  assert.ok(dash.students >= 4);
  const form = await fetch(`${base}/api/staff/notices`, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'title=x' });
  assert.equal(form.status, 415, 'cross-site form posts are refused');
  const wrong = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'x' }) });
  assert.equal(wrong.status, 401);

  const st = one("SELECT * FROM students WHERE name = 'Aarav Patil'");
  const fees = await fetch(`${base}/api/fees/lookup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adm_no: st.adm_no.toLowerCase(), mobile: '9876543210' }) });
  assert.equal(fees.status, 200);
  const notFound = await fetch(`${base}/api/fees/lookup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adm_no: st.adm_no, mobile: '9999999999' }) });
  assert.equal(notFound.status, 404);
  run('UPDATE students SET dob = ? WHERE id = ?', '2016-08-14', st.id);
  const result = await (await fetch(`${base}/api/result/lookup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ adm_no: st.adm_no, dob: '2016-08-14' }) })).json();
  assert.equal(result.results[0].result.percent, 90);
});
