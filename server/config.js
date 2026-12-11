import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Minimal .env loader so the app runs without extra dependencies.
const envFile = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const env = (k, d = '') => process.env[k] ?? d;
const dataDir = path.resolve(env('DATA_DIR', './data'));

function sessionSecret() {
  if (env('SESSION_SECRET')) return env('SESSION_SECRET');
  // Persist a generated secret so logins survive restarts.
  const file = path.join(dataDir, '.session-secret');
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  port: Number(env('PORT', '3000')),
  dataDir,
  dbFile: path.join(dataDir, 'school.sqlite'),
  // Public address of the site; used in WhatsApp links (pay, receipt, result).
  baseUrl: env('BASE_URL', 'http://localhost:3000').replace(/\/$/, ''),
  sessionSecret: sessionSecret(),
  secureCookies: env('BASE_URL', '').startsWith('https://'),
  adminPassword: env('ADMIN_PASSWORD'),
  timezone: 'Asia/Kolkata',
  whatsapp: {
    token: env('WHATSAPP_TOKEN'),
    phoneNumberId: env('WHATSAPP_PHONE_NUMBER_ID'),
    graphVersion: env('WHATSAPP_GRAPH_VERSION', 'v21.0'),
    // "template" (production: approved Meta templates), "text" (testing inside the 24 h window)
    mode: env('WHATSAPP_MODE', 'template'),
    templateLang: env('WHATSAPP_TEMPLATE_LANG', 'en'),
    get dryRun() { return !this.token || !this.phoneNumberId; },
    ratePerSecond: Number(env('WHATSAPP_RATE_PER_SECOND', '10')),
  },
  razorpay: {
    keyId: env('RAZORPAY_KEY_ID'),
    keySecret: env('RAZORPAY_KEY_SECRET'),
    webhookSecret: env('RAZORPAY_WEBHOOK_SECRET'),
    get enabled() { return Boolean(this.keyId && this.keySecret); },
  },
  disableWorker: env('DISABLE_WORKER') === '1',
};
