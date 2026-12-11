import { useState } from 'react';
import { api, useApi, rupees, prettyDate, prettyDateTime, classLabel, todayLocal } from '../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Icon, Loading, Modal, useAction, useToast } from '../ui.jsx';
import { PageHead, useMe } from './AdminApp.jsx';

export function FeesAdminPage() {
  const [tab, setTab] = useState('bills');
  const [creating, setCreating] = useState(false);
  const plans = useApi('/api/staff/fees/plans');
  return (
    <>
      <PageHead n="02" title="Fees" sub="Reminders go on WhatsApp automatically before and after the due date. Receipts go the moment a fee is paid.">
        <Button icon="plus" onClick={() => setCreating(true)}>New fee</Button>
      </PageHead>
      <div className="tabs">
        <button className={tab === 'bills' ? 'active' : ''} onClick={() => setTab('bills')}>Student fees</button>
        <button className={tab === 'plans' ? 'active' : ''} onClick={() => setTab('plans')}>Fee heads by class</button>
      </div>
      {tab === 'plans' ? <Plans plans={plans} /> : <Bills plans={plans.data ?? []} />}
      {creating && <NewPlanModal onClose={() => setCreating(false)} onDone={() => { setCreating(false); plans.reload(); setTab('plans'); }} />}
    </>
  );
}

