// Fills an empty database with a demo school (the one in the reel) for showing to clients.
// Usage: npm run seed:demo        (refuses if students already exist)
import { openDb, one, run, all } from './db.js';
import { ensureAdmin, hashPassword } from './auth.js';
import * as svc from './services.js';
import { todayIST, addDays } from './time.js';

openDb();
if (one('SELECT COUNT(*) AS n FROM students').n > 0) {
  console.error('This database already has students. Demo data is only for an empty database.');
  process.exit(1);
}
const generated = ensureAdmin();

const set = (k, v) => run('UPDATE settings SET value = ? WHERE key = ?', v, k);
// Neutral placeholders: this demo is shown to many schools, so nothing here
// may look like a real school's name, people or results.
set('school_name', 'Your School Name');
set('city', 'Your City');
set('tagline', 'Your school’s tagline goes here.');
set('address', 'Your school address, Your City');
set('phone', '+91 XXXXX XXXXX');
set('email', 'office@yourschool.in');
set('upi_id', 'yourschool@upi');
set('principal', 'Principal');
set('app_prefix', 'APP');
set('affiliation', 'Board · Medium of instruction');
set('school_timing', 'School timing');
set('principal_name', 'Principal’s Name');
set('principal_message', 'This is where the principal welcomes parents and shares what the school stands for. Replace this text, and add the principal’s photo, from Admin → Website.');

if (!one("SELECT 1 FROM users WHERE username = 'teacher'")) {
  run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', 'Class Teacher (demo)', 'teacher', hashPassword('teacher-demo-1'), 'teacher');
}

const FIRST_M = ['Aarav', 'Ishaan', 'Rohan', 'Vihaan', 'Arjun', 'Sai', 'Om', 'Krishna', 'Aditya', 'Yash', 'Atharva', 'Shlok', 'Pranav', 'Rudra', 'Kabir'];
const FIRST_F = ['Aanya', 'Meera', 'Sara', 'Ananya', 'Diya', 'Gauri', 'Isha', 'Kavya', 'Sanika', 'Shravani', 'Tanvi', 'Riya', 'Pari', 'Anvi', 'Saee'];
const LAST = ['Patil', 'Deshmukh', 'Kulkarni', 'Jadhav', 'Shinde', 'Khan', 'More', 'Pawar', 'Joshi', 'Deshpande', 'Gaikwad', 'Kale', 'Shaikh', 'Bhosale', 'Wagh'];

let seq = 0;
const mobile = () => `9${String(800000000 + (seq++ * 7919) % 199999999).padStart(9, '0')}`;
const dobFor = (cls) => {
  const age = { Nursery: 3, LKG: 4, UKG: 5 }[cls] ?? Number(cls) + 5;
  return `${2026 - age}-${String((seq % 12) + 1).padStart(2, '0')}-${String((seq % 27) + 1).padStart(2, '0')}`;
};

// The six students from the reel, in Class 5-A.
const reel = [
  ['Aanya Deshmukh', 'F'], ['Aarav Patil', 'M'], ['Ishaan Kulkarni', 'M'], ['Meera Jadhav', 'F'], ['Rohan Shinde', 'M'], ['Sara Khan', 'F'],
];

