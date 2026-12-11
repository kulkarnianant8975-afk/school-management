import { useEffect, useState } from 'react';
import { api, useApi, classLabel, prettyDateTime } from '../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Icon, Loading, Modal, useAction } from '../ui.jsx';
import { PageHead, useMe } from './AdminApp.jsx';

export function ResultsAdminPage() {
  const me = useMe();
  const { data, error, loading, reload } = useApi('/api/staff/exams');
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  if (openId) return <ExamSheet id={openId} onBack={() => { setOpenId(null); reload(); }} />;
  return (
    <>
      <PageHead n="04" title="Result" sub="Enter marks, publish, and every parent gets the report card PDF on WhatsApp. Parents can also see it on the website.">
        {me.role === 'admin' && <Button icon="plus" onClick={() => setCreating(true)}>New exam</Button>}
      </PageHead>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty icon="result" title="No exams yet">Create an exam for a class, then enter marks.</Empty> : (
        <div className="plan-grid">
          {data?.map((e) => (
            <button key={e.id} className="card plan exam-card" onClick={() => setOpenId(e.id)}>
              <div className="plan-top"><Badge tone="blue">{classLabel(e.class)}</Badge>{e.published_at ? <Badge tone="green">Published</Badge> : <Badge tone="amber">Draft</Badge>}</div>
              <h3>{e.name}</h3>
              <span className="muted small">{e.subjects.map((s) => s.name).join(' · ')}</span>
              <span className="muted small">{e.students} students{e.published_at ? ` · published ${prettyDateTime(e.published_at)}` : ''}</span>
            </button>
          ))}
        </div>
      )}
      {creating && <NewExamModal onClose={() => setCreating(false)} onDone={(ex) => { setCreating(false); setOpenId(ex.id); }} />}
    </>
  );
}

function NewExamModal({ onClose, onDone }) {
  const me = useMe();
  const [name, setName] = useState('');
  const [cls, setCls] = useState(me.school.classes[0]);
  const [subjects, setSubjects] = useState([]);
  const [run, busy] = useAction();
  useEffect(() => {
    api('/api/staff/settings').then((s) => setSubjects(s.default_subjects.map((n) => ({ name: n, max: 100 }))), () => setSubjects([{ name: '', max: 100 }]));
  }, []);
  const upd = (i, k, v) => setSubjects(subjects.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const save = () => run(() => api('/api/staff/exams', { method: 'POST', body: { name, class: cls, subjects } }), 'Exam created').then((r) => r && onDone(r));
  return (
    <Modal title="New exam" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} busy={busy}>Create</Button></>}>
      <div className="grid-2">
        <Field label="Exam name"><input placeholder="Annual Result 2027" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Class"><select value={cls} onChange={(e) => setCls(e.target.value)}>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select></Field>
      </div>
      <span className="field-label">Subjects and maximum marks</span>
      <div className="subject-list">
        {subjects.map((s, i) => (
          <div key={i} className="subject-row">
            <input value={s.name} placeholder="Subject" onChange={(e) => upd(i, 'name', e.target.value)} />
            <input type="number" min="1" value={s.max} onChange={(e) => upd(i, 'max', e.target.value)} />
            <button className="icon-btn" onClick={() => setSubjects(subjects.filter((_, j) => j !== i))} aria-label="Remove"><Icon name="x" size={16} /></button>
          </div>
        ))}
        <Button variant="ghost" size="sm" icon="plus" onClick={() => setSubjects([...subjects, { name: '', max: 100 }])}>Add subject</Button>
      </div>
    </Modal>
  );
}

function ExamSheet({ id, onBack }) {
  const me = useMe();
  const [exam, setExam] = useState(null);
  const [grid, setGrid] = useState({});
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [run, busy] = useAction();
  const load = () => api(`/api/staff/exams/${id}`).then((e) => {
    setExam(e);
    const g = {};
    for (const m of e.marks) g[`${m.student_id}|${m.subject}`] = m.marks ?? '';
    setGrid(g);
    setDirty(false);
  });
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!exam) return <Loading />;

  const locked = exam.published_at && me.role !== 'admin';
  const save = () => run(() => api(`/api/staff/exams/${id}/marks`, {
    method: 'PUT',
    body: { rows: Object.entries(grid).map(([k, marks]) => { const [student_id, subject] = k.split('|'); return { student_id, subject, marks }; }) },
  }), 'Marks saved').then((r) => r && load());
  const publish = () => run(() => api(`/api/staff/exams/${id}/publish`, { method: 'POST' }), (r) => `Published · ${r.sent} report card(s) going out on WhatsApp`)
    .then((r) => { setConfirm(false); if (r) load(); });

  const rowTotal = (sid) => exam.subjects.reduce((a, s) => a + (Number(grid[`${sid}|${s.name}`]) || 0), 0);
  const max = exam.subjects.reduce((a, s) => a + Number(s.max), 0);
  // Enter moves down the column, like a register.
  const onKey = (e, r, c) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    document.querySelector(`[data-cell="${r + 1}-${c}"]`)?.focus();
  };

  return (
    <>
      <PageHead n="04" title={exam.name} sub={`${classLabel(exam.class)} · ${exam.students.length} students · out of ${max}`}>
        <Button variant="ghost" icon="back" onClick={onBack}>All exams</Button>
        {!locked && <Button variant="secondary" onClick={save} busy={busy} disabled={!dirty}>Save marks</Button>}
        {me.role === 'admin' && !exam.published_at && <Button icon="send" onClick={() => (dirty ? save().then(() => setConfirm(true)) : setConfirm(true))}>Publish result</Button>}
        {exam.published_at && <Badge tone="green">Published {prettyDateTime(exam.published_at)}</Badge>}
      </PageHead>
      <div className="table-wrap card flush">
        <table className="table marks-table">
          <thead>
            <tr><th>Roll</th><th>Student</th>{exam.subjects.map((s) => <th key={s.name} className="num">{s.name}<small> /{s.max}</small></th>)}<th className="num">Total</th><th className="num">%</th></tr>
          </thead>
          <tbody>
            {exam.students.map((st, r) => {
              const t = rowTotal(st.id);
              return (
                <tr key={st.id}>
                  <td className="muted">{st.section}-{st.roll_no}</td>
                  <td><b>{st.name}</b></td>
                  {exam.subjects.map((s, c) => (
                    <td key={s.name} className="num">
                      <input className="mark-input" type="number" min="0" max={s.max} step="0.5" disabled={locked} data-cell={`${r}-${c}`}
                        value={grid[`${st.id}|${s.name}`] ?? ''} onKeyDown={(e) => onKey(e, r, c)}
                        onChange={(e) => { setGrid({ ...grid, [`${st.id}|${s.name}`]: e.target.value }); setDirty(true); }} />
                    </td>
                  ))}
                  <td className="num"><b>{t}</b></td>
                  <td className="num">{max ? Math.round((t / max) * 1000) / 10 : 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {confirm && (
        <Modal title="Publish result?" onClose={() => setConfirm(false)}
          footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button><Button onClick={publish} busy={busy} icon="send">Publish &amp; send</Button></>}>
          <p>The result goes online and <b>{exam.students.length} parent(s)</b> get the report card PDF on WhatsApp. This cannot be undone.</p>
        </Modal>
      )}
    </>
  );
}
