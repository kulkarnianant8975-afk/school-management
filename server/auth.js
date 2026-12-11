import crypto from 'node:crypto';
import { config } from './config.js';
import { one, run } from './db.js';

const COOKIE = 'sm_session';
const MAX_AGE_S = 12 * 3600;

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function checkPassword(pw, stored) {
  const [, saltHex, hashHex] = String(stored).split('$');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

const sign = (v) => crypto.createHmac('sha256', config.sessionSecret).update(v).digest('base64url');

export function sessionCookie(user) {
  const payload = Buffer.from(JSON.stringify({ uid: user.id, exp: Date.now() + MAX_AGE_S * 1000 })).toString('base64url');
  const value = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_S}${config.secureCookies ? '; Secure' : ''}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

function readSession(req) {
  const raw = (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [payload, sig] = raw.split('.');
  if (!payload || !sig) return null;
  const a = Buffer.from(sign(payload));
  const b = Buffer.from(sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return s.exp > Date.now() ? s : null;
  } catch { return null; }
}

/** Express middleware: loads req.user or answers 401. */
export function requireUser(req, res, next) {
  const s = readSession(req);
  const user = s && one('SELECT id, name, username, role FROM users WHERE id = ? AND active = 1', s.uid);
  if (!user) return res.status(401).json({ error: 'Please log in' });
  req.user = user;
  next();
}

export const requireAdmin = (req, res, next) =>
  (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Only the school admin can do this' }));

// Simple in-memory brute-force guard: 8 failures per username+IP per 15 minutes.
const failures = new Map();
export function loginAllowed(key) {
  const f = failures.get(key);
  return !f || f.until < Date.now() || f.count < 8;
}
export function loginFailed(key) {
  const f = failures.get(key);
  if (!f || f.until < Date.now()) failures.set(key, { count: 1, until: Date.now() + 15 * 60_000 });
  else f.count++;
}
export const loginSucceeded = (key) => failures.delete(key);

/** Creates the first admin on a fresh install. Returns the password if it was generated. */
export function ensureAdmin() {
  if (one('SELECT 1 FROM users WHERE role = ? LIMIT 1', 'admin')) return null;
  const password = config.adminPassword || crypto.randomBytes(9).toString('base64url');
  run('INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)', 'School Admin', 'admin', hashPassword(password), 'admin');
  return config.adminPassword ? null : password;
}