const classes = ['Nursery', 'LKG', 'UKG', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
let k = 0;
for (const cls of classes) {
  for (const section of ['A', 'B']) {
    if (['Nursery', 'LKG', 'UKG'].includes(cls) && section === 'B') continue;
    const list = cls === '5' && section === 'A' ? reel
      : Array.from({ length: 8 }, () => {
        // Skip the reel's names so each of them exists only once, in 5-A.
        let name;
        let f;
        do {
          k++;
          f = k % 2 === 0;
          name = `${(f ? FIRST_F : FIRST_M)[k % 15]} ${LAST[(k * 7) % 15]}`;
        } while (reel.some(([r]) => r === name));
        return [name, f ? 'F' : 'M'];
      });
    for (const [name, gender] of list) {
      const last = name.split(' ')[1];
      svc.createStudent({
        name, gender, class: cls, section, dob: name === 'Aarav Patil' ? '2016-08-14' : dobFor(cls),
        parent_name: `Mr. ${last}`, parent_mobile: mobile(), address: 'Parbhani',
      });
    }
  }
}

// Fees: Term 1 (mostly paid) and Term 2 (due 15 Jan, mostly unpaid).
const amount = (c) => ({ Nursery: 8000, LKG: 8500, UKG: 9000 }[c] ?? 10000 + Number(c) * 500);
for (const cls of classes) {
  svc.createFeePlan({ title: 'Term 1 fees', class: cls, amount: amount(cls), due_date: '2026-07-15' });
  svc.createFeePlan({ title: 'Term 2 fees', class: cls, amount: amount(cls), due_date: '2027-01-15' });
}
const term1 = all(`SELECT i.id FROM invoices i JOIN fee_plans p ON p.id = i.plan_id WHERE p.title = 'Term 1 fees'`);
term1.forEach((inv, i) => { if (i % 9 !== 0) svc.recordPayment(inv.id, { method: i % 3 ? 'UPI' : 'Cash', reference: i % 3 ? `UPI${4100000 + i}` : '' }); });
const term2 = all(`SELECT i.id FROM invoices i JOIN fee_plans p ON p.id = i.plan_id WHERE p.title = 'Term 2 fees'`);
term2.forEach((inv, i) => { if (i % 4 === 0) svc.recordPayment(inv.id, { method: 'UPI', reference: `UPI${5200000 + i}` }); });

// Yesterday's attendance for every class, a few absentees.
const yesterday = addDays(todayIST(), -1);
for (const { class: cls, section } of all('SELECT DISTINCT class, section FROM students')) {
  const students = all('SELECT id FROM students WHERE class = ? AND section = ?', cls, section);
  svc.saveAttendance({ date: yesterday, class: cls, section, entries: students.map((s, i) => ({ student_id: s.id, status: i === 3 ? 'A' : 'P' })) });
}
run('UPDATE attendance SET notified_at = datetime(\'now\', \'-1 day\') WHERE date = ? AND status = \'A\'', yesterday);

// Class 5 result (Aarav: 92 88 90 94 91 → 91%, as in the reel), published.
const subjects = ['English', 'Maths', 'Science', 'Marathi', 'Hindi'].map((name) => ({ name, max: 100 }));
const exam = svc.createExam({ name: 'Half-Yearly Exam 2026', class: '5', subjects });
const rows = [];
all("SELECT id, name FROM students WHERE class = '5'").forEach((st, i) => {
  const marks = st.name === 'Aarav Patil' ? [92, 88, 90, 94, 91] : subjects.map((_, j) => 55 + ((i * 13 + j * 7) % 44));
  subjects.forEach((s, j) => rows.push({ student_id: st.id, subject: s.name, marks: marks[j] }));
});
svc.saveMarks(exam.id, rows);
svc.publishExam(exam.id);
svc.createExam({ name: 'Unit Test 3', class: '5', subjects });

// A few new admission enquiries.
for (const [student_name, class_applied, gender] of [['Shravani More', '1', 'F'], ['Kabir Shaikh', 'LKG', 'M'], ['Tanvi Pawar', '6', 'F'], ['Yash Wagh', 'Nursery', 'M']]) {
  svc.submitApplication({ student_name, class_applied, gender, parent_name: `Mr. ${student_name.split(' ')[1]}`, parent_mobile: mobile(), dob: '2020-05-10' });
}

svc.sendNotice({ title: 'Sample notice: the school’s notices appear here', body: 'Every notice also reaches parents on WhatsApp in one click.' });

console.log(`Demo school ready: ${one('SELECT COUNT(*) AS n FROM students').n} students, ${one('SELECT COUNT(*) AS n FROM invoices').n} fees, ${one('SELECT COUNT(*) AS n FROM messages').n} WhatsApp messages in the outbox.`);
if (generated) console.log(`Admin login → username: admin   password: ${generated}`);
console.log('Teacher login → username: teacher   password: teacher-demo-1');
