import { useEffect, useState } from 'react';
import { api, rupees, prettyDate, classLabel, query, todayLocal } from '../lib.js';
import { Badge, Button, Field, Icon, Link, Loading } from '../ui.jsx';
import { useSite } from './Site.jsx';

export function FeesPage() {
  const [form, setForm] = useState({ adm_no: '', mobile: '' });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function lookup(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { setData(await api('/api/fees/lookup', { method: 'POST', body: form })); } catch (err) { setError(err.message); setData(null); } finally { setBusy(false); }
  }

  const today = todayLocal();
  return (
    <div className="page narrow">
      <span className="eyebrow"><b>02</b>Fees</span>
      <h1 className="page-title">Pay school fees</h1>
      <p className="lead">Payment hua… toh <span className="hl">receipt</span> bhi <em>khud!</em> It comes on WhatsApp the moment fees are paid.</p>
      <form className="card form" onSubmit={lookup}>
        <div className="grid-2">
          <Field label="Admission number"><input required placeholder="ADM-0001" value={form.adm_no} onChange={(e) => setForm({ ...form, adm_no: e.target.value })} /></Field>
          <Field label="Parent mobile (registered)">
            <div className="input-prefix"><span>+91</span><input required inputMode="numeric" maxLength={11} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></div>
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <Button type="submit" busy={busy} icon="search">Show fees</Button>
      </form>

      {data && (
        <div className="card">
          <div className="student-line">
            <strong>{data.student.name}</strong>
            <span className="muted">{classLabel(data.student.class)}-{data.student.section} · {data.student.adm_no}</span>
          </div>
          {data.invoices.length === 0 && <p className="muted">No fees are due.</p>}
          <div className="fee-list">
            {data.invoices.map((inv) => (
              <div key={inv.id} className="fee-row">
                <div>
                  <strong>{inv.title}</strong>
                  <span className="muted">{inv.status === 'paid' ? `Paid ${prettyDate(inv.paid_at)} · ${inv.receipt_no}` : `Due ${prettyDate(inv.due_date)}`}</span>
                </div>
                <div className="fee-right">
                  <strong>{rupees(inv.amount)}</strong>
                  {inv.status === 'paid'
                    ? <a className="btn btn-secondary btn-sm" href={`/receipt/${inv.token}.pdf`} target="_blank" rel="noreferrer"><Icon name="download" size={15} />Receipt</a>
                    : <Link to={`/pay/${inv.token}`} className="btn btn-primary btn-sm">{inv.due_date < today ? 'Pay now (overdue)' : 'Pay now'}</Link>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function PayPage({ token }) {
  const site = useSite();
  const [inv, setInv] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  const load = () => api(`/api/pay/${token}`).then(setInv, (e) => setError(e.message));
  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from Razorpay: confirm the payment with the server (a few tries while the bank settles).
  useEffect(() => {
    if (!query().done || !inv || inv.status !== 'unpaid') return undefined;
    setChecking(true);
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      try {
        const r = await api(`/api/pay/${token}/check`, { method: 'POST' });
        if (r.status === 'paid' || tries >= 6) { clearInterval(timer); setChecking(false); load(); }
      } catch { clearInterval(timer); setChecking(false); }
    }, 2500);
    return () => clearInterval(timer);
  }, [inv?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function payOnline() {
    setBusy(true);
    try { window.location.href = (await api(`/api/pay/${token}/online`, { method: 'POST' })).url; } catch (e) { setError(e.message); setBusy(false); }
  }

  if (error) return <div className="page narrow"><div className="alert alert-error">{error}</div></div>;
  if (!inv) return <Loading />;

  return (
    <div className="page narrow">
      <span className="eyebrow"><b>02</b>Fees</span>
      <div className="card pay-card">
        <div className="pay-head">
          <div>
            <span className="muted">{inv.student_name} · {classLabel(inv.class)}-{inv.section} · {inv.adm_no}</span>
            <h1>{inv.title}</h1>
            <span className="muted">Due date: {prettyDate(inv.due_date)}</span>
          </div>
          <div className="pay-amount">{rupees(inv.amount)}</div>
        </div>

        {inv.status === 'paid' ? (
          <div className="paid-box">
            <div className="success-icon small"><Icon name="check" size={22} stroke={2.6} /></div>
            <div>
              <strong>Paid · Receipt {inv.receipt_no}</strong>
              <span className="muted">{prettyDate(inv.paid_at)} · {inv.method}. The receipt has also been sent on WhatsApp.</span>
            </div>
            <a className="btn btn-primary" href={inv.receipt_url} target="_blank" rel="noreferrer"><Icon name="download" size={16} />Download receipt</a>
          </div>
        ) : checking ? (
          <div className="paid-box"><span className="spinner spinner-blue" /><strong>Confirming your payment with the bank…</strong></div>
        ) : (
          <div className="pay-options">
            {inv.online && (
              <Button className="btn-block btn-lg" busy={busy} onClick={payOnline} icon="bolt">Pay {rupees(inv.amount)} via UPI / Card</Button>
            )}
            {inv.upi && (
              <div className="upi-box">
                <img src={inv.upi_qr} alt="UPI QR code" width="180" height="180" />
                <div>
                  <strong>{inv.online ? 'Or scan and pay by any UPI app' : 'Scan and pay by any UPI app'}</strong>
                  <p className="muted">UPI ID: <b>{inv.upi_id}</b>. Amount {rupees(inv.amount)}.</p>
                  <a className="btn btn-secondary btn-sm upi-intent" href={inv.upi}>Open UPI app</a>
                  <p className="muted small">After paying by QR, the office confirms the payment and your receipt comes on WhatsApp.</p>
                </div>
              </div>
            )}
            {!inv.online && !inv.upi && <p className="muted">Please pay at the school office{site.phone ? ` (${site.phone})` : ''}. Your receipt will come on WhatsApp.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
