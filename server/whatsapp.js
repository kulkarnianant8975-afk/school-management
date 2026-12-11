import crypto from 'node:crypto';
import { config } from './config.js';

export class WhatsAppError extends Error {
  constructor(status, error) {
    super(`WhatsApp API ${status}: ${error?.message ?? 'unknown error'}${error?.error_data?.details ? ` (${error.error_data.details})` : ''}`);
    this.status = status;
    this.code = error?.code;
  }
  /** Errors that will not succeed on retry (bad number, template missing, auth). */
  get permanent() { return this.status === 400 || this.status === 401 || this.status === 403 || this.status === 404; }
}

/** 10-digit Indian mobile → 91XXXXXXXXXX. Returns null when it is not a valid mobile. */
export function normaliseMobile(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1)
      : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
}

async function graph(body) {
  const w = config.whatsapp;
  const res = await fetch(`https://graph.facebook.com/${w.graphVersion}/${w.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${w.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...body }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new WhatsAppError(res.status, data.error);
  return data;
}

const clean = (p) => String(p ?? '').replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').slice(0, 1000) || '-';

/**
 * Sends one queued message. Returns the WhatsApp message id ("dry-…" when no keys are set).
 * Template mode uses an approved template named after the message kind; text mode sends
 * the preview text (only delivered inside the 24-hour window, for testing).
 */
export async function deliver(msg) {
  if (config.whatsapp.dryRun) return `dry-${crypto.randomUUID()}`;
  const to = msg.to_mobile;
  if (config.whatsapp.mode === 'text') {
    const r = await graph({ to, type: 'text', text: { body: msg.preview.slice(0, 4096), preview_url: true } });
    if (msg.document_url) {
      await graph({ to, type: 'document', document: { link: msg.document_url, filename: msg.document_name } });
    }
    return r.messages?.[0]?.id;
  }
  const components = [];
  if (msg.document_url) {
    components.push({ type: 'header', parameters: [{ type: 'document', document: { link: msg.document_url, filename: msg.document_name } }] });
  }
  const params = JSON.parse(msg.params);
  if (params.length) components.push({ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clean(p) })) });
  const r = await graph({
    to,
    type: 'template',
    template: { name: msg.kind, language: { code: config.whatsapp.templateLang }, components },
  });
  return r.messages?.[0]?.id;
}
