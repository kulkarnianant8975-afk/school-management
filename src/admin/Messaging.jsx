import { useEffect, useState } from 'react';
import { api, useApi, classLabel, prettyDateTime, navigate } from '../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Icon, Loading, useAction } from '../ui.jsx';
import { PageHead, useMe } from './AdminApp.jsx';

// ───────────────────────── 05 Notice ─────────────────────────

export function NoticesAdminPage() {
  const me = useMe();
  const [form, setForm] = useState({ title: '', body: '', audience: 'all', public: true });
  const [count, setCount] = useState(null);
  const [sending, setSending] = useState(null); // { id, recipients }
  const [stats, setStats] = useState(null);
  const [run, busy] = useAction();
  const list = useApi('/api/staff/notices');

  useEffect(() => {
    api(`/api/staff/notices/audience?audience=${encodeURIComponent(form.audience)}`).then((r) => setCount(r.n));
  }, [form.audience]);

  // Live progress while the queue drains (API mode). Stops as soon as nothing is queued.
  useEffect(() => {
    if (!sending) return undefined;
    let stop = false;
    let t;
    const check = async () => {
      const s = await api(`/api/staff/notices/${sending.id}/stats`).catch(() => null);
      if (stop) return;
      if (s) setStats(s);
      if (s && !s.queued) { list.reload(); return; }
      t = setTimeout(check, 2000);
    };
    check();
    return () => { stop = true; clearTimeout(t); };
  }, [sending]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    const r = await run(() => api('/api/staff/notices', { method: 'POST', body: form }));
    if (r) { setStats({ total: r.recipients, sent: 0, queued: r.recipients, failed: 0, manual: 0 }); setSending(r); }
  }
  const done = sending && stats && !stats.queued;
  const byPhone = done && stats.manual > 0;

  return (
    <>
      <PageHead n="05" title="Notice" sub="Ek click mein, har parent tak. Holiday, event or urgent notice goes to every parent on WhatsApp." />
      <div className="notice-layout">
        <div className="card send-notice">
          <div className="send-head">
            <span><Icon name="notice" size={18} /> <b>Send Notice</b></span>
            <span className="muted small">{form.audience === 'all' ? 'All parents' : `${classLabel(form.audience)} parents`} · {count ?? '…'}</span>
          </div>
          {sending ? (
            <div className="sending">
              <div className="notice-preview"><b>🏫 {form.title}</b>{form.body && <p>{form.body}</p>}<small>— {me.school.principal}, {me.school.school_name}</small></div>
              {byPhone ? (
                <Button className="btn-block btn-lg" icon="send" onClick={() => navigate('/admin/whatsapp')}>Send {stats.manual} messages from WhatsApp</Button>
              ) : (
                <div className={`btn btn-block btn-lg ${done ? 'btn-success' : 'btn-primary'}`}>
                  {done ? <><Icon name="check" size={18} /> Sent</> : <><span className="spinner" /> Sending… {stats?.sent ?? 0}/{stats?.total}</>}
                </div>
              )}
              <div className="parent-dots">
                {Array.from({ length: Math.min(12, stats?.total ?? 0) }, (_, i) => (
                  <span key={i} className={`dot${(stats?.sent ?? 0) > i * ((stats?.total ?? 1) / 12) ? ' on' : ''}`} />
                ))}
              </div>
              {byPhone && <p className="center muted">WhatsApp API is not connected yet, so the {stats.manual} messages are ready in the outbox: one tap each sends them from the school’s WhatsApp.</p>}
              {done && !byPhone && <p className="center"><b>✓ Sent to {stats.sent} parents</b>{stats.failed ? <span className="red"> · {stats.failed} failed (see WhatsApp outbox)</span> : ''}</p>}
              {done && <Button variant="secondary" onClick={() => { setSending(null); setStats(null); setForm({ ...form, title: '', body: '' }); }}>Write another notice</Button>}
            </div>
          ) : (
            <>
              <Field label="Notice"><input placeholder="Kal school band rahega." value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
              <Field label="Details (optional)"><textarea rows={4} maxLength={900} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} placeholder="Heavy rain ke kaaran kal school band rahega. Parso normal time par school khulega." /></Field>
              <div className="grid-2">
                <Field label="Send to">
                  <select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                    <option value="all">All parents</option>{me.school.classes.map((c) => <option key={c} value={c}>{classLabel(c)} parents</option>)}
                  </select>
                </Field>
                <label className="check align-end"><input type="checkbox" checked={form.public} onChange={(e) => setForm({ ...form, public: e.target.checked })} /> Also show on website</label>
              </div>
              <Button className="btn-block btn-lg" icon="send" busy={busy} disabled={!form.title.trim() || !count} onClick={send}>Send to {count ?? ''} parents</Button>
            </>
          )}
        </div>
        <div>
          <h3 className="list-title">Sent notices</h3>
          {list.loading && !list.data ? <Loading /> : list.data?.length === 0 ? <Empty icon="notice" title="No notices sent yet" /> : (
            <div className="stack">
              {list.data?.map((n) => (
                <div key={n.id} className="card notice-card">
                  <div className="notice-meta">{prettyDateTime(n.created_at)} · {n.audience === 'all' ? 'All parents' : classLabel(n.audience)}{n.sent_by ? ` · ${n.sent_by}` : ''}</div>
                  <h3>{n.title}</h3>
                  {n.body && <p>{n.body}</p>}
                  <span className="small"><b className="green">✓ {n.stats.sent ?? 0} sent</b>{n.stats.manual ? <span className="amber"> · {n.stats.manual} to send</span> : ''}{n.stats.queued ? ` · ${n.stats.queued} sending` : ''}{n.stats.failed ? <span className="red"> · {n.stats.failed} failed</span> : ''}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ───────────────────────── WhatsApp outbox ─────────────────────────

const KIND_LABEL = {
  admission_received: 'Admission', fee_reminder: 'Fee reminder', fee_receipt: 'Receipt',
  absent_alert: 'Absent alert', result_published: 'Result', school_notice: 'Notice',
};
const STATUS_LABEL = { sent: 'sent', manual: 'to send', queued: 'sending', failed: 'failed' };
const STATUS_TONE = { sent: 'green', manual: 'amber', queued: 'blue', failed: 'red' };

export function OutboxPage() {
  const me = useMe();
  const [tab, setTab] = useState('messages');
  const [f, setF] = useState({ status: me.whatsapp_live ? '' : 'manual', kind: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data, error, loading, reload } = useApi(tab === 'messages' ? `/api/staff/messages?${qs}` : null, [qs, tab]);
  const templates = useApi(tab === 'templates' ? '/api/staff/templates' : null, [tab]);
  const [sentIds, setSentIds] = useState(() => new Set());
  const [run] = useAction();

  // Opens WhatsApp with the message typed in, and records it as sent.
  function sendByPhone(m) {
    window.open(m.phone_link, 'whatsapp');
    setSentIds((s) => new Set(s).add(m.id));
    api(`/api/staff/messages/${m.id}/sent`, { method: 'POST' }).then(() => window.dispatchEvent(new Event('sm:refresh-me')));
  }
  const waiting = (data ?? []).filter((m) => m.status === 'manual' && !sentIds.has(m.id));

  return (
    <>
      <PageHead title="WhatsApp outbox" sub={me.whatsapp_live
        ? 'Every message the system sends to parents, sent automatically.'
        : 'The WhatsApp API is not connected yet. Each message opens in WhatsApp already typed: just press send. Connect the API to make this fully automatic.'}>
        {tab === 'messages' && waiting.length > 0 && (
          <Button icon="send" onClick={() => sendByPhone(waiting[0])}>Send next ({waiting.length})</Button>
        )}
        {tab === 'messages' && <Button variant="secondary" icon="refresh" onClick={() => { setSentIds(new Set()); reload(); }}>Refresh</Button>}
      </PageHead>
      <div className="tabs">
        <button className={tab === 'messages' ? 'active' : ''} onClick={() => setTab('messages')}>Messages</button>
        <button className={tab === 'templates' ? 'active' : ''} onClick={() => setTab('templates')}>Meta templates</button>
      </div>
      {tab === 'templates' ? (
        templates.data ? (
          <>
            <p className="muted">For automatic sending, create these as <b>Utility</b> templates in WhatsApp Manager, with the same names and text. Language: English. The two marked “PDF” need a <b>Document</b> header.</p>
            <div className="plan-grid">
              {templates.data.map((t) => (
                <div key={t.name} className="card">
                  <div className="plan-top"><code>{t.name}</code>{t.header && <Badge tone="blue">PDF header</Badge>}</div>
                  <pre className="template-body">{t.body}</pre>
                </div>
              ))}
            </div>
          </>
        ) : <Loading />
      ) : (
        <>
          <div className="filters">
            <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="">All statuses</option><option value="manual">To send</option><option value="sent">Sent</option><option value="queued">Sending</option><option value="failed">Failed</option>
            </select>
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
              <option value="">All types</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input type="search" placeholder="Search mobile or text" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          </div>
          <ErrorBox error={error} />
          {loading && !data ? <Loading /> : data?.length === 0 ? <Empty icon="chat" title={f.status === 'manual' ? 'Nothing waiting. All messages are sent.' : 'No messages yet'} /> : (
            <div className="outbox">
              {data?.map((m) => {
                const status = sentIds.has(m.id) ? 'sent' : m.status;
                return (
                  <div key={m.id} className={`card wa-row${status === 'sent' && m.status === 'manual' ? ' wa-done' : ''}`}>
                    <div className="wa-meta">
                      <Badge tone="gray">{KIND_LABEL[m.kind] ?? m.kind}</Badge>
                      <span>+{m.to_mobile}</span>
                      <span className="muted small">{prettyDateTime(m.created_at)}</span>
                      <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status] ?? status}</Badge>
                      <span className="wa-actions">
                        {(status === 'manual' || status === 'failed') && /^91[6-9]\d{9}$/.test(m.to_mobile) && (
                          <Button size="sm" icon="send" onClick={() => sendByPhone(m)}>Send on WhatsApp</Button>
                        )}
                        {status === 'failed' && me.whatsapp_live && <Button size="sm" variant="ghost" onClick={() => run(() => api(`/api/staff/messages/${m.id}/retry`, { method: 'POST' }), 'Queued again').then(reload)}>Retry</Button>}
                      </span>
                    </div>
                    <div className="wa-bubble">
                      {m.preview}
                      {m.document_url && <a className="wa-doc" href={m.document_url.replace(/^https?:\/\/[^/]+/, '')} target="_blank" rel="noreferrer"><span className="pdf">PDF</span>{m.document_name}</a>}
                    </div>
                    {m.error && <div className="red small">{m.error}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
