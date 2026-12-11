import crypto from 'node:crypto';
import { all, one, run, tx, settings, nextCounter, pad } from './db.js';
import { enqueue } from './messages.js';
import { config } from './config.js';
import { todayIST, timeIST, daysBetween, prettyDate, rupees } from './time.js';
import { normaliseMobile } from './whatsapp.js';

export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

const token = () => crypto.randomBytes(18).toString('base64url');
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(Date.parse(v));

function requireClass(cls) {
  if (!settings().classes.includes(cls)) throw new UserError('Please choose a valid class');
  return cls;
}

function requireMobile(m) {
  const n = normaliseMobile(m);
  if (!n) throw new UserError('Please enter a valid 10-digit mobile number');
  return n.slice(2);
}

/** "aaya" / "aayi" / "aaye" for the absent message. */
const cameVerb = (gender) => (gender === 'F' ? 'aayi' : gender === 'M' ? 'aaya' : 'aaye');

// ───────────────────────── 01 Admission ─────────────────────────

export function submitApplication(input) {
  const s = settings();
  if (!s.admissions_open) throw new UserError('Admissions are closed right now');
  const data = {
    student_name: str(input.student_name, 100),
    dob: input.dob && isDate(input.dob) ? input.dob : null,
    gender: ['M', 'F', 'O'].includes(input.gender) ? input.gender : null,
    class_applied: requireClass(str(input.class_applied, 20)),
    parent_name: str(input.parent_name, 100),
    parent_mobile: requireMobile(input.parent_mobile),
    email: str(input.email, 120),
    address: str(input.address, 400),
    previous_school: str(input.previous_school, 120),
  };
  if (data.student_name.length < 2) throw new UserError('Please enter the student name');

  const app = tx(() => {
    const app_no = `${s.app_prefix}-${pad(nextCounter('application'))}`;
    run(`INSERT INTO applications (app_no, student_name, dob, gender, class_applied, parent_name, parent_mobile, email, address, previous_school)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    app_no, data.student_name, data.dob, data.gender, data.class_applied, data.parent_name, data.parent_mobile, data.email, data.address, data.previous_school);
    return { app_no, ...data };
  });
  enqueue({
    to: app.parent_mobile,
    kind: 'admission_received',
    params: [app.student_name, app.class_applied, app.app_no, s.school_name],
    ref: `application:${app.app_no}`,
  });
  return app;
}

export function updateApplicationStatus(id, status, notes) {
  if (!['new', 'contacted', 'rejected'].includes(status)) throw new UserError('Invalid status');
  const r = run(`UPDATE applications SET status = ?, notes = COALESCE(?, notes) WHERE id = ? AND status != 'approved'`, status, notes ?? null, id);
  if (!r.changes) throw new UserError('Application not found or already approved', 404);
}

/** Turns an application into an enrolled student. */
export function approveApplication(id, { section, class: cls } = {}) {
  const app = one('SELECT * FROM applications WHERE id = ?', id);
  if (!app) throw new UserError('Application not found', 404);
  if (app.status === 'approved') throw new UserError('Already approved');
  const student = tx(() => {
    const st = createStudent({
      name: app.student_name, dob: app.dob, gender: app.gender,
      class: cls || app.class_applied, section: section || 'A',
      parent_name: app.parent_name, parent_mobile: app.parent_mobile, address: app.address,
    });
    run(`UPDATE applications SET status = 'approved', student_id = ? WHERE id = ?`, st.id, id);
    return st;
  });
  return student;
}

// ───────────────────────── Students ─────────────────────────

export function createStudent(input) {
  const s = settings();
  const cls = requireClass(str(input.class, 20));
  const section = str(input.section || 'A', 5).toUpperCase();
  if (!s.sections.includes(section)) throw new UserError('Please choose a valid section');
  const name = str(input.name, 100);
  if (name.length < 2) throw new UserError('Please enter the student name');
  const mobile = requireMobile(input.parent_mobile);
  const adm_no = str(input.adm_no, 30) || `${s.adm_prefix}-${pad(nextCounter('admission'))}`;
  if (one('SELECT 1 FROM students WHERE adm_no = ?', adm_no)) throw new UserError(`Admission no ${adm_no} already exists`);
  const roll = str(input.roll_no, 10) || String(
    (one(`SELECT MAX(CAST(roll_no AS INTEGER)) AS m FROM students WHERE class = ? AND section = ?`, cls, section).m ?? 0) + 1,
  );
  const r = run(`INSERT INTO students (adm_no, roll_no, name, dob, gender, class, section, parent_name, parent_mobile, address)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  adm_no, roll, name, isDate(input.dob) ? input.dob : null, ['M', 'F', 'O'].includes(input.gender) ? input.gender : null,
  cls, section, str(input.parent_name, 100), mobile, str(input.address, 400));
  const id = Number(r.lastInsertRowid);
  // A student who joins mid-year still owes the fees still to come for their class.
  for (const plan of all(`SELECT * FROM fee_plans WHERE class = ? AND due_date >= ?`, cls, todayIST())) {
    createInvoice(id, plan);
  }
  return one('SELECT * FROM students WHERE id = ?', id);
}

export function updateStudent(id, input) {
  const st = one('SELECT * FROM students WHERE id = ?', id);
  if (!st) throw new UserError('Student not found', 404);
  const s = settings();
  const section = str(input.section ?? st.section, 5).toUpperCase();
  if (!s.sections.includes(section)) throw new UserError('Please choose a valid section');
  run(`UPDATE students SET name = ?, roll_no = ?, dob = ?, gender = ?, class = ?, section = ?, parent_name = ?, parent_mobile = ?, address = ?, active = ?
       WHERE id = ?`,
  str(input.name ?? st.name, 100), str(input.roll_no ?? st.roll_no, 10),
  input.dob === undefined ? st.dob : (isDate(input.dob) ? input.dob : null),
  input.gender === undefined ? st.gender : (['M', 'F', 'O'].includes(input.gender) ? input.gender : null),
  requireClass(str(input.class ?? st.class, 20)), section, str(input.parent_name ?? st.parent_name, 100),
  requireMobile(input.parent_mobile ?? st.parent_mobile), str(input.address ?? st.address, 400),
  input.active === undefined ? st.active : (input.active ? 1 : 0), id);
  return one('SELECT * FROM students WHERE id = ?', id);
}

// ───────────────────────── 02 Fees ─────────────────────────

function createInvoice(studentId, plan) {
  run(`INSERT OR IGNORE INTO invoices (student_id, plan_id, title, amount, due_date, token) VALUES (?, ?, ?, ?, ?, ?)`,
    studentId, plan.id, plan.title, plan.amount, plan.due_date, token());
}

/** A fee (e.g. "Term 2 fees ₹12,500 due 15 Jan") for a whole class; bills every active student in it. */
export function createFeePlan(input) {
  const title = str(input.title, 80);
  const amount = Math.round(Number(input.amount));
  if (!title) throw new UserError('Please enter a fee title');
  if (!(amount > 0)) throw new UserError('Amount must be more than zero');
  if (!isDate(input.due_date)) throw new UserError('Please choose a due date');
  const classes = (Array.isArray(input.classes) ? input.classes : [input.class]).map((c) => requireClass(str(c, 20)));
  if (!classes.length) throw new UserError('Choose at least one class');
  return tx(() => classes.map((cls) => {
    const r = run('INSERT INTO fee_plans (title, class, amount, due_date) VALUES (?, ?, ?, ?)', title, cls, amount, input.due_date);
    const plan = one('SELECT * FROM fee_plans WHERE id = ?', Number(r.lastInsertRowid));
    const students = all('SELECT id FROM students WHERE class = ? AND active = 1', cls);
    for (const st of students) createInvoice(st.id, plan);
    return { ...plan, invoices: students.length };
  }));
}

export const payUrl = (inv) => `${config.baseUrl}/pay/${inv.token}`;
export const receiptUrl = (inv) => `${config.baseUrl}/receipt/${inv.token}.pdf`;

export function invoiceWithStudent(where, ...p) {
  return one(`SELECT i.*, s.name AS student_name, s.adm_no, s.class, s.section, s.roll_no, s.parent_name, s.parent_mobile, s.gender
              FROM invoices i JOIN students s ON s.id = i.student_id WHERE ${where}`, ...p);
}

export function sendFeeReminder(inv, offset = 'manual') {
  const s = settings();
  enqueue({
    to: inv.parent_mobile,
    kind: 'fee_reminder',
    params: [inv.student_name, inv.title, rupees(inv.amount), prettyDate(inv.due_date, true), payUrl(inv), s.school_name],
    ref: `invoice:${inv.id}`,
  });
  const sent = JSON.parse(inv.reminders_sent);
  sent.push(offset);
  run('UPDATE invoices SET reminders_sent = ? WHERE id = ?', JSON.stringify(sent), inv.id);
}

/** Daily: remind every unpaid invoice whose due date is N days away, for each configured N. */
export function runFeeReminders(today = todayIST()) {
  const offsets = settings().fee_reminder_offsets.split(',').map((x) => Number(x.trim())).filter(Number.isFinite);
  let sent = 0;
  const unpaid = all(`SELECT i.*, s.name AS student_name, s.parent_mobile FROM invoices i JOIN students s ON s.id = i.student_id
                      WHERE i.status = 'unpaid' AND s.active = 1`);
  for (const inv of unpaid) {
    const daysLeft = daysBetween(today, inv.due_date);
    if (!offsets.includes(daysLeft)) continue;
    const key = `d${daysLeft}`;
    if (JSON.parse(inv.reminders_sent).includes(key)) continue;
    sendFeeReminder(inv, key);
    sent++;
  }
  return sent;
}

/** Marks an invoice paid and sends the receipt. Safe to call twice (webhook + redirect). */
export function recordPayment(invoiceId, { method, reference } = {}) {
  const s = settings();
  const result = tx(() => {
    const inv = one('SELECT * FROM invoices WHERE id = ?', invoiceId);
    if (!inv) throw new UserError('Invoice not found', 404);
    if (inv.status === 'paid') return { inv, already: true };
    if (inv.status === 'cancelled') throw new UserError('This fee was cancelled');
    const receipt_no = `${s.receipt_prefix}-${pad(nextCounter('receipt'))}`;
    run(`UPDATE invoices SET status = 'paid', paid_at = datetime('now'), method = ?, reference = ?, receipt_no = ? WHERE id = ?`,
      str(method || 'Cash', 40), str(reference, 80) || null, receipt_no, invoiceId);
    return { inv: one('SELECT * FROM invoices WHERE id = ?', invoiceId), already: false };
  });
  if (!result.already) {
    const inv = invoiceWithStudent('i.id = ?', invoiceId);
    enqueue({
      to: inv.parent_mobile,
      kind: 'fee_receipt',
      params: [rupees(inv.amount), inv.student_name, inv.title, inv.receipt_no, s.school_name],
      ref: `invoice:${inv.id}`,
      document: { url: receiptUrl(inv), name: `Fee_Receipt_${inv.receipt_no}.pdf` },
    });
  }
  return result.inv;
}

export function cancelInvoice(id) {
  if (!run(`UPDATE invoices SET status = 'cancelled' WHERE id = ? AND status = 'unpaid'`, id).changes) {
    throw new UserError('Only unpaid fees can be cancelled');
  }
}

// ───────────────────────── 03 Attendance ─────────────────────────

export function saveAttendance({ date, class: cls, section, entries, userId }) {
  if (!isDate(date)) throw new UserError('Invalid date');
  if (date > todayIST()) throw new UserError('Cannot mark attendance for a future date');
  requireClass(cls);
  const valid = new Set(all('SELECT id FROM students WHERE class = ? AND section = ? AND active = 1', cls, section).map((r) => r.id));
  tx(() => {
    for (const e of entries ?? []) {
      if (!valid.has(Number(e.student_id)) || !['P', 'A', 'L'].includes(e.status)) continue;
      // Keep notified_at so a correction after the alert never sends a second message.
      run(`INSERT INTO attendance (date, student_id, status) VALUES (?, ?, ?)
           ON CONFLICT(date, student_id) DO UPDATE SET status = excluded.status`, date, Number(e.student_id), e.status);
    }
    run(`INSERT INTO attendance_sessions (date, class, section, marked_by) VALUES (?, ?, ?, ?)
         ON CONFLICT(date, class, section) DO UPDATE SET marked_by = excluded.marked_by, marked_at = datetime('now')`,
    date, cls, section, userId ?? null);
  });
  // Marked after the alert time: tell those parents straight away.
  let notified = 0;
  if (date === todayIST() && timeIST() >= settings().attendance_notify_time) notified = notifyAbsentees(date);
  return { notified };
}

/** Sends today's absent alerts that have not been sent yet. Only ever for today. */
export function notifyAbsentees(date = todayIST()) {
  const s = settings();
  const rows = all(`SELECT a.student_id, s.name, s.gender, s.parent_mobile FROM attendance a
                    JOIN students s ON s.id = a.student_id
                    WHERE a.date = ? AND a.status = 'A' AND a.notified_at IS NULL AND s.active = 1`, date);
  for (const r of rows) {
    run(`UPDATE attendance SET notified_at = datetime('now') WHERE date = ? AND student_id = ?`, date, r.student_id);
    enqueue({
      to: r.parent_mobile,
      kind: 'absent_alert',
      params: [r.name, prettyDate(date), cameVerb(r.gender), s.school_name],
      ref: `attendance:${date}`,
    });
  }
  return rows.length;
}

// ───────────────────────── 04 Result ─────────────────────────

function parseSubjects(list) {
  const subjects = (list ?? []).map((x) => ({ name: str(x.name, 40), max: Number(x.max) || 100 })).filter((x) => x.name);
  if (!subjects.length) throw new UserError('Add at least one subject');
  if (new Set(subjects.map((x) => x.name.toLowerCase())).size !== subjects.length) throw new UserError('Subjects must be different');
  return subjects;
}

export function createExam({ name, class: cls, subjects }) {
  const n = str(name, 80);
  if (!n) throw new UserError('Please enter the exam name');
  const r = run('INSERT INTO exams (name, class, subjects) VALUES (?, ?, ?)', n, requireClass(cls), JSON.stringify(parseSubjects(subjects)));
  return one('SELECT * FROM exams WHERE id = ?', Number(r.lastInsertRowid));
}

export function saveMarks(examId, rows) {
  const exam = one('SELECT * FROM exams WHERE id = ?', examId);
  if (!exam) throw new UserError('Exam not found', 404);
  const subjects = Object.fromEntries(JSON.parse(exam.subjects).map((x) => [x.name, x.max]));
  const valid = new Set(all('SELECT id FROM students WHERE class = ?', exam.class).map((r) => r.id));
  tx(() => {
    for (const r of rows ?? []) {
      if (!valid.has(Number(r.student_id)) || !(r.subject in subjects)) continue;
      const m = r.marks === '' || r.marks === null || r.marks === undefined ? null : Number(r.marks);
      if (m !== null && (!Number.isFinite(m) || m < 0 || m > subjects[r.subject])) {
        throw new UserError(`${r.subject}: marks must be between 0 and ${subjects[r.subject]}`);
      }
      run(`INSERT INTO marks (exam_id, student_id, subject, marks) VALUES (?, ?, ?, ?)
           ON CONFLICT(exam_id, student_id, subject) DO UPDATE SET marks = excluded.marks`, examId, Number(r.student_id), r.subject, m);
    }
  });
}

export function gradeFor(pct) {
  return pct >= 90 ? 'A+' : pct >= 75 ? 'A' : pct >= 60 ? 'B' : pct >= 45 ? 'C' : pct >= 35 ? 'D' : 'E';
}

/** One student's result for one exam. */
export function studentResult(exam, studentId) {
  const passPct = Number(settings().pass_percent) || 35;
  const marks = Object.fromEntries(all('SELECT subject, marks FROM marks WHERE exam_id = ? AND student_id = ?', exam.id, studentId)
    .map((r) => [r.subject, r.marks]));
  const subjects = JSON.parse(exam.subjects).map((x) => ({ ...x, marks: marks[x.name] ?? null }));
  const complete = subjects.every((x) => x.marks !== null);
  const total = subjects.reduce((a, x) => a + (x.marks ?? 0), 0);
  const max = subjects.reduce((a, x) => a + x.max, 0);
  const percent = max ? Math.round((total / max) * 1000) / 10 : 0;
  const pass = complete && subjects.every((x) => (x.marks / x.max) * 100 >= passPct);
  return { subjects, total, max, percent, grade: gradeFor(percent), pass, complete };
}

const resultSig = (examId, studentId) =>
  crypto.createHmac('sha256', config.sessionSecret).update(`result:${examId}:${studentId}`).digest('base64url').slice(0, 22);

export const reportCardUrl = (examId, studentId) => `${config.baseUrl}/report/${examId}/${studentId}/${resultSig(examId, studentId)}.pdf`;
export const resultPageUrl = (examId, studentId) => `${config.baseUrl}/result/${examId}/${studentId}/${resultSig(examId, studentId)}`;

export function checkResultSig(examId, studentId, sig) {
  const want = Buffer.from(resultSig(examId, studentId));
  const got = Buffer.from(String(sig));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/** Publishes an exam: result goes online and every parent gets it on WhatsApp with the PDF. */
export function publishExam(examId) {
  const s = settings();
  const exam = one('SELECT * FROM exams WHERE id = ?', examId);
  if (!exam) throw new UserError('Exam not found', 404);
  if (exam.published_at) throw new UserError('Already published');
  const students = all('SELECT * FROM students WHERE class = ? AND active = 1', exam.class);
  const incomplete = students.filter((st) => !studentResult(exam, st.id).complete);
  if (incomplete.length) {
    throw new UserError(`Marks missing for ${incomplete.length} student(s): ${incomplete.slice(0, 5).map((x) => x.name).join(', ')}${incomplete.length > 5 ? '…' : ''}`);
  }
  run(`UPDATE exams SET published_at = datetime('now') WHERE id = ?`, examId);
  for (const st of students) {
    const r = studentResult(exam, st.id);
    enqueue({
      to: st.parent_mobile,
      kind: 'result_published',
      params: [exam.name, `${st.name} · Class ${st.class}`, `${r.percent}% (${r.pass ? 'PASS' : 'Needs improvement'})`, resultPageUrl(exam.id, st.id), s.school_name],
      ref: `exam:${exam.id}`,
      document: { url: reportCardUrl(exam.id, st.id), name: `ReportCard_${st.adm_no}.pdf` },
    });
  }
  return { sent: students.length };
}

// ───────────────────────── 05 Notice ─────────────────────────

/** One click: every parent (or one class) gets the notice. Siblings' parents get it once. */
export function sendNotice({ title, body, audience = 'all', isPublic = true, userId }) {
  const s = settings();
  const t = str(title, 120);
  const b = str(body, 900);
  if (!t) throw new UserError('Please enter a notice title');
  if (audience !== 'all') requireClass(audience);
  const mobiles = all(`SELECT DISTINCT parent_mobile FROM students WHERE active = 1 ${audience === 'all' ? '' : 'AND class = ?'}`,
    ...(audience === 'all' ? [] : [audience])).map((r) => r.parent_mobile);
  const id = tx(() => {
    const r = run('INSERT INTO notices (title, body, audience, public, recipients, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      t, b, audience, isPublic ? 1 : 0, mobiles.length, userId ?? null);
    return Number(r.lastInsertRowid);
  });
  for (const m of mobiles) enqueue({ to: m, kind: 'school_notice', params: [t, b || t, `${s.principal}, ${s.school_name}`], ref: `notice:${id}` });
  return { id, recipients: mobiles.length };
}
