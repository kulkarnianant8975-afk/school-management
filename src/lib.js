import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (res.status === 401 && path.startsWith('/api/staff')) window.dispatchEvent(new Event('sm:logged-out'));
    throw err;
  }
  return data;
}

/** Loads data from the API; returns { data, error, loading, reload }. */
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    api(path).then(
      (data) => setState({ data, error: null, loading: false }),
      (error) => setState({ data: null, error, loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

// ── tiny router ──
const subscribe = (cb) => { window.addEventListener('popstate', cb); return () => window.removeEventListener('popstate', cb); };
export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search);

export function navigate(to) {
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0 });
}

export const query = () => Object.fromEntries(new URLSearchParams(window.location.search));

// ── formatting ──
export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export function prettyDate(d, withYear = true) {
  if (!d) return '';
  const date = d.length === 10 ? new Date(`${d}T00:00:00`) : new Date(`${d.replace(' ', 'T')}Z`);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

export function prettyDateTime(d) {
  if (!d) return '';
  return new Date(`${d.replace(' ', 'T')}Z`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export const todayLocal = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const classLabel = (c) => (/^\d+$/.test(c) ? `Class ${c}` : c);

export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

/** Parses simple CSV (quoted fields allowed) into objects keyed by the header row. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** A real phone number (10+ digits) as +91XXXXXXXXXX, or null, so placeholder text never becomes a link. */
export const telOf = (phone) => {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length >= 10 ? `+91${d.slice(-10)}` : null;
};
/** Only a real address (with a 6-digit PIN) gets a map. */
export const hasRealAddress = (a) => /\b\d{6}\b/.test(a ?? '');
