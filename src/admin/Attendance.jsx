import { useEffect, useState } from 'react';
import { api, classLabel, prettyDate, prettyDateTime, todayLocal, initials } from '../lib.js';
import { Button, Empty, ErrorBox, Loading, useAction } from '../ui.jsx';
import { PageHead, useMe } from './AdminApp.jsx';

const CYCLE = { P: 'A', A: 'L', L: 'P' };
const LABEL = { P: 'Present', A: 'Absent', L: 'Leave' };

export function AttendancePage() {
  const me = useMe();
  const [date, setDate] = useState(todayLocal());
  const [cls, setCls] = useState(() => localStorage.getItem('sm_att_class') || me.school.classes[0]);
  const [section, setSection] = useState(() => localStorage.getItem('sm_att_section') || 'A');
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});
  const [error, setError] = useState(null);
  const [run, busy] = useAction();

  const load = () => {
    setData(null);
    api(`/api/staff/attendance?date=${date}&class=${encodeURIComponent(cls)}&section=${section}`).then((d) => {
      setData(d);
      // Unmarked students start as present: the teacher only taps the absent ones.
      setMarks(Object.fromEntries(d.students.map((s) => [s.id, s.status ?? 'P'])));
      setError(null);
    }, setError);
  };
  useEffect(() => {
    localStorage.setItem('sm_att_class', cls);
    localStorage.setItem('sm_att_section', section);
    load();
  }, [date, cls, section]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = Object.values(marks).reduce((a, s) => ({ ...a, [s]: (a[s] ?? 0) + 1 }), {});
  const save = () => run(
    () => api('/api/staff/attendance', { method: 'POST', body: { date, class: cls, section, entries: Object.entries(marks).map(([student_id, status]) => ({ student_id, status })) } }),
    (r) => (r.notified
      ? `Saved · ${r.notified} parent(s) informed on WhatsApp now`
      : counts.A && date === data.today ? `Saved · parents of ${counts.A} absent student(s) will get WhatsApp at ${data.notify_time}` : 'Attendance saved'),
  ).then((r) => r && load());

  return (
    <>
      <PageHead n="03" title="Attendance" sub={`Tap a student to mark absent. Parents of absent students get a WhatsApp message by ${data?.notify_time ?? '10:00'}.`} />
      <div className="filters">
        <input type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
        <select value={cls} onChange={(e) => setCls(e.target.value)}>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}</select>
        <select value={section} onChange={(e) => setSection(e.target.value)}>{(me.school.sections ?? ['A', 'B']).map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : data.students.length === 0 ? <Empty icon="students" title={`No students in ${classLabel(cls)}-${section}`} /> : (
        <div className="card att-card">
          <div className="att-head">
            <div>
              <h3>{classLabel(cls)}-{section} · Attendance</h3>
              <span className="muted small">{prettyDate(date)}{data.session ? ` · saved ${prettyDateTime(data.session.marked_at)}${data.session.marked_by ? ` by ${data.session.marked_by}` : ''}` : ' · not saved yet'}</span>
            </div>
            <div className="att-counts">
              <span className="green"><b>{counts.P ?? 0}</b> P</span>
              <span className="red"><b>{counts.A ?? 0}</b> A</span>
              {counts.L ? <span className="amber"><b>{counts.L}</b> L</span> : null}
            </div>
          </div>
          <div className="att-list">
            {data.students.map((s) => {
              const st = marks[s.id];
              return (
                <button key={s.id} className={`att-row st-${st}`} onClick={() => setMarks({ ...marks, [s.id]: CYCLE[st] })} aria-label={`${s.name}: ${LABEL[st]}`}>
                  <span className="avatar">{initials(s.name)}</span>
                  <span className="att-name">{s.name}<small>Roll {s.roll_no}{s.notified_at ? ' · parent informed' : ''}</small></span>
                  <span className={`att-pill pill-${st}`}>{st}</span>
                </button>
              );
            })}
          </div>
          <div className="att-foot">
            <Button variant="ghost" onClick={() => setMarks(Object.fromEntries(data.students.map((s) => [s.id, 'P'])))}>All present</Button>
            <Button onClick={save} busy={busy} className="btn-lg">Save attendance</Button>
          </div>
        </div>
      )}
    </>
  );
}
