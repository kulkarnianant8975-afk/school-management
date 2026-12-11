import { useState } from 'react';
import { useSite } from './Site.jsx';
import { api, classLabel } from '../lib.js';
import { Button, Field, Icon, Link } from '../ui.jsx';

export function AdmissionPage() {
  const site = useSite();
  const [form, setForm] = useState({ student_name: '', class_applied: '', dob: '', gender: '', parent_name: '', parent_mobile: '', email: '', address: '', previous_school: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      setDone(await api('/api/admission', { method: 'POST', body: form }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="page narrow">
        <div className="card success-card">
          <div className="success-icon"><Icon name="check" size={30} stroke={2.5} /></div>
          <h1>Application received</h1>
          <p className="lead">Thank you. The details have been sent on WhatsApp to <b>+91 {form.parent_mobile.replace(/\D/g, '').slice(-10).replace(/(\d{5})(\d{5})/, '$1 $2')}</b>.</p>
          <div className="app-no"><span>Application No</span><strong>{done.app_no}</strong></div>
          <p className="muted">{done.student_name} · {classLabel(done.class_applied)}. Please keep this number. Our office will contact you soon.</p>
          <Link to="/" className="btn btn-secondary">Back to home</Link>
        </div>
      </div>
    );
  }

  if (!site.admissions_open) {
    return (
      <div className="page narrow">
        <span className="eyebrow"><b>01</b>Admission</span>
        <h1 className="page-title">Admissions are closed right now</h1>
        <p className="lead">Please contact the school office{site.phone ? ` on ${site.phone}` : ''}.</p>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <span className="eyebrow"><b>01</b>Admission</span>
      <h1 className="page-title">Admission Form {site.session}</h1>
      <p className="lead">Fill this in two minutes. Your <span className="hl">application number</span> comes on WhatsApp straight away.</p>
      <form className="card form" onSubmit={submit}>
        <h3 className="form-section">Student</h3>
        <div className="grid-2">
          <Field label="Student name *"><input required value={form.student_name} onChange={set('student_name')} autoComplete="off" /></Field>
          <Field label="Admission for class *">
            <select required value={form.class_applied} onChange={set('class_applied')}>
              <option value="">Choose class</option>
              {site.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}
            </select>
          </Field>
          <Field label="Date of birth"><input type="date" value={form.dob} onChange={set('dob')} max={new Date().toISOString().slice(0, 10)} /></Field>
          <Field label="Gender">
            <select value={form.gender} onChange={set('gender')}>
              <option value="">Choose</option><option value="M">Boy</option><option value="F">Girl</option><option value="O">Other</option>
            </select>
          </Field>
          <Field label="Previous school" className="span-2"><input value={form.previous_school} onChange={set('previous_school')} /></Field>
        </div>
        <h3 className="form-section">Parent</h3>
        <div className="grid-2">
          <Field label="Parent name"><input value={form.parent_name} onChange={set('parent_name')} /></Field>
          <Field label="Parent mobile (WhatsApp) *" hint="Updates come on this number">
            <div className="input-prefix"><span>+91</span><input required inputMode="numeric" pattern="[0-9 ]{10,11}" maxLength={11} placeholder="98XXX XXXXX" value={form.parent_mobile} onChange={set('parent_mobile')} /></div>
          </Field>
          <Field label="Email"><input type="email" value={form.email} onChange={set('email')} /></Field>
          <Field label="Address"><input value={form.address} onChange={set('address')} /></Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <Button type="submit" busy={busy} className="btn-block btn-lg">Submit Form</Button>
      </form>
    </div>
  );
}
