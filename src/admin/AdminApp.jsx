import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { api, navigate, rupees, prettyDate, prettyDateTime, classLabel } from '../lib.js';
import { Badge, Button, Field, Icon, Link, Loading, SchoolMark } from '../ui.jsx';
import { AdmissionsPage, StudentsPage } from './People.jsx';
import { FeesAdminPage } from './FeesAdmin.jsx';
import { AttendancePage } from './Attendance.jsx';
import { ResultsAdminPage } from './ResultsAdmin.jsx';
import { NoticesAdminPage, OutboxPage } from './Messaging.jsx';
import { SettingsPage } from './Settings.jsx';
import { WebsiteAdminPage } from './WebsiteAdmin.jsx';

const MeCtx = createContext(null);
export const useMe = () => useContext(MeCtx);

const NAV = [
  { group: 'Overview', items: [
    { to: '/admin', label: 'Today', icon: 'home', admin: true },
  ] },
  { group: 'Daily work', items: [
    { to: '/admin/attendance', label: 'Attendance', icon: 'attendance' },
    { to: '/admin/fees', label: 'Fees', icon: 'fees', admin: true },
    { to: '/admin/admissions', label: 'Admissions', icon: 'admission', admin: true },
  ] },
  { group: 'Academics', items: [
    { to: '/admin/results', label: 'Results', icon: 'result' },
    { to: '/admin/students', label: 'Students', icon: 'students' },
  ] },
  { group: 'Communication', items: [
    { to: '/admin/notices', label: 'Notices', icon: 'notice', admin: true },
    { to: '/admin/whatsapp', label: 'WhatsApp', icon: 'chat', admin: true },
  ] },
  { group: 'School', items: [
    { to: '/admin/website', label: 'Website', icon: 'globe', admin: true },
    { to: '/admin/settings', label: 'Settings', icon: 'settings', admin: true },
  ] },
];

