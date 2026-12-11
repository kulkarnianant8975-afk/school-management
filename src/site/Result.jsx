import { useEffect, useState } from 'react';
import { api, classLabel } from '../lib.js';
import { Button, Field, Icon, Loading } from '../ui.jsx';
import { useSite } from './Site.jsx';

export function ReportCard({ data }) {
  const site = useSite();
  const { exam, student, result } = data;
  return (
    <div className="card report">
      <div className="report-head">
        <span className="report-school"><span className="school-mark sm">{site.school_name.charAt(0)}</span>{exam.name}</span>
        <h2>{student.name} · {classLabel(student.class)}</h2>
        <span className="muted">Admission No {student.adm_no}{student.roll_no ? ` · Roll No ${student.roll_no}` : ''}</span>
      </div>
      <table className="report-table">
        <tbody>
          {result.subjects.map((s) => (
            <tr key={s.name}><td>{s.name}</td><td className="num"><b>{s.marks ?? '-'}</b><span className="muted"> / {s.max}</span></td></tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total {result.percent}% · Grade {result.grade}</td>
            <td className="num"><span className={`badge ${result.pass ? 'badge-green' : 'badge-red'}`}>{result.pass ? 'PASS' : 'NEEDS IMPROVEMENT'}</span></td>
          </tr>
        </tfoot>
      </table>
      <a className="btn btn-dark btn-block" href={data.pdf} target="_blank" rel="noreferrer">
        <span className="pdf">PDF</span>Download report card
      </a>
    </div>
  );
}

export function ResultPage({ signed }) {
  const [form, setForm] = useState({ adm_no: '', dob: '' });
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signed) return;
    api(`/api/result/${signed}`).then((r) => setResults([r]), (e) => setError(e.message));
  }, [signed]);

  async function lookup(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { setResults((await api('/api/result/lookup', { method: 'POST', body: form })).results); } catch (err) { setError(err.message); setResults(null); } finally { setBusy(false); }
  }

  if (signed && !results && !error) return <Loading />;

  return (
    <div className="page narrow">
      <span className="eyebrow"><b>04</b>Result</span>
      <h1 className="page-title">Result online</h1>
      <p className="lead">Na line, na wait. See the report card and download the PDF.</p>
      {!signed && (
        <form className="card form" onSubmit={lookup}>
          <div className="grid-2">
            <Field label="Admission number"><input required placeholder="ADM-0001" value={form.adm_no} onChange={(e) => setForm({ ...form, adm_no: e.target.value })} /></Field>
            <Field label="Date of birth"><input required type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></Field>
          </div>
          <Button type="submit" busy={busy} icon="arrow">View Result</Button>
        </form>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      {results?.map((r) => <ReportCard key={r.exam.id} data={r} />)}
      {signed && results && <p className="muted center"><a href="/result"><Icon name="search" size={14} /> Look up another result</a></p>}
    </div>
  );
}
