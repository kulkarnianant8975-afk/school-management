import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { config } from './config.js';
import { all, one, run, settings, DEFAULT_SETTINGS } from './db.js';
import * as svc from './services.js';
import { TEMPLATES, retryMessage, refStats, queueDepth, markSentByPhone, manualCount, phoneLink } from './messages.js';
import { receiptPdf, reportCardPdf } from './pdf.js';
import { paymentLinkFor, paidPaymentId, verifyWebhook } from './razorpay.js';
import {
  requireUser, requireAdmin, sessionCookie, clearCookie, checkPassword, hashPassword,
  loginAllowed, loginFailed, loginSucceeded,
} from './auth.js';
import { todayIST } from './time.js';

const { UserError } = svc;

// Per-IP limiter for public lookups (admission no + DOB/mobile guessing).
function limiter(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const h = hits.get(req.ip);
    if (!h || h.until < now) hits.set(req.ip, { n: 1, until: now + windowMs });
    else if (++h.n > max) return res.status(429).json({ error: 'Too many attempts. Please try again in a few minutes.' });
    if (hits.size > 10_000) hits.clear();
    next();
  };
}

const publicSettings = () => {
  const s = settings();
  return {
    school_name: s.school_name, city: s.city, tagline: s.tagline, session: s.session, admissions_open: s.admissions_open,
    classes: s.classes, sections: s.sections, phone: s.phone, email: s.email, address: s.address, principal: s.principal,
    site_theme: s.site_theme, affiliation: s.affiliation, established: s.established, school_timing: s.school_timing, logo: s.logo,
    hero_title: s.hero_title, hero_subtitle: s.hero_subtitle, hero_images: s.hero_images,
    about_text: s.about_text, about_image: s.about_image,
    principal_name: s.principal_name, principal_message: s.principal_message, principal_photo: s.principal_photo,
    stats: [
      [s.stat_students, 'Students'], [s.stat_teachers, 'Teachers'], [s.stat_years, 'Years of excellence'], [s.stat_result, 'Board result'],
    ].filter(([v]) => v).map(([value, label]) => ({ value, label })),
    facilities: s.facilities, gallery_images: s.gallery_images,
  };
};