export function AdminApp({ path }) {
  const [me, setMe] = useState(undefined);
  const [menu, setMenu] = useState(false);
  const load = () => api('/api/staff/me').then(setMe, () => setMe(null));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const out = () => setMe(null);
    window.addEventListener('sm:logged-out', out);
    return () => window.removeEventListener('sm:logged-out', out);
  }, []);
  useEffect(() => setMenu(false), [path]);
  // Refresh the "to send" count when the page changes or a message is sent (no timer polling).
  useEffect(() => { if (me) load(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const r = () => load();
    window.addEventListener('sm:refresh-me', r);
    return () => window.removeEventListener('sm:refresh-me', r);
  }, []);
  useEffect(() => { if (me?.school) document.title = `Office · ${me.school.school_name}`; }, [me]);

  if (me === undefined) return <Loading />;
  if (!me) return <Login onDone={load} />;

  const p = path.split('?')[0].replace(/\/$/, '') || '/admin';
  const isAdmin = me.role === 'admin';
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((n) => isAdmin || !n.admin) })).filter((g) => g.items.length);
  const items = groups.flatMap((g) => g.items);
  const allowed = items.some((n) => n.to === p);
  const page = !allowed ? (isAdmin ? <Dashboard /> : <AttendancePage />)
    : {
      '/admin': <Dashboard />,
      '/admin/admissions': <AdmissionsPage />,
      '/admin/students': <StudentsPage />,
      '/admin/fees': <FeesAdminPage />,
      '/admin/attendance': <AttendancePage />,
      '/admin/results': <ResultsAdminPage />,
      '/admin/notices': <NoticesAdminPage />,
      '/admin/whatsapp': <OutboxPage />,
      '/admin/website': <WebsiteAdminPage />,
      '/admin/settings': <SettingsPage onSaved={load} />,
    }[p];
  const current = allowed ? p : (isAdmin ? '/admin' : '/admin/attendance');

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    setMe(null);
    navigate('/admin');
  }

  return (
    <MeCtx.Provider value={me}>
      <div className={`admin admin-theme theme-${me.school.site_theme || 'ink-brass'}`}>
        <aside className={`sidebar${menu ? ' open' : ''}`}>
          <div className="sidebar-brand">
            <SchoolMark name={me.school.school_name} logo={me.school.logo} size={36} />
            <span><strong>{me.school.school_name}</strong><small>Office · {me.school.session}</small></span>
          </div>
          <nav>
            {groups.map((g) => (
              <div key={g.group} className="side-group">
                <span className="side-group-label">{g.group}</span>
                {g.items.map((n) => (
                  <Link key={n.to} to={n.to} className={`side-link${current === n.to ? ' active' : ''}`}>
                    <span className="side-icon"><Icon name={n.icon} size={17} /></span>
                    <span>{n.label}</span>
                    {n.to === '/admin/whatsapp' && me.to_send > 0 && <span className="side-count">{me.to_send}</span>}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-foot">
            <div className="side-user">
              <span className="side-avatar">{me.name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</span>
              <span><b>{me.name}</b><small>{me.role === 'admin' ? 'Administrator' : 'Teacher'}</small></span>
            </div>
            <a href="/" target="_blank" rel="noreferrer" className="side-link"><span className="side-icon"><Icon name="globe" size={17} /></span><span>View website</span></a>
            <button className="side-link" onClick={logout}><span className="side-icon"><Icon name="logout" size={17} /></span><span>Log out</span></button>
          </div>
        </aside>
        {menu && <div className="sidebar-scrim" onClick={() => setMenu(false)} />}
        <div className="admin-main">
          <div className="admin-topbar">
            <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Menu"><Icon name="menu" /></button>
            <span className="topbar-school">{me.school.school_name}</span>
          </div>
          {!me.whatsapp_live && isAdmin && (
            <div className="demo-banner">
              <Icon name="chat" size={16} />
              <span>
                <b>WhatsApp API not connected yet.</b> Messages wait in the <Link to="/admin/whatsapp">WhatsApp outbox</Link>; one tap sends each from the school’s WhatsApp.
                {me.to_send > 0 && <> <Link to="/admin/whatsapp"><b>{me.to_send} waiting</b></Link>.</>}
              </span>
            </div>
          )}
          <div className="admin-content">{page}</div>
        </div>
      </div>
    </MeCtx.Provider>
  );
}

function Login({ onDone }) {
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState(null);
  useEffect(() => { api('/api/site').then(setSite).catch(() => setSite({})); }, []);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { await api('/api/auth/login', { method: 'POST', body: form }); onDone(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const name = site?.school_name || 'School office';
  return (
    <div className={`login2 admin-theme theme-${site?.site_theme || 'ink-brass'}`}>
      <section className="login-art">
        <div className="login-art-top">
          <SchoolMark name={name} logo={site?.logo} size={44} />
          <span><b>{name}</b><small>{site?.city}</small></span>
        </div>
        <div className="login-scene ed-hero-art" aria-hidden="true">
          {(site?.hero_images || []).slice(0, 3).map((src, j) => (
            <div key={src + j} className={`cascade c${j}`}><div className="bezel bezel-photo"><div className="bezel-core"><img src={src} alt="" /></div></div></div>
          ))}
        </div>
        <div className="login-art-copy">
          <h2>The school office, <em>in one place.</em></h2>
          <p>Admissions, fees, attendance, results and notices. Parents are updated on WhatsApp automatically.</p>
        </div>
      </section>
      <section className="login-side">
        <form className="login-form" onSubmit={submit}>
          <span className="login-kicker">Staff sign in</span>
          <h1>Welcome back</h1>
          <p className="muted">For the principal, office staff and teachers.</p>
          <Field label="Username"><input autoFocus required autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Password"><input required type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          {error && <div className="alert alert-error">{error}</div>}
          <Button type="submit" busy={busy} className="btn-block btn-lg">Sign in</Button>
          <a href="/" className="login-back"><Icon name="back" size={15} />Back to the website</a>
        </form>
      </section>
    </div>
  );
}

export function PageHead({ n, title, children, sub }) {
  return (
    <div className="page-head">
      <div>
        {n && <span className="eyebrow"><b>{n}</b>{title}</span>}
        <h1>{title}</h1>
        {sub && <p className="muted">{sub}</p>}
      </div>
      <div className="page-actions">{children}</div>
    </div>
  );
}

const STATUS_TONE = { new: 'blue', contacted: 'amber', approved: 'green', rejected: 'gray' };
export const statusBadge = (s) => <Badge tone={STATUS_TONE[s] ?? 'gray'}>{s}</Badge>;

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts up to a number once, like a gauge settling. */
function useCountUp(value, ms = 800) {
  const [v, setV] = useState(reduced() ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced()) { setV(value); return undefined; }
    const start = performance.now();
    const a = from.current;
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - (1 - k) ** 3;
      setV(Math.round(a + (value - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

function Num({ value, format = (n) => n.toLocaleString('en-IN') }) {
  return <>{format(useCountUp(value))}</>;
}

function Kpi({ icon, label, value, format, sub, meter, tone }) {
  return (
    <div className={`kpi${tone ? ` kpi-${tone}` : ''}`}>
      <div className="kpi-top"><span className="kpi-icon"><Icon name={icon} size={18} /></span><span className="kpi-label">{label}</span></div>
      <strong className="kpi-value"><Num value={value} format={format} /></strong>
      {meter !== undefined && <span className="kpi-meter"><span style={{ width: `${Math.round(meter * 100)}%` }} /></span>}
      {sub && <span className="kpi-sub">{sub}</span>}
    </div>
  );
}

/** Isometric 3D columns: how much of each class's fees has come in. */
function FeeBars3D({ rows }) {
  const [grown, setGrown] = useState(reduced());
  useEffect(() => { const t = setTimeout(() => setGrown(true), 60); return () => clearTimeout(t); }, []);
  if (!rows.length) return <p className="muted">No fees billed yet.</p>;
  return (
    <div className="bars3d" role="img" aria-label="Fee collection by class">
      {rows.map((r) => {
        const pct = r.total ? r.collected / r.total : 0;
        return (
          <div key={r.class} className="fcol" title={`${classLabel(r.class)}: ${rupees(r.collected)} of ${rupees(r.total)}`}>
            <span className="fcol-pct">{Math.round(pct * 100)}%</span>
            <div className="fcol-track">
              <div className="fcol-col" style={{ height: grown ? `${Math.max(4, pct * 100)}%` : '0%' }} />
            </div>
            <span className="fcol-label">{/^\d+$/.test(r.class) ? r.class : r.class.slice(0, 3)}</span>
          </div>
        );
      })}
    </div>
  );
}

function Dashboard() {
  const me = useMe();
  const [d, setD] = useState(null);
  useEffect(() => { api('/api/staff/dashboard').then(setD); }, []);
  if (!d) return <Loading />;
  const hour = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const a = d.attendance;
  const billed = d.fees.collected + d.fees.pending;
  const marked = a.present + a.absent;

  // What needs doing now, most urgent first; each has exactly one action.
  const attention = [
    a.pending.length > 0 && { icon: 'attendance', tone: 'amber', title: `${a.pending.length} class${a.pending.length > 1 ? 'es' : ''} still to mark`, text: `Absent alerts go at ${a.notify_time}.`, to: '/admin/attendance', action: 'Mark now' },
    d.to_send > 0 && !me.whatsapp_live && { icon: 'chat', tone: 'brand', title: `${d.to_send} WhatsApp message${d.to_send > 1 ? 's' : ''} to send`, text: 'One tap each from the school’s WhatsApp.', to: '/admin/whatsapp', action: 'Send' },
    d.fees.overdue > 0 && { icon: 'fees', tone: 'red', title: `${d.fees.overdue} overdue fee${d.fees.overdue > 1 ? 's' : ''}`, text: 'Reminders go automatically; you can also remind now.', to: '/admin/fees', action: 'Review' },
    d.applications.new > 0 && { icon: 'admission', tone: 'brand', title: `${d.applications.new} new admission form${d.applications.new > 1 ? 's' : ''}`, text: 'Call the parent, then approve.', to: '/admin/admissions', action: 'Open' },
    d.messages.failed > 0 && { icon: 'x', tone: 'red', title: `${d.messages.failed} message${d.messages.failed > 1 ? 's' : ''} failed`, text: 'Usually a wrong mobile number.', to: '/admin/whatsapp', action: 'Fix' },
  ].filter(Boolean);
  const summary = attention.length ? attention.map((x) => x.title).slice(0, 2).join(' · ') : 'Everything is up to date.';

  return (
    <>
      <section className="today">
        <div className="today-copy">
          <span className="today-date">{new Date(`${d.today}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
          <h1>{greet}, {me.name.split(' ')[0]}.</h1>
          <p>{summary}</p>
          {attention[0] && <Link to={attention[0].to} className="btn btn-today">{attention[0].action} <Icon name="arrow" size={16} /></Link>}
        </div>
        <div className="today-glass" aria-hidden="true">
          <div className="tg-card tg1"><small>Present today</small><b>{marked ? Math.round((a.present / marked) * 100) : 0}%</b></div>
          <div className="tg-card tg2"><small>Fees collected</small><b>{billed ? Math.round((d.fees.collected / billed) * 100) : 0}%</b></div>
          <div className="tg-card tg3"><small>Messages this month</small><b>{d.messages.month.toLocaleString('en-IN')}</b></div>
        </div>
      </section>

      {d.setup.some((x) => !x.done) && (
        <section className="card setup-card">
          <div className="card-head"><h3>Get the school ready</h3><span className="muted small">{d.setup.filter((x) => x.done).length} of {d.setup.length} done</span></div>
          <ul className="setup-list">
            {d.setup.map((x) => (
              <li key={x.key} className={x.done ? 'done' : ''}>
                <span className="tick">{x.done && <Icon name="check" size={13} stroke={3} />}</span>
                {x.to && !x.done ? <Link to={x.to}>{x.label}</Link> : <span>{x.label}</span>}
                {x.optional && !x.done && <span className="muted small">· until then the office sends with one tap</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="kpis">
        <Kpi icon="students" label="Students" value={d.students} sub={`${d.applications.total} admission forms received`} />
        <Kpi icon="attendance" label="Attendance today" value={a.present} sub={`${a.marked} of ${a.sections} classes marked · ${a.absent} absent`} meter={a.sections ? a.marked / a.sections : 0} />
        <Kpi icon="fees" label="Fees collected" value={d.fees.collected} format={rupees} sub={`${rupees(d.fees.pending)} pending`} meter={billed ? d.fees.collected / billed : 0} tone="good" />
        <Kpi icon="chat" label="WhatsApp today" value={d.messages.today} sub={me.whatsapp_live ? 'Sent automatically' : `${d.to_send} waiting for one tap`} />
      </div>

      <div className="dash2">
        <section className="card chart-card">
          <div className="card-head">
            <div><h3>Fee collection by class</h3><span className="muted small">Share of billed fees received</span></div>
            <Link to="/admin/fees" className="feature-link">Fees <Icon name="arrow" size={14} /></Link>
          </div>
          <FeeBars3D rows={d.fees_by_class} />
        </section>

        <section className="card attention-card">
          <div className="card-head"><h3>Needs attention</h3>{attention.length > 0 && <span className="att-badge">{attention.length}</span>}</div>
          {attention.length === 0 ? (
            <div className="all-clear"><span><Icon name="check" size={22} stroke={2.6} /></span><b>All clear</b><small>Nothing needs you right now.</small></div>
          ) : (
            <ul className="attention-list">
              {attention.map((x) => (
                <li key={x.title} className={`tone-${x.tone}`}>
                  <span className="al-icon"><Icon name={x.icon} size={17} /></span>
                  <span className="al-text"><b>{x.title}</b><small>{x.text}</small></span>
                  <Link to={x.to} className="btn btn-secondary btn-sm">{x.action}</Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="dash2 even">
        <section className="card">
          <div className="card-head"><h3>Recent admission forms</h3><Link to="/admin/admissions" className="feature-link">All <Icon name="arrow" size={14} /></Link></div>
          {d.recent_applications.length === 0 && <p className="muted">No applications yet.</p>}
          <ul className="simple-list">
            {d.recent_applications.map((x) => (
              <li key={x.id}><div><b>{x.student_name}</b><small>{x.app_no} · {classLabel(x.class_applied)}</small></div>{statusBadge(x.status)}</li>
            ))}
          </ul>
        </section>
        <section className="card">
          <div className="card-head"><h3>Latest payments</h3><Link to="/admin/fees" className="feature-link">Fees <Icon name="arrow" size={14} /></Link></div>
          {d.recent_payments.length === 0 && <p className="muted">No payments yet.</p>}
          <ul className="simple-list">
            {d.recent_payments.map((x) => (
              <li key={x.id}><div><b>{x.student_name}</b><small>{x.title} · {prettyDateTime(x.paid_at)} · {x.method}</small></div><b className="num">{rupees(x.amount)}</b></li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
