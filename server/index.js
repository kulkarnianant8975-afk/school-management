import { config } from './config.js';
import { openDb } from './db.js';
import { ensureAdmin } from './auth.js';
import { createApp } from './app.js';
import { startWorker } from './scheduler.js';

openDb();
const generated = ensureAdmin();
if (generated) {
  console.log(`\n  First admin login created →  username: admin   password: ${generated}\n  Change it in Settings → Staff logins.\n`);
}

createApp().listen(config.port, () => {
  console.log(`School manager on http://localhost:${config.port}  (public: ${config.baseUrl})`);
  console.log(`WhatsApp: ${config.whatsapp.dryRun ? 'not connected: office sends each message with one tap from WhatsApp outbox' : `live (${config.whatsapp.mode} mode)`}`);
  console.log(`Online payments: ${config.razorpay.enabled ? 'Razorpay on' : 'off (UPI QR + office marks paid)'}`);
});
if (!config.disableWorker) startWorker();
