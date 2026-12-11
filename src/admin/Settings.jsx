import { useEffect, useState } from 'react';
import { api, useApi, prettyDate } from '../lib.js';
import { Badge, Button, Field, Loading, Modal, useAction } from '../ui.jsx';
import { PageHead, useMe } from './AdminApp.jsx';

export function SettingsPage({ onSaved }) {
  const [s, setS] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => {
    api('/api/staff/settings').then((x) => setS({ ...x, classes: x.classes.join(', '), sections: x.sections.join(', '), default_subjects: x.default_subjects.join(', ') }));
  }, []);
  if (!s) return <Loading />;
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const save = () => run(() => api('/api/staff/settings', { method: 'PUT', body: s }), 'Settings saved').then((r) => r && onSaved());

  return (
    <>
      <PageHead title="Settings"><Button onClick={save} busy={busy}>Save settings</Button></PageHead>
      <div className="settings-grid">
        <section className="card form">
          <h3 className="form-section">School</h3>
          <div className="grid-2">
            <Field label="School name"><input value={s.school_name} onChange={set('school_name')} /></Field>
            <Field label="City"><input value={s.city} onChange={set('city')} /></Field>
            <Field label="Tagline" className="span-2"><input value={s.tagline} onChange={set('tagline')} /></Field>
            <Field label="Address" className="span-2"><input value={s.address} onChange={set('address')} /></Field>
            <Field label="Office phone"><input value={s.phone} onChange={set('phone')} /></Field>
            <Field label="Email"><input value={s.email} onChange={set('email')} /></Field>
            <Field label="Notices signed by"><input value={s.principal} onChange={set('principal')} /></Field>
            <Field label="Academic session"><input value={s.session} onChange={set('session')} /></Field>
          </div>
        </section>

        <section className="card form">
          <h3 className="form-section">Admission &amp; numbering</h3>
          <label className="check"><input type="checkbox" checked={!!s.admissions_open} onChange={set('admissions_open')} /> Admissions open (online form on the website)</label>
          <div className="grid-3">
            <Field label="Application prefix" hint="e.g. APP → APP-0142"><input value={s.app_prefix} onChange={set('app_prefix')} /></Field>
            <Field label="Admission no prefix"><input value={s.adm_prefix} onChange={set('adm_prefix')} /></Field>
            <Field label="Receipt prefix"><input value={s.receipt_prefix} onChange={set('receipt_prefix')} /></Field>
          </div>
          <Field label="Classes" hint="Comma separated, in order"><input value={s.classes} onChange={set('classes')} /></Field>
          <div className="grid-2">
            <Field label="Sections"><input value={s.sections} onChange={set('sections')} /></Field>
            <Field label="Pass marks (%)"><input type="number" value={s.pass_percent} onChange={set('pass_percent')} /></Field>
          </div>
          <Field label="Default subjects for new exams"><input value={s.default_subjects} onChange={set('default_subjects')} /></Field>
        </section>

        <section className="card form">
          <h3 className="form-section">Automation</h3>
          <div className="grid-2">
            <Field label="Absent alert time" hint="Parents of absent students get WhatsApp at this time"><input type="time" value={s.attendance_notify_time} onChange={set('attendance_notify_time')} /></Field>
            <Field label="Fee reminder time"><input type="time" value={s.fee_reminder_time} onChange={set('fee_reminder_time')} /></Field>
            <Field label="Fee reminder days" hint="Days before the due date; 0 = on the day, -3 = 3 days late" className="span-2"><input value={s.fee_reminder_offsets} onChange={set('fee_reminder_offsets')} /></Field>
            <Field label="School UPI ID" hint="Shown as a QR code on the fee payment page" className="span-2"><input placeholder="schoolname@sbi" value={s.upi_id} onChange={set('upi_id')} /></Field>
          </div>
        </section>

        <Users />
      </div>
    </>
  );
}

function Users() {
  const me = useMe();
  const { data, reload } = useApi('/api/staff/users');
  const [adding, setAdding] = useState(false);
  const [pw, setPw] = useState(null);
  const [run] = useAction();
  return (
    <section className="card">
      <div className="card-head"><h3>Staff logins</h3><Button size="sm" icon="plus" onClick={() => setAdding(true)}>Add login</Button></div>
      <ul className="simple-list">
        {data?.map((u) => (
          <li key={u.id}>
            <div><b>{u.name}</b><small>{u.username} · since {prettyDate(u.created_at)}</small></div>
            <span className="row-actions">
              <Badge tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role}</Badge>
              {!u.active && <Badge tone="red">off</Badge>}
              <Button size="sm" variant="ghost" onClick={() => setPw(u)}>Password</Button>
              {u.id !== me.id && <Button size="sm" variant="ghost" onClick={() => run(() => api(`/api/staff/users/${u.id}`, { method: 'PUT', body: { active: !u.active } }), u.active ? 'Login switched off' : 'Login switched on').then(reload)}>{u.active ? 'Switch off' : 'Switch on'}</Button>}
            </span>
          </li>
        ))}
      </ul>
      <p className="muted small">Teachers can mark attendance and enter marks. Admins can do everything.</p>
      {adding && <UserModal onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
      {pw && <PasswordModal user={pw} self={pw.id === me.id} onClose={() => setPw(null)} />}
    </section>
  );
}

function UserModal({ onClose, onDone }) {
  const [u, setU] = useState({ name: '', username: '', password: '', role: 'teacher' });
  const [run, busy] = useAction();
  const set = (k) => (e) => setU({ ...u, [k]: e.target.value });
  return (
    <Modal title="Add staff login" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={() => run(() => api('/api/staff/users', { method: 'POST', body: u }), 'Login created').then((r) => r && onDone())}>Create</Button></>}>
      <div className="grid-2">
        <Field label="Name"><input value={u.name} onChange={set('name')} /></Field>
        <Field label="Username"><input value={u.username} onChange={set('username')} autoComplete="off" /></Field>
        <Field label="Password" hint="8+ characters"><input type="password" value={u.password} onChange={set('password')} autoComplete="new-password" /></Field>
        <Field label="Role"><select value={u.role} onChange={set('role')}><option value="teacher">Teacher</option><option value="admin">Admin</option></select></Field>
      </div>
    </Modal>
  );
}

function PasswordModal({ user, self, onClose }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [run, busy] = useAction();
  const save = () => run(
    () => (self ? api('/api/staff/me/password', { method: 'PUT', body: { current, password } }) : api(`/api/staff/users/${user.id}`, { method: 'PUT', body: { password } })),
    'Password changed',
  ).then((r) => r && onClose());
  return (
    <Modal title={`Change password · ${user.name}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button busy={busy} onClick={save}>Save</Button></>}>
      {self && <Field label="Current password"><input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></Field>}
      <Field label="New password" hint="8+ characters"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
    </Modal>
  );
}
