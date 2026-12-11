import { all, one, run } from './db.js';
import { config } from './config.js';
import { deliver, normaliseMobile, WhatsAppError } from './whatsapp.js';

/**
 * Every WhatsApp message the system sends. In production each one is a Meta
 * "utility" template with the same name and body; create them in WhatsApp Manager
 * exactly as written here (Meta does not allow a variable at the very start or end).
 */
export const TEMPLATES = {
  admission_received: {
    label: 'Admission form received',
    body: '✅ Admission form received!\nStudent: {{1}}\nClass: {{2}}\nApplication No: {{3}}\n\nOur office will contact you soon.\n— {{4}}\nDhanyavaad 🙏',
  },
  fee_reminder: {
    label: 'Fees reminder',
    body: '🔔 Fees Reminder\nStudent: {{1}}\n{{2}}: {{3}}\nDue date: {{4}}\n\nPay online via UPI: {{5}}\n— {{6}}\nDhanyavaad 🙏',
  },
  fee_receipt: {
    label: 'Fees receipt (PDF header)',
    header: 'document',
    body: '✅ Payment received: {{1}} for {{2}} ({{3}}).\nReceipt No: {{4}}. Your receipt is attached.\n— {{5}}\nDhanyavaad 🙏',
  },
  absent_alert: {
    label: 'Absent alert',
    body: 'Namaste, {{1}} aaj ({{2}}) school nahi {{3}}. Kripya school se sampark karein.\n— {{4}}\nDhanyavaad 🙏',
  },
  result_published: {
    label: 'Result published (PDF header)',
    header: 'document',
    body: '📄 {{1}} result is out.\nStudent: {{2}}\nTotal: {{3}}\nView online: {{4}}\n— {{5}}\nDhanyavaad 🙏',
  },
  school_notice: {
    label: 'School notice',
    body: '📢 Notice: {{1}}\n\n{{2}}\n\n— {{3}}\nDhanyavaad 🙏',
  },
};

export const fillTemplate = (kind, params) =>
  TEMPLATES[kind].body.replace(/\{\{(\d+)\}\}/g, (_, i) => String(params[Number(i) - 1] ?? ''));

/**
 * Puts a message in the queue. Returns the message id, or null when the mobile
 * number is not a valid Indian mobile (recorded as failed so the office can see it).
 */
export function enqueue({ to, kind, params, ref = null, document = null }) {
  if (!TEMPLATES[kind]) throw new Error(`Unknown message kind ${kind}`);
  const mobile = normaliseMobile(to);
  const preview = fillTemplate(kind, params);
  if (!mobile) {
    run(`INSERT INTO messages (to_mobile, kind, params, preview, ref, status, error)
         VALUES (?, ?, ?, ?, ?, 'failed', 'Invalid mobile number')`, String(to ?? ''), kind, JSON.stringify(params), preview, ref);
    return null;
  }
  // Without WhatsApp API keys the office sends each message from its own WhatsApp with one tap ("manual").
  const r = run(
    `INSERT INTO messages (to_mobile, kind, params, preview, document_url, document_name, ref, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    mobile, kind, JSON.stringify(params), preview, document?.url ?? null, document?.name ?? null, ref,
    config.whatsapp.dryRun ? 'manual' : 'queued',
  );
  return Number(r.lastInsertRowid);
}

const MAX_ATTEMPTS = 4;
let busy = false;

/** Sends up to one second's worth of queued messages. */
export async function sendQueued(limit = config.whatsapp.ratePerSecond) {
  if (busy || config.whatsapp.dryRun) return 0;
  busy = true;
  try {
    const batch = all(`SELECT * FROM messages WHERE status = 'queued' AND next_at <= datetime('now') ORDER BY id LIMIT ?`, limit);
    for (const msg of batch) {
      try {
        const waId = await deliver(msg);
        run(`UPDATE messages SET status = 'sent', wa_id = ?, error = NULL, attempts = attempts + 1, sent_at = datetime('now') WHERE id = ?`,
          waId ?? null, msg.id);
      } catch (err) {
        const attempts = msg.attempts + 1;
        const permanent = err instanceof WhatsAppError && err.permanent;
        if (permanent || attempts >= MAX_ATTEMPTS) {
          run(`UPDATE messages SET status = 'failed', attempts = ?, error = ? WHERE id = ?`, attempts, err.message.slice(0, 500), msg.id);
        } else {
          // Back off 1, 4, 9 minutes.
          run(`UPDATE messages SET attempts = ?, error = ?, next_at = datetime('now', ?) WHERE id = ?`,
            attempts, err.message.slice(0, 500), `+${attempts * attempts} minutes`, msg.id);
        }
      }
    }
    return batch.length;
  } finally {
    busy = false;
  }
}

/** Puts a failed message back in the queue (admin "Retry"). */
export function retryMessage(id) {
  return run(`UPDATE messages SET status = ?, attempts = 0, next_at = datetime('now'), error = NULL
              WHERE id = ? AND status = 'failed' AND to_mobile GLOB '91[6-9]*'`, config.whatsapp.dryRun ? 'manual' : 'queued', id).changes > 0;
}

export function refStats(ref) {
  return one(`SELECT COUNT(*) AS total,
      SUM(status = 'sent') AS sent,
      SUM(status = 'manual') AS manual,
      SUM(status = 'queued') AS queued,
      SUM(status = 'failed') AS failed
    FROM messages WHERE ref = ?`, ref);
}

/** The office pressed "Send on WhatsApp" for a message waiting to be sent by hand. */
export function markSentByPhone(id) {
  return run(`UPDATE messages SET status = 'sent', wa_id = 'phone', sent_at = datetime('now') WHERE id = ? AND status IN ('manual','failed')`, id).changes > 0;
}

export const manualCount = () => one(`SELECT COUNT(*) AS n FROM messages WHERE status = 'manual'`).n;

/** wa.me link that opens WhatsApp with the message typed in. PDFs go as a link. */
export function phoneLink(msg) {
  const text = msg.document_url ? `${msg.preview}\n\n📄 ${msg.document_name}: ${msg.document_url}` : msg.preview;
  return `https://api.whatsapp.com/send?phone=${msg.to_mobile}&text=${encodeURIComponent(text)}`;
}

export const queueDepth = () => one(`SELECT COUNT(*) AS n FROM messages WHERE status = 'queued'`).n;
