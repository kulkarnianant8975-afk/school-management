import crypto from 'node:crypto';
import { config } from './config.js';
import { run, settings } from './db.js';

async function api(path, { method = 'GET', json } = {}) {
  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method,
    headers: { Authorization: `Basic ${auth}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Razorpay ${res.status}: ${data.error?.description ?? 'request failed'}`);
  return data;
}

/** Returns the Razorpay payment page for an invoice, creating it once. */
export async function paymentLinkFor(inv) {
  if (inv.rzp_link_url) return inv.rzp_link_url;
  const s = settings();
  const link = await api('payment_links', {
    method: 'POST',
    json: {
      amount: inv.amount * 100,
      currency: 'INR',
      accept_partial: false,
      description: `${inv.title} · ${inv.student_name} (${inv.adm_no})`.slice(0, 2048),
      reference_id: `INV-${inv.id}-${Date.now().toString(36)}`,
      customer: { name: inv.parent_name || inv.student_name, contact: `+91${inv.parent_mobile}` },
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: { invoice_id: String(inv.id), school: s.school_name },
      callback_url: `${config.baseUrl}/pay/${inv.token}?done=1`,
      callback_method: 'get',
    },
  });
  run('UPDATE invoices SET rzp_link_id = ?, rzp_link_url = ? WHERE id = ?', link.id, link.short_url, inv.id);
  return link.short_url;
}

/** Asks Razorpay whether the link was paid; returns the payment id or null. */
export async function paidPaymentId(linkId) {
  const link = await api(`payment_links/${linkId}`);
  if (link.status !== 'paid') return null;
  return link.payments?.find((p) => p.status === 'captured')?.payment_id ?? link.payments?.[0]?.payment_id ?? 'razorpay';
}

export function verifyWebhook(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