function upiIntent(inv) {
  const s = settings();
  if (!s.upi_id) return null;
  const q = new URLSearchParams({ pa: s.upi_id, pn: s.school_name, am: String(inv.amount), cu: 'INR', tn: `${inv.title} ${inv.adm_no}`.slice(0, 50) });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

const isImagePath = (v) => typeof v === 'string' && /^\/(images|uploads)\/[\w.-]+\.(jpe?g|png|webp)$/i.test(v);

const sameAdm = (a) => String(a ?? '').trim().toUpperCase();

export function createApp() {
  const app = express();
  // Behind Caddy on the Docker network: trust private-range proxies so per-parent rate limits see the real IP.
  app.set('trust proxy', process.env.TRUST_PROXY || 'loopback, uniquelocal');
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // Razorpay webhook needs the raw body for its signature.
  app.post('/api/webhooks/razorpay', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
    if (!verifyWebhook(req.body, req.get('x-razorpay-signature'))) return res.status(401).end();
    const evt = JSON.parse(req.body.toString());
    if (evt.event === 'payment_link.paid') {
      const linkId = evt.payload?.payment_link?.entity?.id;
      const inv = linkId && one('SELECT id FROM invoices WHERE rzp_link_id = ?', linkId);
      if (inv) svc.recordPayment(inv.id, { method: 'Online (Razorpay)', reference: evt.payload?.payment?.entity?.id });
    }
    res.json({ ok: true });
  });

  // Photo uploads (base64 JSON) need a bigger body than everything else.
  const jsonSmall = express.json({ limit: '2mb' });
  const jsonLarge = express.json({ limit: '12mb' });
  app.use((req, res, next) => (req.path === '/api/staff/uploads' ? jsonLarge : jsonSmall)(req, res, next));
  app.use('/uploads', express.static(path.join(config.dataDir, 'uploads'), { maxAge: '30d', immutable: true, index: false }));

  // ───────────── public ─────────────
  app.get('/api/site', (req, res) => {
    const notices = all(`SELECT id, title, body, audience, created_at FROM notices WHERE public = 1 ORDER BY id DESC LIMIT 8`);
    res.json({ ...publicSettings(), notices, online_payments: config.razorpay.enabled });
  });

  app.post('/api/admission', limiter(10, 10 * 60_000), (req, res) => {
    const a = svc.submitApplication(req.body ?? {});
    res.json({ app_no: a.app_no, student_name: a.student_name, class_applied: a.class_applied });
  });

  const lookupLimit = limiter(30, 10 * 60_000);

  app.post('/api/fees/lookup', lookupLimit, (req, res) => {
    const mobile = String(req.body?.mobile ?? '').replace(/\D/g, '').slice(-10);
    const st = one('SELECT * FROM students WHERE adm_no = ? COLLATE NOCASE AND parent_mobile = ? AND active = 1', sameAdm(req.body?.adm_no), mobile);
    if (!st) throw new UserError('No student found with this admission number and mobile number', 404);
    const invoices = all(`SELECT id, title, amount, due_date, status, token, receipt_no, paid_at FROM invoices
                          WHERE student_id = ? AND status != 'cancelled' ORDER BY due_date`, st.id);
    res.json({ student: { name: st.name, class: st.class, section: st.section, adm_no: st.adm_no }, invoices });
  });

  app.get('/api/pay/:token', async (req, res) => {
    const inv = svc.invoiceWithStudent('i.token = ?', req.params.token);
    if (!inv || inv.status === 'cancelled') throw new UserError('This payment link is not valid', 404);
    const upi = inv.status === 'unpaid' ? upiIntent(inv) : null;
    res.json({
      student_name: inv.student_name, adm_no: inv.adm_no, class: inv.class, section: inv.section,
      title: inv.title, amount: inv.amount, due_date: inv.due_date, status: inv.status,
      receipt_no: inv.receipt_no, paid_at: inv.paid_at, method: inv.method,
      receipt_url: inv.status === 'paid' ? `/receipt/${inv.token}.pdf` : null,
      online: config.razorpay.enabled, upi, upi_id: upi ? settings().upi_id : null,
      upi_qr: upi ? await QRCode.toDataURL(upi, { margin: 1, width: 360, color: { dark: '#0F172A' } }) : null,
    });
  });

  app.post('/api/pay/:token/online', async (req, res) => {
    if (!config.razorpay.enabled) throw new UserError('Online payment is not set up yet');
    const inv = svc.invoiceWithStudent('i.token = ?', req.params.token);
    if (!inv || inv.status !== 'unpaid') throw new UserError('This fee is not payable', 404);
    res.json({ url: await paymentLinkFor(inv) });
  });

  // After Razorpay redirects back: confirm with Razorpay instead of trusting the URL.
  app.post('/api/pay/:token/check', lookupLimit, async (req, res) => {
    const inv = one('SELECT * FROM invoices WHERE token = ?', req.params.token);
    if (!inv) throw new UserError('Not found', 404);
    if (inv.status === 'unpaid' && inv.rzp_link_id && config.razorpay.enabled) {
      const paymentId = await paidPaymentId(inv.rzp_link_id);
      if (paymentId) svc.recordPayment(inv.id, { method: 'Online (Razorpay)', reference: paymentId });
    }
    res.json({ status: one('SELECT status FROM invoices WHERE id = ?', inv.id).status });
  });

  app.get('/receipt/:file', async (req, res) => {
    const tokenValue = req.params.file.replace(/\.pdf$/, '');
    const inv = svc.invoiceWithStudent('i.token = ?', tokenValue);
    if (!inv || inv.status !== 'paid') return res.status(404).send('Receipt not found');
    res.type('application/pdf').set('Content-Disposition', `inline; filename="Fee_Receipt_${inv.receipt_no}.pdf"`).send(await receiptPdf(inv));
  });

  const resultPayload = (exam, st) => ({
    exam: { id: exam.id, name: exam.name, published_at: exam.published_at },
    student: { name: st.name, adm_no: st.adm_no, class: st.class, section: st.section, roll_no: st.roll_no },
    result: svc.studentResult(exam, st.id),
    pdf: svc.reportCardUrl(exam.id, st.id).replace(config.baseUrl, ''),
  });

  app.post('/api/result/lookup', lookupLimit, (req, res) => {
    const st = one('SELECT * FROM students WHERE adm_no = ? COLLATE NOCASE AND dob = ?', sameAdm(req.body?.adm_no), String(req.body?.dob ?? ''));
    if (!st) throw new UserError('No student found with this admission number and date of birth', 404);
    const exams = all('SELECT * FROM exams WHERE class = ? AND published_at IS NOT NULL ORDER BY published_at DESC', st.class)
      .filter((e) => one('SELECT 1 FROM marks WHERE exam_id = ? AND student_id = ?', e.id, st.id));
    if (!exams.length) throw new UserError('No result has been published for this student yet', 404);
    res.json({ results: exams.map((e) => resultPayload(e, st)) });
  });

  function signedResult(req) {
    const examId = Number(req.params.examId);
    const studentId = Number(req.params.studentId);
    const sig = req.params.sig.replace(/\.pdf$/, '');
    if (!svc.checkResultSig(examId, studentId, sig)) return null;
    const exam = one('SELECT * FROM exams WHERE id = ? AND published_at IS NOT NULL', examId);
    const st = one('SELECT * FROM students WHERE id = ?', studentId);
    return exam && st ? { exam, st } : null;
  }

  app.get('/api/result/:examId/:studentId/:sig', (req, res) => {
    const r = signedResult(req);
    if (!r) throw new UserError('Result not found', 404);
    res.json(resultPayload(r.exam, r.st));
  });

  app.get('/report/:examId/:studentId/:sig', async (req, res) => {
    const r = signedResult(req);
    if (!r) return res.status(404).send('Report card not found');
    const pdf = await reportCardPdf({ exam: r.exam, student: r.st, result: svc.studentResult(r.exam, r.st.id) });
    res.type('application/pdf').set('Content-Disposition', `inline; filename="ReportCard_${r.st.adm_no}.pdf"`).send(pdf);
  });

  // ───────────── auth ─────────────
  app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username ?? '').trim();
    const key = `${username.toLowerCase()}|${req.ip}`;
    if (!loginAllowed(key)) throw new UserError('Too many wrong attempts. Try again in 15 minutes.', 429);
    const user = one('SELECT * FROM users WHERE username = ? AND active = 1', username);
    if (!user || !checkPassword(req.body?.password ?? '', user.password_hash)) {
      loginFailed(key);
      throw new UserError('Wrong username or password', 401);
    }
    loginSucceeded(key);
    res.set('Set-Cookie', sessionCookie(user)).json({ id: user.id, name: user.name, role: user.role });
  });
  app.post('/api/auth/logout', (req, res) => res.set('Set-Cookie', clearCookie()).json({ ok: true }));

  // ───────────── staff area ─────────────
  const staff = express.Router();
  // Every write must be JSON: a plain HTML form on another site cannot send that without CORS.
  staff.use((req, res, next) => (req.method === 'GET' || req.is('application/json') ? next() : res.status(415).json({ error: 'JSON only' })));
  staff.use(requireUser);
  const admin = requireAdmin;
  const id = (req) => Number(req.params.id);

  staff.get('/me', (req, res) => res.json({
    ...req.user, school: publicSettings(), whatsapp_live: !config.whatsapp.dryRun, online_payments: config.razorpay.enabled,
    to_send: req.user.role === 'admin' ? manualCount() : 0,
  }));

  staff.get('/dashboard', admin, (req, res) => {
    const today = todayIST();
    const fees = one(`SELECT
        COALESCE(SUM(CASE WHEN status = 'paid' THEN amount END), 0) AS collected,
        COALESCE(SUM(CASE WHEN status = 'unpaid' THEN amount END), 0) AS pending,
        COUNT(CASE WHEN status = 'unpaid' AND due_date < ? THEN 1 END) AS overdue,
        COUNT(CASE WHEN status = 'paid' AND date(paid_at, '+330 minutes') = date('now', '+330 minutes') THEN 1 END) AS paid_today
      FROM invoices`, today);
    const sections = all(`SELECT class, section, COUNT(*) AS n FROM students WHERE active = 1 GROUP BY class, section`);
    const marked = all('SELECT class, section FROM attendance_sessions WHERE date = ?', today);
    const att = one(`SELECT COUNT(CASE WHEN a.status = 'P' THEN 1 END) AS present, COUNT(CASE WHEN a.status = 'A' THEN 1 END) AS absent,
                       COUNT(CASE WHEN a.notified_at IS NOT NULL THEN 1 END) AS alerted
                     FROM attendance a JOIN students s ON s.id = a.student_id WHERE a.date = ? AND s.active = 1`, today);
    const msgs = one(`SELECT COUNT(*) AS month, COUNT(CASE WHEN date(created_at, '+330 minutes') = date('now', '+330 minutes') THEN 1 END) AS today,
                        COUNT(CASE WHEN status = 'failed' THEN 1 END) AS failed
                      FROM messages WHERE created_at >= datetime('now', 'start of month')`);
    const s = settings();
    const setup = [
      { key: 'school', label: 'School name, address and phone', done: s.school_name !== DEFAULT_SETTINGS.school_name && Boolean(s.address && s.phone), to: '/admin/settings' },
      { key: 'students', label: 'Students added (import the Excel/CSV list)', done: one('SELECT COUNT(*) AS n FROM students').n > 0, to: '/admin/students' },
      { key: 'upi', label: 'School UPI ID for fee payments', done: Boolean(s.upi_id) || config.razorpay.enabled, to: '/admin/settings' },
      { key: 'teachers', label: 'Teacher logins created', done: one(`SELECT COUNT(*) AS n FROM users WHERE role = 'teacher'`).n > 0, to: '/admin/settings' },
      { key: 'website', label: 'Website: logo, photos, principal’s message', done: Boolean(s.logo || s.principal_message), to: '/admin/website' },
      { key: 'whatsapp', label: 'WhatsApp Business API connected (automatic sending)', done: !config.whatsapp.dryRun, optional: true },
    ];
    res.json({
      today,
      setup,
      students: one('SELECT COUNT(*) AS n FROM students WHERE active = 1').n,
      applications: one(`SELECT COUNT(*) AS total, COUNT(CASE WHEN status = 'new' THEN 1 END) AS new FROM applications`),
      fees,
      attendance: { ...att, sections: sections.length, marked: marked.length, notify_time: settings().attendance_notify_time,
        pending: sections.filter((s) => !marked.some((m) => m.class === s.class && m.section === s.section)) },
      messages: { ...msgs, queued: queueDepth() },
      recent_applications: all('SELECT id, app_no, student_name, class_applied, status, created_at FROM applications ORDER BY id DESC LIMIT 5'),
      recent_payments: all(`SELECT i.id, i.title, i.amount, i.paid_at, i.method, s.name AS student_name, s.class FROM invoices i
                            JOIN students s ON s.id = i.student_id WHERE i.status = 'paid' ORDER BY i.paid_at DESC LIMIT 5`),
      // Fee collection per class, in the school's own class order.
      fees_by_class: (() => {
        const rows = Object.fromEntries(all(`SELECT s.class,
            COALESCE(SUM(CASE WHEN i.status = 'paid' THEN i.amount END), 0) AS collected,
            COALESCE(SUM(i.amount), 0) AS total
          FROM invoices i JOIN students s ON s.id = i.student_id
          WHERE i.status != 'cancelled' GROUP BY s.class`).map((r) => [r.class, r]));
        return s.classes.filter((c) => rows[c]).map((c) => rows[c]);
      })(),
      to_send: manualCount(),
    });
  });

  // 01 Admission
  staff.get('/applications', admin, (req, res) => {
    const status = req.query.status;
    res.json(all(`SELECT a.*, s.adm_no FROM applications a LEFT JOIN students s ON s.id = a.student_id
                  ${status ? 'WHERE a.status = ?' : ''} ORDER BY a.id DESC LIMIT 500`, ...(status ? [status] : [])));
  });
  staff.patch('/applications/:id', admin, (req, res) => { svc.updateApplicationStatus(id(req), req.body.status, req.body.notes); res.json({ ok: true }); });
  staff.post('/applications/:id/approve', admin, (req, res) => res.json(svc.approveApplication(id(req), req.body)));

  // Students
  staff.get('/students', (req, res) => {
    const where = ['1 = 1'];
    const p = [];
    if (req.query.class) { where.push('class = ?'); p.push(req.query.class); }
    if (req.query.section) { where.push('section = ?'); p.push(req.query.section); }
    if (req.query.q) { where.push('(name LIKE ? OR adm_no LIKE ? OR parent_mobile LIKE ?)'); p.push(...Array(3).fill(`%${req.query.q}%`)); }
    if (req.query.active !== 'all') where.push('active = 1');
    res.json(all(`SELECT * FROM students WHERE ${where.join(' AND ')} ORDER BY class, section, CAST(roll_no AS INTEGER), name LIMIT 2000`, ...p));
  });
  staff.post('/students', admin, (req, res) => res.json(svc.createStudent(req.body)));
  staff.put('/students/:id', admin, (req, res) => res.json(svc.updateStudent(id(req), req.body)));
  staff.post('/students/import', admin, (req, res) => {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    const errors = [];
    let created = 0;
    rows.forEach((r, i) => {
      try { svc.createStudent(r); created++; } catch (e) { errors.push(`Row ${i + 2}: ${e.message}`); }
    });
    res.json({ created, errors });
  });

  // 02 Fees
  staff.get('/fees/plans', admin, (req, res) => {
    res.json(all(`SELECT p.*, COUNT(i.id) AS invoices,
        COUNT(CASE WHEN i.status = 'paid' THEN 1 END) AS paid,
        COALESCE(SUM(CASE WHEN i.status = 'paid' THEN i.amount END), 0) AS collected,
        COALESCE(SUM(CASE WHEN i.status = 'unpaid' THEN i.amount END), 0) AS pending
      FROM fee_plans p LEFT JOIN invoices i ON i.plan_id = p.id GROUP BY p.id ORDER BY p.due_date DESC, p.id DESC`));
  });
  staff.post('/fees/plans', admin, (req, res) => res.json(svc.createFeePlan(req.body)));
  staff.get('/fees/invoices', admin, (req, res) => {
    const where = ["i.status != 'cancelled'"];
    const p = [];
    if (req.query.status === 'overdue') { where.push("i.status = 'unpaid' AND i.due_date < ?"); p.push(todayIST()); } else if (req.query.status) { where.push('i.status = ?'); p.push(req.query.status); }
    if (req.query.plan) { where.push('i.plan_id = ?'); p.push(Number(req.query.plan)); }
    if (req.query.class) { where.push('s.class = ?'); p.push(req.query.class); }
    if (req.query.q) { where.push('(s.name LIKE ? OR s.adm_no LIKE ? OR i.receipt_no LIKE ?)'); p.push(...Array(3).fill(`%${req.query.q}%`)); }
    res.json(all(`SELECT i.id, i.title, i.amount, i.due_date, i.status, i.token, i.paid_at, i.method, i.reference, i.receipt_no, i.reminders_sent,
                    s.name AS student_name, s.adm_no, s.class, s.section, s.parent_mobile
                  FROM invoices i JOIN students s ON s.id = i.student_id WHERE ${where.join(' AND ')}
                  ORDER BY i.status = 'paid', i.due_date, s.class, s.name LIMIT 2000`, ...p));
  });
  staff.post('/fees/invoices/:id/pay', admin, (req, res) => res.json(svc.recordPayment(id(req), req.body)));
  staff.post('/fees/invoices/:id/cancel', admin, (req, res) => { svc.cancelInvoice(id(req)); res.json({ ok: true }); });
  staff.post('/fees/invoices/:id/remind', admin, (req, res) => {
    const inv = svc.invoiceWithStudent("i.id = ? AND i.status = 'unpaid'", id(req));
    if (!inv) throw new UserError('Only unpaid fees can be reminded');
    svc.sendFeeReminder(inv);
    res.json({ ok: true });
  });
  staff.post('/fees/plans/:id/remind', admin, (req, res) => {
    const list = all(`SELECT i.*, s.name AS student_name, s.parent_mobile FROM invoices i JOIN students s ON s.id = i.student_id
                      WHERE i.plan_id = ? AND i.status = 'unpaid' AND s.active = 1`, id(req));
    list.forEach((inv) => svc.sendFeeReminder(inv));
    res.json({ sent: list.length });
  });

  // 03 Attendance
  staff.get('/attendance', (req, res) => {
    const date = String(req.query.date || todayIST());
    const { class: cls, section = 'A' } = req.query;
    const students = all(`SELECT s.id, s.name, s.roll_no, s.adm_no, s.gender, a.status, a.notified_at FROM students s
                          LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ?
                          WHERE s.class = ? AND s.section = ? AND s.active = 1 ORDER BY CAST(s.roll_no AS INTEGER), s.name`, date, cls, section);
    const session = one(`SELECT a.marked_at, u.name AS marked_by FROM attendance_sessions a LEFT JOIN users u ON u.id = a.marked_by
                         WHERE date = ? AND class = ? AND section = ?`, date, cls, section);
    res.json({ date, students, session, notify_time: settings().attendance_notify_time, today: todayIST() });
  });
  staff.post('/attendance', (req, res) => res.json(svc.saveAttendance({ ...req.body, userId: req.user.id })));
  staff.post('/attendance/notify-now', admin, (req, res) => res.json({ sent: svc.notifyAbsentees(todayIST()) }));

  // 04 Result
  staff.get('/exams', (req, res) => {
    res.json(all(`SELECT e.*, (SELECT COUNT(*) FROM students s WHERE s.class = e.class AND s.active = 1) AS students
                  FROM exams e ORDER BY e.id DESC`).map((e) => ({ ...e, subjects: JSON.parse(e.subjects) })));
  });
  staff.post('/exams', admin, (req, res) => res.json(svc.createExam(req.body)));
  staff.get('/exams/:id', (req, res) => {
    const exam = one('SELECT * FROM exams WHERE id = ?', id(req));
    if (!exam) throw new UserError('Exam not found', 404);
    const students = all('SELECT id, name, roll_no, adm_no, section FROM students WHERE class = ? AND active = 1 ORDER BY section, CAST(roll_no AS INTEGER), name', exam.class);
    const marks = all('SELECT student_id, subject, marks FROM marks WHERE exam_id = ?', exam.id);
    res.json({ ...exam, subjects: JSON.parse(exam.subjects), students: students.map((s) => ({ ...s, result: svc.studentResult(exam, s.id) })), marks });
  });
  staff.put('/exams/:id/marks', (req, res) => {
    const exam = one('SELECT published_at FROM exams WHERE id = ?', id(req));
    if (exam?.published_at && req.user.role !== 'admin') throw new UserError('This result is already published', 403);
    svc.saveMarks(id(req), req.body.rows);
    res.json({ ok: true });
  });
  staff.post('/exams/:id/publish', admin, (req, res) => res.json(svc.publishExam(id(req))));
  staff.delete('/exams/:id', admin, (req, res) => {
    if (!run('DELETE FROM exams WHERE id = ? AND published_at IS NULL', id(req)).changes) throw new UserError('Published results cannot be deleted');
    res.json({ ok: true });
  });

  // 05 Notice
  staff.get('/notices', admin, (req, res) => {
    res.json(all('SELECT n.*, u.name AS sent_by FROM notices n LEFT JOIN users u ON u.id = n.created_by ORDER BY n.id DESC LIMIT 200')
      .map((n) => ({ ...n, stats: refStats(`notice:${n.id}`) })));
  });
  staff.post('/notices', admin, (req, res) => res.json(svc.sendNotice({ ...req.body, isPublic: req.body.public !== false, userId: req.user.id })));
  staff.get('/notices/:id/stats', admin, (req, res) => res.json(refStats(`notice:${id(req)}`)));
  staff.get('/notices/audience', admin, (req, res) => {
    const a = req.query.audience || 'all';
    res.json(one(`SELECT COUNT(DISTINCT parent_mobile) AS n FROM students WHERE active = 1 ${a === 'all' ? '' : 'AND class = ?'}`, ...(a === 'all' ? [] : [a])));
  });

  // WhatsApp outbox
  staff.get('/messages', admin, (req, res) => {
    const where = ['1 = 1'];
    const p = [];
    if (req.query.status) { where.push('status = ?'); p.push(req.query.status); }
    if (req.query.kind) { where.push('kind = ?'); p.push(req.query.kind); }
    if (req.query.q) { where.push('(to_mobile LIKE ? OR preview LIKE ?)'); p.push(`%${req.query.q}%`, `%${req.query.q}%`); }
    // Waiting-to-send messages oldest first, so the office works down the list in order.
    const order = req.query.status === 'manual' ? 'id ASC' : 'id DESC';
    res.json(all(`SELECT id, to_mobile, kind, preview, document_name, document_url, status, error, attempts, created_at, sent_at
                  FROM messages WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 300`, ...p)
      .map((m) => ({ ...m, phone_link: phoneLink(m) })));
  });
  staff.post('/messages/:id/sent', admin, (req, res) => res.json({ ok: markSentByPhone(id(req)) }));
  staff.post('/messages/:id/retry', admin, (req, res) => res.json({ ok: retryMessage(id(req)) }));
  staff.get('/templates', admin, (req, res) => res.json(Object.entries(TEMPLATES).map(([name, t]) => ({ name, ...t }))));

  // Settings & users
  const EDITABLE = [...Object.keys(DEFAULT_SETTINGS)];
  staff.get('/settings', admin, (req, res) => {
    const s = settings();
    res.json(Object.fromEntries(EDITABLE.map((k) => [k, s[k]])));
  });
  staff.put('/settings', admin, (req, res) => {
    for (const [k, v] of Object.entries(req.body ?? {})) {
      if (!EDITABLE.includes(k)) continue;
      let value = v;
      if (['hero_images', 'gallery_images'].includes(k)) {
        const list = (Array.isArray(v) ? v : []).map(String).filter(isImagePath).slice(0, 40);
        value = JSON.stringify(list);
      } else if (k === 'facilities') {
        const list = (Array.isArray(v) ? v : []).slice(0, 24).map((f) => ({
          title: String(f.title ?? '').trim().slice(0, 60),
          text: String(f.text ?? '').trim().slice(0, 240),
          ...(isImagePath(f.image) ? { image: f.image } : { icon: ['library', 'lab', 'sports', 'shield', 'bus', 'music', 'star'].includes(f.icon) ? f.icon : 'star' }),
        })).filter((f) => f.title);
        value = JSON.stringify(list);
      } else if (k === 'site_theme') {
        if (!['ink-brass', 'maroon-brass', 'forest-brass', 'slate-champagne'].includes(v)) throw new UserError('Unknown colour theme');
      } else if (['logo', 'about_image', 'principal_photo'].includes(k)) {
        value = v === '' || isImagePath(v) ? v : (() => { throw new UserError('Invalid image'); })();
      } else if (['classes', 'sections', 'default_subjects'].includes(k)) {
        const list = (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean);
        if (!list.length) throw new UserError(`${k} cannot be empty`);
        value = JSON.stringify(list);
      } else if (k === 'admissions_open') value = v ? '1' : '0';
      else if (/_time$/.test(k) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v))) throw new UserError('Times must be HH:MM, e.g. 10:00');
      else if (k === 'fee_reminder_offsets' && !/^\s*-?\d+(\s*,\s*-?\d+)*\s*$/.test(String(v))) throw new UserError('Reminder days must be numbers like 3,0,-3');
      run('UPDATE settings SET value = ? WHERE key = ?', String(value).slice(0, 12000), k);
    }
    res.json({ ok: true });
  });
  // Photo upload for the website: JPEG/PNG/WebP up to 8 MB, checked by content, not name.
  staff.post('/uploads', admin, (req, res) => {
    const m = String(req.body?.data ?? '').match(/^data:[^;]+;base64,(.+)$/);
    if (!m) throw new UserError('Please choose a photo');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 8 * 1024 * 1024) throw new UserError('Photo is too large (max 8 MB)');
    const ext = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpg'
      : buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
        : buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) throw new UserError('Only JPG, PNG or WebP photos');
    const dir = path.join(config.dataDir, 'uploads');
    fs.mkdirSync(dir, { recursive: true });
    const name = `${crypto.randomBytes(9).toString('base64url')}.${ext}`;
    fs.writeFileSync(path.join(dir, name), buf);
    res.json({ url: `/uploads/${name}` });
  });

  staff.get('/users', admin, (req, res) => res.json(all('SELECT id, name, username, role, active, created_at FROM users ORDER BY id')));
  staff.post('/users', admin, (req, res) => {
    const { name, username, password, role } = req.body;
    if (!name || !username || String(password ?? '').length < 8) throw new UserError('Name, username and a password of 8+ characters are needed');
    if (one('SELECT 1 FROM users WHERE username = ?', username)) throw new UserError('That username is taken');
    run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', String(name).slice(0, 80), String(username).trim().slice(0, 40),
      hashPassword(password), role === 'admin' ? 'admin' : 'teacher');
    res.json({ ok: true });
  });
  staff.put('/users/:id', admin, (req, res) => {
    const u = one('SELECT * FROM users WHERE id = ?', id(req));
    if (!u) throw new UserError('User not found', 404);
    if (req.body.password !== undefined) {
      if (String(req.body.password).length < 8) throw new UserError('Password must be 8+ characters');
      run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password), u.id);
    }
    if (req.body.active !== undefined) {
      if (u.id === req.user.id && !req.body.active) throw new UserError('You cannot switch off your own login');
      run('UPDATE users SET active = ? WHERE id = ?', req.body.active ? 1 : 0, u.id);
    }
    res.json({ ok: true });
  });
  staff.put('/me/password', (req, res) => {
    const u = one('SELECT * FROM users WHERE id = ?', req.user.id);
    if (!checkPassword(req.body.current ?? '', u.password_hash)) throw new UserError('Current password is wrong');
    if (String(req.body.password ?? '').length < 8) throw new UserError('New password must be 8+ characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(req.body.password), u.id);
    res.json({ ok: true });
  });

  app.use('/api/staff', staff);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Built frontend (npm run build) with SPA fallback.
  const dist = path.resolve('dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
