import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','teacher')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  app_no TEXT NOT NULL UNIQUE,
  student_name TEXT NOT NULL,
  dob TEXT,
  gender TEXT,
  class_applied TEXT NOT NULL,
  parent_name TEXT,
  parent_mobile TEXT NOT NULL,
  email TEXT,
  address TEXT,
  previous_school TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','approved','rejected')),
  notes TEXT,
  student_id INTEGER REFERENCES students(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY,
  adm_no TEXT NOT NULL UNIQUE,
  roll_no TEXT,
  name TEXT NOT NULL,
  dob TEXT,
  gender TEXT,
  class TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'A',
  parent_name TEXT,
  parent_mobile TEXT NOT NULL,
  address TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS students_class ON students(class, section);

CREATE TABLE IF NOT EXISTS fee_plans (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  class TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id),
  plan_id INTEGER REFERENCES fee_plans(id),
  title TEXT NOT NULL,
  amount INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid','cancelled')),
  token TEXT NOT NULL UNIQUE,
  paid_at TEXT,
  method TEXT,
  reference TEXT,
  receipt_no TEXT UNIQUE,
  rzp_link_id TEXT,
  rzp_link_url TEXT,
  reminders_sent TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, plan_id)
);

CREATE TABLE IF NOT EXISTS attendance (
  date TEXT NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id),
  status TEXT NOT NULL CHECK (status IN ('P','A','L')),
  notified_at TEXT,
  PRIMARY KEY (date, student_id)
);

CREATE TABLE IF NOT EXISTS attendance_sessions (
  date TEXT NOT NULL,
  class TEXT NOT NULL,
  section TEXT NOT NULL,
  marked_by INTEGER REFERENCES users(id),
  marked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (date, class, section)
);

CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  class TEXT NOT NULL,
  subjects TEXT NOT NULL,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS marks (
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  subject TEXT NOT NULL,
  marks REAL,
  PRIMARY KEY (exam_id, student_id, subject)
);

CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all',
  public INTEGER NOT NULL DEFAULT 1,
  recipients INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  to_mobile TEXT NOT NULL,
  kind TEXT NOT NULL,
  params TEXT NOT NULL,
  preview TEXT NOT NULL,
  document_url TEXT,
  document_name TEXT,
  ref TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','manual','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at TEXT NOT NULL DEFAULT (datetime('now')),
  error TEXT,
  wa_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS messages_status ON messages(status, id);
CREATE INDEX IF NOT EXISTS messages_ref ON messages(ref);

CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
`;

export const DEFAULT_SETTINGS = {
  school_name: 'Your School Name',
  city: 'Your City',
  tagline: 'Your school’s tagline goes here.',
  session: '2027–28',
  admissions_open: '1',
  app_prefix: 'APP',
  adm_prefix: 'ADM',
  receipt_prefix: 'RCPT',
  phone: '',
  email: '',
  address: '',
  principal: 'Principal',
  upi_id: '',
  classes: JSON.stringify(['Nursery', 'LKG', 'UKG', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']),
  sections: JSON.stringify(['A', 'B']),
  default_subjects: JSON.stringify(['English', 'Maths', 'Science', 'Marathi', 'Hindi']),
  attendance_notify_time: '10:00',
  fee_reminder_time: '09:00',
  // Days relative to the due date: 3 days before, on the day, 3 days after.
  fee_reminder_offsets: '3,0,-3',
  pass_percent: '35',
  // ── Public website content (Admin → Website) ──
  site_theme: 'ink-brass',
  affiliation: '',
  established: '',
  school_timing: '',
  logo: '',
  hero_title: '',
  hero_subtitle: '',
  hero_images: JSON.stringify(['/images/children-group.jpg', '/images/classroom.jpg', '/images/young-class.jpg']),
  about_text: 'Write a few lines about your school here: when it started, what it believes in and what makes it special for children and parents.',
  about_image: '/images/uniform-boys.jpg',
  principal_name: '',
  principal_message: '',
  principal_photo: '',
  stat_students: '',
  stat_teachers: '',
  stat_years: '',
  stat_result: '',
  facilities: JSON.stringify([{"title": "Smart Classrooms", "text": "Bright classrooms with digital teaching aids.", "image": "/images/smart-class.jpg"}, {"title": "Computer Lab", "text": "Hands-on computer practice for students.", "image": "/images/computer-lab.jpg"}, {"title": "School Transport", "text": "Safe pick-up and drop for students.", "image": "/images/school-bus.jpg"}, {"title": "Caring Teachers", "text": "Teachers who guide every child personally.", "image": "/images/teacher.jpg"}, {"title": "Library", "text": "Books for reading, reference and projects.", "icon": "library"}, {"title": "Science Lab", "text": "Experiments that make science real.", "icon": "lab"}, {"title": "Sports & Activities", "text": "Games, yoga, art, dance and music.", "icon": "sports"}, {"title": "Safety", "text": "Secure campus and first aid.", "icon": "shield"}]),
  gallery_images: JSON.stringify(['/images/children-group.jpg', '/images/classroom.jpg', '/images/smart-class.jpg', '/images/computer-lab.jpg', '/images/teacher.jpg', '/images/uniform-boys.jpg', '/images/young-class.jpg', '/images/school-bus.jpg']),
};

let db;

export function openDb(file = config.dbFile) {
  if (file !== ':memory:') fs.mkdirSync(config.dataDir, { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) ins.run(k, v);
  return db;
}

export const getDb = () => db ?? openDb();

export const all = (sql, ...p) => getDb().prepare(sql).all(...p);
export const one = (sql, ...p) => getDb().prepare(sql).get(...p);
export const run = (sql, ...p) => getDb().prepare(sql).run(...p);

export function tx(fn) {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

export function settings() {
  const s = Object.fromEntries(all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
  return {
    ...s,
    classes: JSON.parse(s.classes),
    sections: JSON.parse(s.sections),
    default_subjects: JSON.parse(s.default_subjects),
    hero_images: JSON.parse(s.hero_images),
    facilities: JSON.parse(s.facilities),
    gallery_images: JSON.parse(s.gallery_images),
    admissions_open: s.admissions_open === '1',
    // Older theme names map onto the premium themes.
    site_theme: ({ 'navy-gold': 'ink-brass', 'maroon-gold': 'maroon-brass', 'green-gold': 'forest-brass', 'royal-orange': 'slate-champagne' })[s.site_theme] ?? s.site_theme,
  };
}

/** Next number in a named sequence, e.g. application numbers. */
export function nextCounter(name, start = 1) {
  run('INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = value + 1', name, start);
  return one('SELECT value FROM counters WHERE name = ?', name).value;
}

export const pad = (n, w = 4) => String(n).padStart(w, '0');
