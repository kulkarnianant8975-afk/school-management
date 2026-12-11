import { useState } from 'react';
import { api, useApi, prettyDate, prettyDateTime, classLabel, parseCsv } from '../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, useAction, useToast } from '../ui.jsx';
import { PageHead, statusBadge, useMe } from './AdminApp.jsx';

const GENDER = { M: 'Boy', F: 'Girl', O: 'Other' };

// ───────────────────────── 01 Admission ─────────────────────────

export function AdmissionsPage() {
  const me = useMe();
  const [status, setStatus] = useState('new');
  const { data, error, loading, reload } = useApi(`/api/staff/applications${status ? `?status=${status}` : ''}`, [status]);
  const [open, setOpen] = useState(null);
  return (
    <>
      <PageHead n="01" title="Admission" sub="Online forms land here. The parent already has the application number on WhatsApp.">
        <a className="btn btn-secondary" href="/admission" target="_blank" rel="noreferrer">Open form</a>
      </PageHead>
      <div className="tabs">
        {[['new', 'New'], ['contacted', 'Contacted'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['', 'All']].map(([v, l]) => (
          <button key={v} className={status === v ? 'active' : ''} onClick={() => setStatus(v)}>{l}</button>
        ))}
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty icon="admission" title="No applications here" /> : (
        <div className="table-wrap card flush">
          <table className="table">
            <thead><tr><th>Application</th><th>Student</th><th>Class</th><th>Parent</th><th>Received</th><th>Status</th></tr></thead>
            <tbody>
              {data?.map((a) => (
                <tr key={a.id} className="clickable" onClick={() => setOpen(a)}>
                  <td><b>{a.app_no}</b></td>
                  <td>{a.student_name}</td>
                  <td>{classLabel(a.class_applied)}</td>
                  <td>{a.parent_name}<div className="muted small">{a.parent_mobile}</div></td>
                  <td className="muted">{prettyDateTime(a.created_at)}</td>
                  <td>{statusBadge(a.status)}{a.adm_no && <div className="muted small">{a.adm_no}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <ApplicationModal app={open} classes={me.school.classes} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function ApplicationModal({ app, classes, onClose, onChanged }) {
  const toast = useToast();
  const [run, busy] = useAction();
  const [cls, setCls] = useState(app.class_applied);
  const [section, setSection] = useState('A');
  const setStatus = (s) => run(() => api(`/api/staff/applications/${app.id}`, { method: 'PATCH', body: { status: s } }), `Marked ${s}`).then((r) => r && onChanged());
  async function approve() {
    const st = await run(() => api(`/api/staff/applications/${app.id}/approve`, { method: 'POST', body: { class: cls, section } }));
    if (st) { toast(`${st.name} enrolled · ${st.adm_no}`); onChanged(); }
  }
  const rows = [
    ['Student', app.student_name], ['Class applied', classLabel(app.class_applied)], ['Date of birth', prettyDate(app.dob)],
    ['Gender', GENDER[app.gender]], ['Parent', app.parent_name], ['Mobile', app.parent_mobile], ['Email', app.email],
    ['Address', app.address], ['Previous school', app.previous_school], ['Received', prettyDateTime(app.created_at)],
  ];
  return (
    <Modal title={`Application ${app.app_no}`} onClose={onClose}
      footer={app.status !== 'approved' && (
        <>
          {app.status !== 'rejected' && <Button variant="ghost" onClick={() => setStatus('rejected')} disabled={busy}>Reject</Button>}
          {app.status === 'new' && <Button variant="secondary" onClick={() => setStatus('contacted')} disabled={busy}>Mark contacted</Button>}
        </>
      )}>
      <dl className="details">{rows.map(([k, v]) => v ? <div key={k}><dt>{k}</dt><dd>{v}</dd></div> : null)}</dl>
      {app.status === 'approved' ? <div className="alert alert-ok">Enrolled as {app.adm_no}.</div> : (
        <div className="approve-box">
          <strong>Approve &amp; enrol</strong>
          <div className="grid-3">
            <Field label="Class"><select value={cls} onChange={(e) => setCls(e.target.value)}>{classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select></Field>
            <SectionField value={section} onChange={setSection} />
            <Button onClick={approve} busy={busy} icon="check">Approve</Button>
          </div>
          <p className="muted small">Creates the student with an admission number and bills any upcoming fees for the class.</p>
        </div>
      )}
    </Modal>
  );
}

function SectionField({ value, onChange }) {
  const me = useMe();
  const sections = me.school.sections ?? ['A', 'B'];
  return (
    <Field label="Section">
      <select value={value} onChange={(e) => onChange(e.target.value)}>{sections.map((s) => <option key={s}>{s}</option>)}</select>
    </Field>
  );
}

// ───────────────────────── Students ─────────────────────────

export function StudentsPage() {
  const me = useMe();
  const [f, setF] = useState({ class: '', section: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useApi(`/api/staff/students?${qs}`, [qs]);
  const [edit, setEdit] = useState(null);
  const [importing, setImporting] = useState(false);
  const isAdmin = me.role === 'admin';
  return (
    <>
      <PageHead title="Students" sub={data ? `${data.length} student(s)` : ''}>
        {isAdmin && <Button variant="secondary" icon="upload" onClick={() => setImporting(true)}>Import CSV</Button>}
        {isAdmin && <Button icon="plus" onClick={() => setEdit({})}>Add student</Button>}
      </PageHead>
      <div className="filters">
        <select value={f.class} onChange={(e) => setF({ ...f, class: e.target.value })}>
          <option value="">All classes</option>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}
        </select>
        <select value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })}>
          <option value="">All sections</option>{(me.school.sections ?? ['A', 'B']).map((s) => <option key={s}>{s}</option>)}
        </select>
        <input type="search" placeholder="Search name, admission no, mobile" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty icon="students" title="No students found" /> : (
        <div className="table-wrap card flush">
          <table className="table">
            <thead><tr><th>Adm. no</th><th>Name</th><th>Class</th><th>Roll</th><th>Parent</th><th>Mobile</th><th>DOB</th></tr></thead>
            <tbody>
              {data?.map((s) => (
                <tr key={s.id} className={isAdmin ? 'clickable' : ''} onClick={() => isAdmin && setEdit(s)}>
                  <td><b>{s.adm_no}</b></td>
                  <td>{s.name}{!s.active && <Badge>left</Badge>}</td>
                  <td>{classLabel(s.class)}-{s.section}</td>
                  <td>{s.roll_no}</td>
                  <td>{s.parent_name}</td>
                  <td>{s.parent_mobile}</td>
                  <td className="muted">{prettyDate(s.dob)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {edit && <StudentModal student={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={() => { setImporting(false); reload(); }} />}
    </>
  );
}

function StudentModal({ student, onClose, onSaved }) {
  const me = useMe();
  const isNew = !student.id;
  const [s, setS] = useState({ name: '', class: me.school.classes[0], section: 'A', roll_no: '', dob: '', gender: '', parent_name: '', parent_mobile: '', address: '', active: 1, ...student });
  const [run, busy] = useAction();
  const set = (k) => (e) => setS({ ...s, [k]: e.target.value });
  const save = () => run(
    () => api(isNew ? '/api/staff/students' : `/api/staff/students/${s.id}`, { method: isNew ? 'POST' : 'PUT', body: s }),
    isNew ? 'Student added' : 'Saved',
  ).then((r) => r && onSaved());
  return (
    <Modal title={isNew ? 'Add student' : `${student.name} · ${student.adm_no}`} onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} busy={busy}>Save</Button></>}>
      <div className="grid-2">
        <Field label="Name *" className="span-2"><input value={s.name} onChange={set('name')} /></Field>
        <Field label="Class"><select value={s.class} onChange={set('class')}>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select></Field>
        <SectionField value={s.section} onChange={(v) => setS({ ...s, section: v })} />
        <Field label="Roll no" hint={isNew ? 'Leave empty for next number' : undefined}><input value={s.roll_no ?? ''} onChange={set('roll_no')} /></Field>
        <Field label="Date of birth" hint="Parents use it to see results"><input type="date" value={s.dob ?? ''} onChange={set('dob')} /></Field>
        <Field label="Gender"><select value={s.gender ?? ''} onChange={set('gender')}><option value="">-</option><option value="M">Boy</option><option value="F">Girl</option><option value="O">Other</option></select></Field>
        <Field label="Parent name"><input value={s.parent_name ?? ''} onChange={set('parent_name')} /></Field>
        <Field label="Parent mobile (WhatsApp) *"><input inputMode="numeric" value={s.parent_mobile} onChange={set('parent_mobile')} /></Field>
        <Field label="Address"><input value={s.address ?? ''} onChange={set('address')} /></Field>
        {!isNew && (
          <label className="check span-2"><input type="checkbox" checked={!!s.active} onChange={(e) => setS({ ...s, active: e.target.checked ? 1 : 0 })} /> Studying in school (untick when the student leaves)</label>
        )}
      </div>
    </Modal>
  );
}

function ImportModal({ onClose, onDone }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [run, busy] = useAction();
  const rows = text ? parseCsv(text) : [];
  async function readFile(e) {
    const file = e.target.files?.[0];
    if (file) setText(await file.text());
  }
  const submit = () => run(() => api('/api/staff/students/import', { method: 'POST', body: { rows } })).then((r) => r && setResult(r));
  return (
    <Modal title="Import students from Excel / CSV" onClose={result ? onDone : onClose} wide
      footer={result ? <Button onClick={onDone}>Done</Button> : <><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={submit} busy={busy} disabled={!rows.length}>Import {rows.length || ''} student(s)</Button></>}>
      {result ? (
        <>
          <div className="alert alert-ok">{result.created} student(s) added.</div>
          {result.errors.length > 0 && <div className="alert alert-error"><b>{result.errors.length} row(s) skipped:</b><ul>{result.errors.slice(0, 30).map((e) => <li key={e}>{e}</li>)}</ul></div>}
        </>
      ) : (
        <>
          <p className="muted">Save your Excel sheet as CSV. Columns: <code>name, class, section, parent_name, parent_mobile, dob, gender, roll_no, adm_no, address</code>. Only name, class and parent_mobile are needed. DOB as YYYY-MM-DD; gender M or F.</p>
          <input type="file" accept=".csv,text/csv" onChange={readFile} />
          <Field label="…or paste CSV here"><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'name,class,section,parent_mobile\nAarav Patil,5,A,9876543210'} /></Field>
          {rows.length > 0 && <p className="muted">{rows.length} row(s) found. First: <b>{rows[0].name}</b>, class {rows[0].class}.</p>}
        </>
      )}
    </Modal>
  );
}
