import { one, run, settings } from './db.js';
import { sendQueued } from './messages.js';
import { notifyAbsentees, runFeeReminders } from './services.js';
import { todayIST, timeIST } from './time.js';

const log = (...a) => console.log(new Date().toISOString(), '[worker]', ...a);

/** Runs once a day at or after `time`; remembers the last day it ran so restarts do not repeat it. */
function daily(name, time, fn, now) {
  const today = todayIST(now);
  if (timeIST(now) < time) return;
  const key = `last_run_${name}`;
  if (one('SELECT value FROM settings WHERE key = ?', key)?.value === today) return;
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, today);
  const n = fn(today);
  log(`${name}: ${n} message(s) queued`);
}

export function tick(now = new Date()) {
  const s = settings();
  daily('fee_reminders', s.fee_reminder_time, runFeeReminders, now);
  // Absent alerts: from the alert time on, every minute, so late-marked classes still go out.
  if (timeIST(now) >= s.attendance_notify_time) {
    const n = notifyAbsentees(todayIST(now));
    if (n) log(`absent alerts: ${n} queued`);
  }
}

export function startWorker() {
  const minute = setInterval(() => { try { tick(); } catch (e) { log('tick failed', e); } }, 60_000);
  const sender = setInterval(() => { sendQueued().catch((e) => log('send failed', e)); }, 1000);
  try { tick(); } catch (e) { log('tick failed', e); }
  return () => { clearInterval(minute); clearInterval(sender); };
}
