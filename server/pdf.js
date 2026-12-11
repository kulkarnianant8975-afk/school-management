import PDFDocument from 'pdfkit';
import { settings } from './db.js';
import { prettyDate } from './time.js';
import { gradeFor } from './services.js';

const BLUE = '#1652F0';
const INK = '#0F172A';
const MUTED = '#64748B';
const LINE = '#E2E8F0';

// Built-in PDF fonts have no ₹ sign, so amounts print as "Rs. 12,500".
const rs = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n) => `${n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' : ''}` : ''}${n % 100 ? two(n % 100) : ''}`;

/** 12500 → "Twelve Thousand Five Hundred" (Indian system: lakh, crore). */
export function amountInWords(num) {
  let n = Math.floor(Number(num) || 0);
  if (n === 0) return 'Zero';
  const parts = [];
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand']]) {
    const chunk = Math.floor(n / size);
    if (chunk) { parts.push(`${chunk < 1000 ? three(chunk) : amountInWords(chunk)} ${name}`); n %= size; }
  }
  if (n) parts.push(three(n));
  return parts.join(' ');
}

function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function header(doc, s, title) {
  const { width } = doc.page;
  doc.rect(0, 0, width, 96).fill(BLUE);
  doc.circle(70, 48, 22).fill('#FFFFFF');
  doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(20).text(s.school_name.charAt(0).toUpperCase(), 48, 37, { width: 44, align: 'center' });
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text(s.school_name, 104, 30, { width: width - 300 });
  doc.font('Helvetica').fontSize(9).fillColor('#DBE6FF')
    .text(s.address || s.city, 104, 53, { width: width - 310, lineBreak: false, ellipsis: true });
  if (s.phone || s.email) doc.text([s.phone && `Ph: ${s.phone}`, s.email].filter(Boolean).join('  ·  '), 104, 66, { width: width - 310, lineBreak: false, ellipsis: true });
  doc.font('Helvetica-Bold').fontSize(11).fillColor('#FFFFFF').text(title.toUpperCase(), width - 200, 40, { width: 160, align: 'right', characterSpacing: 1.5 });
  doc.fillColor(INK);
}

function field(doc, label, value, x, y, w) {
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(label.toUpperCase(), x, y, { width: w, characterSpacing: 0.6 });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(value || '-', x, y + 12, { width: w });
}

function footer(doc, text) {
  const { width, height } = doc.page;
  doc.moveTo(40, height - 70).lineTo(width - 40, height - 70).strokeColor(LINE).stroke();
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(text, 40, height - 58, { width: width - 80, align: 'center' });
}

/** Fee receipt for a paid invoice (joined with its student). */
export function receiptPdf(inv) {
  const s = settings();
  const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 40, info: { Title: `Fee Receipt ${inv.receipt_no}` } });
  const { width } = doc.page;
  header(doc, s, 'Fee Receipt');

  let y = 120;
  const col = (width - 80) / 3;
  field(doc, 'Receipt No', inv.receipt_no, 40, y, col);
  field(doc, 'Date', prettyDate((inv.paid_at || '').slice(0, 10), true), 40 + col, y, col);
  field(doc, 'Payment', [inv.method, inv.reference].filter(Boolean).join(' · '), 40 + col * 2, y, col);
  y += 44;
  field(doc, 'Student', inv.student_name, 40, y, col);
  field(doc, 'Admission No', inv.adm_no, 40 + col, y, col);
  field(doc, 'Class', `${inv.class}-${inv.section}${inv.roll_no ? `  ·  Roll ${inv.roll_no}` : ''}`, 40 + col * 2, y, col);

  y += 56;
  doc.roundedRect(40, y, width - 80, 74, 8).fillAndStroke('#F5F8FF', '#D6E2FF');
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('PARTICULARS', 56, y + 14);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text(inv.title, 56, y + 28, { width: width - 300 });
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`Due ${prettyDate(inv.due_date, true)}`, 56, y + 48);
  doc.fillColor(BLUE).font('Helvetica-Bold').fontSize(22).text(rs(inv.amount), width - 260, y + 24, { width: 204, align: 'right' });

  y += 88;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('Amount in words: ', 40, y, { continued: true })
    .fillColor(INK).font('Helvetica-Bold').text(`Rupees ${amountInWords(inv.amount)} Only`);

  // PAID stamp
  doc.save().rotate(-12, { origin: [width - 120, y + 10] });
  doc.roundedRect(width - 175, y - 8, 110, 38, 6).lineWidth(2.5).strokeColor('#16A34A').stroke();
  doc.fillColor('#16A34A').font('Helvetica-Bold').fontSize(20).text('PAID', width - 175, y + 2, { width: 110, align: 'center', characterSpacing: 3 });
  doc.restore();

  footer(doc, `This is a computer-generated receipt and needs no signature.  ·  ${s.school_name}, ${s.city}`);
  return toBuffer(doc);
}

/** Report card for one student and one exam (result from services.studentResult). */
export function reportCardPdf({ exam, student, result }) {
  const s = settings();
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Report Card ${student.adm_no}` } });
  const { width } = doc.page;
  header(doc, s, 'Report Card');

  let y = 122;
  doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text(exam.name, 40, y);
  doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(`Session ${s.session}`, 40, y + 22);
  y += 52;
  const col = (width - 80) / 4;
  field(doc, 'Student', student.name, 40, y, col * 2);
  field(doc, 'Admission No', student.adm_no, 40 + col * 2, y, col);
  field(doc, 'Class', `${student.class}-${student.section}${student.roll_no ? ` · Roll ${student.roll_no}` : ''}`, 40 + col * 3, y, col);

  y += 56;
  const cols = [40, 300, 390, 470];
  doc.rect(40, y, width - 80, 28).fill(BLUE);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10);
  ['SUBJECT', 'MAX', 'MARKS', 'GRADE'].forEach((h, i) => doc.text(h, cols[i] + 12, y + 9, { width: i ? 70 : 240 }));
  y += 28;
  result.subjects.forEach((sub, i) => {
    if (i % 2) doc.rect(40, y, width - 80, 26).fill('#F5F8FF');
    const pct = sub.marks === null ? 0 : (sub.marks / sub.max) * 100;
    doc.fillColor(INK).font('Helvetica').fontSize(11);
    doc.text(sub.name, cols[0] + 12, y + 8, { width: 240 });
    doc.text(String(sub.max), cols[1] + 12, y + 8, { width: 70 });
    doc.font('Helvetica-Bold').text(sub.marks === null ? '-' : String(sub.marks), cols[2] + 12, y + 8, { width: 70 });
    doc.font('Helvetica').text(sub.marks === null ? '-' : gradeFor(pct), cols[3] + 12, y + 8, { width: 70 });
    y += 26;
  });
  doc.moveTo(40, y).lineTo(width - 40, y).strokeColor(LINE).stroke();
  y += 10;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK);
  doc.text('Total', cols[0] + 12, y + 4);
  doc.text(String(result.max), cols[1] + 12, y + 4);
  doc.text(String(result.total), cols[2] + 12, y + 4);

  y += 40;
  doc.roundedRect(40, y, width - 80, 70, 10).fillAndStroke('#F5F8FF', '#D6E2FF');
  field(doc, 'Percentage', `${result.percent}%`, 60, y + 18, 150);
  field(doc, 'Grade', result.grade, 220, y + 18, 120);
  const ok = result.pass;
  doc.roundedRect(width - 190, y + 20, 130, 30, 15).fill(ok ? '#DCFCE7' : '#FEE2E2');
  doc.fillColor(ok ? '#15803D' : '#B91C1C').font('Helvetica-Bold').fontSize(12)
    .text(ok ? 'PASS' : 'NEEDS IMPROVEMENT', width - 190, y + 29, { width: 130, align: 'center' });

  y += 130;
  doc.fillColor(INK).font('Helvetica').fontSize(10);
  doc.moveTo(60, y + 30).lineTo(220, y + 30).strokeColor('#94A3B8').stroke();
  doc.moveTo(width - 220, y + 30).lineTo(width - 60, y + 30).stroke();
  doc.text('Class Teacher', 60, y + 36, { width: 160, align: 'center' });
  doc.text(s.principal || 'Principal', width - 220, y + 36, { width: 160, align: 'center' });

  footer(doc, `Computer-generated report card  ·  ${s.school_name}, ${s.city}`);
  return toBuffer(doc);
}