function Plans({ plans }) {
  const [run, busy] = useAction();
  const { data, error, loading } = plans;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data.length) return <Empty icon="fees" title="No fees yet">Create a fee such as “Term 2 fees ₹12,500, due 15 Jan” for one or more classes.</Empty>;
  return (
    <div className="plan-grid">
      {data.map((p) => {
        const pct = p.invoices ? Math.round((p.paid / p.invoices) * 100) : 0;
        return (
          <div key={p.id} className="card plan">
            <div className="plan-top"><Badge tone="blue">{classLabel(p.class)}</Badge><span className="muted small">Due {prettyDate(p.due_date)}</span></div>
            <h3>{p.title}</h3>
            <strong className="plan-amount">{rupees(p.amount)}</strong>
            <div className="progress"><span style={{ width: `${pct}%` }} /></div>
            <div className="plan-nums">
              <span><b>{p.paid}</b>/{p.invoices} paid</span>
              <span className="green">{rupees(p.collected)}</span>
              <span className="amber">{rupees(p.pending)} pending</span>
            </div>
            {p.paid < p.invoices && (
              <Button variant="secondary" size="sm" icon="send" busy={busy}
                onClick={() => run(() => api(`/api/staff/fees/plans/${p.id}/remind`, { method: 'POST' }), (r) => `Reminder queued for ${r.sent} parent(s)`)}>
                Remind unpaid now
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Bills({ plans }) {
  const me = useMe();
  const toast = useToast();
  const [f, setF] = useState({ status: 'unpaid', class: '', plan: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useApi(`/api/staff/fees/invoices?${qs}`, [qs]);
  const [paying, setPaying] = useState(null);
  const [run, busy] = useAction();
  const today = todayLocal();
  const total = (data ?? []).reduce((a, x) => a + x.amount, 0);
  const copy = (inv) => {
    navigator.clipboard?.writeText(`${window.location.origin}/pay/${inv.token}`);
    toast('Payment link copied');
  };
  return (
    <>
      <div className="filters">
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="unpaid">Unpaid</option><option value="overdue">Overdue</option><option value="paid">Paid</option><option value="">All</option>
        </select>
        <select value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })}>
          <option value="">All fee heads</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.title} · {classLabel(p.class)}</option>)}
        </select>
        <select value={f.class} onChange={(e) => setF({ ...f, class: e.target.value })}>
          <option value="">All classes</option>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)}</option>)}
        </select>
        <input type="search" placeholder="Search student, adm. no, receipt" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <ErrorBox error={error} />
      {data && <p className="muted small">{data.length} fee(s) · {rupees(total)}</p>}
      {loading && !data ? <Loading /> : data?.length === 0 ? <Empty icon="fees" title="Nothing here" /> : (
        <div className="table-wrap card flush">
          <table className="table">
            <thead><tr><th>Student</th><th>Fee</th><th className="num">Amount</th><th>Due</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data?.map((inv) => {
                const reminders = JSON.parse(inv.reminders_sent).length;
                const overdue = inv.status === 'unpaid' && inv.due_date < today;
                return (
                  <tr key={inv.id}>
                    <td><b>{inv.student_name}</b><div className="muted small">{inv.adm_no} · {classLabel(inv.class)}-{inv.section}</div></td>
                    <td>{inv.title}</td>
                    <td className="num"><b>{rupees(inv.amount)}</b></td>
                    <td className={overdue ? 'red' : ''}>{prettyDate(inv.due_date)}</td>
                    <td>
                      {inv.status === 'paid'
                        ? <><Badge tone="green">Paid</Badge><div className="muted small">{inv.receipt_no} · {inv.method} · {prettyDateTime(inv.paid_at)}</div></>
                        : <><Badge tone={overdue ? 'red' : 'amber'}>{overdue ? 'Overdue' : 'Unpaid'}</Badge>{reminders > 0 && <div className="muted small">{reminders} reminder(s) sent</div>}</>}
                    </td>
                    <td className="row-actions">
                      {inv.status === 'paid' ? (
                        <a className="btn btn-ghost btn-sm" href={`/receipt/${inv.token}.pdf`} target="_blank" rel="noreferrer"><Icon name="download" size={15} />Receipt</a>
                      ) : (
                        <>
                          <Button size="sm" onClick={() => setPaying(inv)}>Mark paid</Button>
                          <Button size="sm" variant="ghost" disabled={busy} title="Send WhatsApp reminder now"
                            onClick={() => run(() => api(`/api/staff/fees/invoices/${inv.id}/remind`, { method: 'POST' }), 'Reminder queued').then(reload)}>Remind</Button>
                          <Button size="sm" variant="ghost" onClick={() => copy(inv)} title="Copy payment link">Link</Button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {paying && <PayModal inv={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); reload(); }} />}
    </>
  );
}

function PayModal({ inv, onClose, onDone }) {
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [run, busy] = useAction();
  const save = () => run(() => api(`/api/staff/fees/invoices/${inv.id}/pay`, { method: 'POST', body: { method, reference } }),
    (r) => `Paid · receipt ${r.receipt_no} sent on WhatsApp`).then((r) => r && onDone());
  return (
    <Modal title="Record payment" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} busy={busy} icon="check">Mark paid &amp; send receipt</Button></>}>
      <div className="pay-summary"><div><b>{inv.student_name}</b><span className="muted">{inv.title} · {inv.adm_no}</span></div><strong>{rupees(inv.amount)}</strong></div>
      <div className="grid-2">
        <Field label="Paid by"><select value={method} onChange={(e) => setMethod(e.target.value)}>{['Cash', 'UPI', 'Cheque', 'Bank transfer', 'Card'].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reference" hint="UPI ref / cheque no (optional)"><input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      </div>
      <p className="muted small">The parent gets the PDF receipt on WhatsApp straight away.</p>
    </Modal>
  );
}

function NewPlanModal({ onClose, onDone }) {
  const me = useMe();
  const [p, setP] = useState({ title: '', amount: '', due_date: '', classes: [] });
  const [run, busy] = useAction();
  const toggle = (c) => setP({ ...p, classes: p.classes.includes(c) ? p.classes.filter((x) => x !== c) : [...p.classes, c] });
  const save = () => run(() => api('/api/staff/fees/plans', { method: 'POST', body: p }),
    (r) => `Fee created · ${r.reduce((a, x) => a + x.invoices, 0)} student(s) billed`).then((r) => r && onDone());
  return (
    <Modal title="New fee" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={save} busy={busy}>Create &amp; bill students</Button></>}>
      <div className="grid-2">
        <Field label="Fee title" className="span-2"><input placeholder="Term 2 fees" value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} /></Field>
        <Field label="Amount (₹) per student"><input type="number" min="1" value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} /></Field>
        <Field label="Due date"><input type="date" value={p.due_date} onChange={(e) => setP({ ...p, due_date: e.target.value })} /></Field>
      </div>
      <Field label="Classes">
        <div className="chip-select">
          <button type="button" className={`chip${p.classes.length === me.school.classes.length ? ' on' : ''}`}
            onClick={() => setP({ ...p, classes: p.classes.length === me.school.classes.length ? [] : [...me.school.classes] })}>All classes</button>
          {me.school.classes.map((c) => <button type="button" key={c} className={`chip${p.classes.includes(c) ? ' on' : ''}`} onClick={() => toggle(c)}>{classLabel(c)}</button>)}
        </div>
      </Field>
      <p className="muted small">Every active student in these classes gets this fee. WhatsApp reminders follow the schedule in Settings.</p>
    </Modal>
  );
}
