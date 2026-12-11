import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSite, goToSection } from './Site.jsx';
import { Icon, Link } from '../ui.jsx';
import { classLabel, initials, telOf, hasRealAddress } from '../lib.js';
import { CampusStory, StepLinks } from './CampusStory.jsx';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/** Heavy fade-up as a block enters the viewport. */
function Reveal({ children, className = '', delay = 0, as: Tag = 'div', style, ...rest }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (reducedMotion() || !('IntersectionObserver' in window)) { setShown(true); return undefined; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} className={`rv${shown ? ' in' : ''} ${className}`} style={{ '--d': `${delay}ms`, ...style }} {...rest}>{children}</Tag>;
}

/** Pill button with its arrow nested in its own circle. */
function Pill({ to, href, onClick, children, icon = 'arrow', tone = 'dark', size }) {
  const cls = `pill pill-${tone}${size ? ` pill-${size}` : ''}`;
  const inner = <>{children}<span className="pill-ico"><Icon name={icon} size={15} /></span></>;
  if (to) return <Link to={to} className={cls}>{inner}</Link>;
  if (href) return <a href={href} className={cls}>{inner}</a>;
  return <button type="button" className={cls} onClick={onClick}>{inner}</button>;
}

/** Double-bezel frame: a machined outer tray holding the inner content. */
const Bezel = ({ className = '', children, as: Tag = 'div', ...rest }) => (
  <Tag className={`bezel ${className}`} {...rest}><div className="bezel-core">{children}</div></Tag>
);

function SectionHead({ kicker, title, sub, center, light }) {
  return (
    <Reveal className={`ed-head${center ? ' center' : ''}${light ? ' light' : ''}`}>
      <span className="eyebrow-pill">{kicker}</span>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </Reveal>
  );
}

// ───────────── Campus story: which camera stop tells which facility ─────────────
const TARGETS = [
  ['classroom', /class|smart|teach/i], ['library', /librar|book|read/i], ['lab', /lab|science|computer/i],
  ['sports', /\bsports?\b|\bplay|\bgames?\b|yoga|activit|athlet/i], ['transport', /\bbus|transport|\bvan\b/i], ['gate', /\bsafe|cctv|secur|\bgate/i],
];

function storySteps(site) {
  const groups = new Map();
  for (const f of site.facilities) {
    const t = TARGETS.find(([, re]) => re.test(`${f.title} ${f.text}`))?.[0];
    if (!t) continue;
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(f);
  }
  const steps = [{ kind: 'hero', stop: 'wide' }, { kind: 'about', stop: 'main', label: site.school_name, id: 'about' }];
  for (const [t] of TARGETS) {
    if (groups.has(t)) steps.push({ kind: 'place', stop: t, label: groups.get(t)[0].title, items: groups.get(t) });
  }
  const firstPlace = steps.findIndex((x) => x.kind === 'place');
  if (firstPlace > 0) steps[firstPlace].id = 'facilities';
  steps.push({ kind: 'final', stop: 'end' });
  return steps;
}

function LatestNotice({ notices }) {
  if (!notices.length) return null;
  const n = notices[0];
  const d = new Date(`${n.created_at.replace(' ', 'T')}Z`);
  return (
    <div className="wrap">
      <Reveal className="latest">
        <span className="latest-tag">Latest</span>
        <span className="latest-date">{d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
        <span className="latest-title">{n.title}</span>
        <Link to="/notices" className="latest-all">All notices <Icon name="arrow" size={14} /></Link>
      </Reveal>
    </div>
  );
}

const QUICK = [
  { to: '/admission', icon: 'admission', title: 'Admission', sub: 'Apply online in two minutes' },
  { to: '/fees', icon: 'fees', title: 'Fees', sub: 'Pay by UPI, receipt instantly' },
  { to: '/result', icon: 'result', title: 'Results', sub: 'Report card and PDF' },
  { to: '/notices', icon: 'notice', title: 'Notices', sub: 'Holidays and circulars' },
];

// ───────────── 4. Academics: growth staircase ─────────────
function stagesFor(classes) {
  const num = classes.filter((c) => /^\d+$/.test(c)).map(Number);
  const pre = classes.filter((c) => !/^\d+$/.test(c));
  const range = (a, b) => num.filter((n) => n >= a && n <= b);
  const label = (list) => (list.length === 1 ? classLabel(String(list[0])) : `Class ${list[0]}–${list[list.length - 1]}`);
  return [
    pre.length && { name: 'Pre-Primary', classes: pre.join(' · '), icon: 'star', text: 'Play-way learning, rhymes, phonics and numbers.' },
    range(1, 4).length && { name: 'Primary', classes: label(range(1, 4)), icon: 'book', text: 'Strong reading, writing and maths basics.' },
    range(5, 7).length && { name: 'Middle School', classes: label(range(5, 7)), icon: 'lab', text: 'Science, languages and projects with practicals.' },
    range(8, 12).length && { name: 'Secondary', classes: label(range(8, 12)), icon: 'award', text: 'Focused board preparation and guidance.' },
  ].filter(Boolean);
}

function Staircase({ stages }) {
  return (
    <div className="stairs" style={{ '--n': stages.length }}>
      {stages.map((s, j) => (
        <Reveal key={s.name} delay={j * 140} className="step" style={{ '--i': j }}>
          <div className="step-card">
            <span className="step-num">{String(j + 1).padStart(2, '0')}</span>
            <span className="step-icon"><Icon name={s.icon} size={22} /></span>
            <h3>{s.name}</h3>
            <span className="step-classes">{s.classes}</span>
            <p>{s.text}</p>
          </div>
          <div className="step-block" aria-hidden="true"><span className="sb-top" /><span className="sb-front" /><span className="sb-side" /></div>
        </Reveal>
      ))}
    </div>
  );
}

// ───────────── 6. Parent corner: tilted 3D phone ─────────────
const SCENES = [
  { label: 'Admission', msgs: [<><b className="wa-title">✅ Admission form received!</b>Student: Your child<br />Application No: APP-0142</>] },
  { label: 'Fees', msgs: [<><b className="wa-title">🔔 Fees Reminder</b>Term 2 fees due on 15 Jan<span className="wa-pay">Pay via UPI</span></>, 'out:Paid via UPI ✓✓', <><span className="wa-file"><span className="pdf">PDF</span>Fee_Receipt.pdf</span>Receipt ready ✅</>] },
  { label: 'Attendance', msgs: ['center:Today · 10:00 AM', 'Your child is absent today. Please contact the school. 🙏'] },
  { label: 'Result', msgs: [<><b className="wa-title">📄 Result is out</b>View online or download</>, <span className="wa-file"><span className="pdf">PDF</span>ReportCard.pdf</span>] },
  { label: 'Notice', msgs: [<><b className="wa-title">📢 Notice</b>School will remain closed tomorrow.</>] },
];

function Phone3D({ site }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const t = setInterval(() => setI((x) => (x + 1) % SCENES.length), 3200);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="phone3d-stage" aria-hidden="true">
      <div className="phone3d">
        <div className="p3-screen">
          <div className="p3-head"><span className="school-mark" style={{ width: 28, height: 28, fontSize: 13 }}>{site.school_name.charAt(0)}</span><span><b>{site.school_name}</b><small>online</small></span></div>
          <div className="p3-chat" key={i}>
            <span className="scene-pill">{SCENES[i].label}</span>
            {SCENES[i].msgs.map((m, j) => {
              const [kind, text] = typeof m === 'string' && m.includes(':') ? m.split(/:(.*)/s) : [null, m];
              return <div key={j} className={`bubble${kind === 'out' ? ' out' : ''}${kind === 'center' ? ' center' : ''}`} style={{ '--d': `${200 + j * 550}ms` }}>{text}</div>;
            })}
          </div>
        </div>
        <span className="p3-side" />
      </div>
      <span className="phone3d-shadow" />
    </div>
  );
}

const AUTOMATION = [
  { icon: 'admission', title: 'Admission number', text: 'Sent the moment you apply.' },
  { icon: 'fees', title: 'Fee reminders & receipts', text: 'Reminder before the due date; PDF receipt after paying.' },
  { icon: 'attendance', title: 'Absent alert by 10 AM', text: 'Know the same morning.' },
  { icon: 'result', title: 'Results online', text: 'Report card on WhatsApp and here.' },
  { icon: 'notice', title: 'Notices in one click', text: 'Holidays and circulars to every parent.' },
];

// ───────────── 7. Gallery: 3D coverflow ─────────────
function Coverflow({ images }) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(null);
  const n = images.length;
  const go = useCallback((d) => setI((x) => (x + d + n) % n), [n]);
  const touch = useRef(null);
  useEffect(() => {
    if (open === null) return undefined;
    const key = (e) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') setOpen((x) => (x + 1) % n);
      if (e.key === 'ArrowLeft') setOpen((x) => (x - 1 + n) % n);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, n]);
  return (
    <>
      <div className="coverflow" onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); }}
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (touch.current ?? 0); if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }}>
        <div className="cf-stage">
          {images.map((src, j) => {
            let off = j - i;
            if (off > n / 2) off -= n;
            if (off < -n / 2) off += n;
            const abs = Math.abs(off);
            if (abs > 3) return null;
            return (
              <button key={src + j} className={`cf-item${off === 0 ? ' center' : ''}`}
                style={{ '--off': off, '--abs': abs, zIndex: 10 - abs }}
                onClick={() => (off === 0 ? setOpen(j) : setI(j))}
                aria-label={off === 0 ? 'Open photo' : `Show photo ${j + 1}`} tabIndex={abs > 1 ? -1 : 0}>
                <img src={src} alt="" loading="lazy" />
              </button>
            );
          })}
        </div>
        <div className="cf-controls">
          <button onClick={() => go(-1)} aria-label="Previous photo"><Icon name="left" size={20} /></button>
          <span>{i + 1} / {n}</span>
          <button onClick={() => go(1)} aria-label="Next photo"><Icon name="right" size={20} /></button>
        </div>
      </div>
      {open !== null && (
        <div className="lightbox" onClick={() => setOpen(null)} role="dialog" aria-label="Photo">
          <img src={images[open]} alt="" onClick={(e) => e.stopPropagation()} />
          <button className="lb-btn lb-close" onClick={() => setOpen(null)} aria-label="Close"><Icon name="x" size={22} /></button>
          <button className="lb-btn lb-prev" onClick={(e) => { e.stopPropagation(); setOpen((open - 1 + n) % n); }} aria-label="Previous"><Icon name="left" size={24} /></button>
          <button className="lb-btn lb-next" onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % n); }} aria-label="Next"><Icon name="right" size={24} /></button>
        </div>
      )}
    </>
  );
}


export function HomePage() {
  const site = useSite();
  const stages = stagesFor(site.classes);
  const first = site.classes[0];
  const last = site.classes[site.classes.length - 1];
  const tel = telOf(site.phone);
  const steps = useMemo(() => storySteps(site), [site]);
  return (
    <>
      <CampusStory site={site} steps={steps} renderStep={(st, i) => {
        if (st.kind === 'hero') {
          return (
            <div className="story-card story-hero">
              <span className="eyebrow-pill"><i className={site.admissions_open ? 'live' : ''} />{site.admissions_open ? `Admissions open · ${site.session}` : site.city}</span>
              <h1>{site.hero_title || <>Welcome to <em>{site.school_name}</em></>}</h1>
              <p>{site.hero_subtitle || site.tagline}</p>
              <div className="ed-hero-ctas">
                {site.admissions_open && <Pill to="/admission">Apply for {site.session}</Pill>}
                <Pill onClick={() => goToSection('about')} tone="light" icon="arrow">Tour the campus</Pill>
              </div>
              <StepLinks links={[['/fees', 'fees', 'Pay fees'], ['/result', 'result', 'Results'], ['/notices', 'notice', 'Notices']]} />
            </div>
          );
        }
        if (st.kind === 'about') {
          return (
            <div className="story-card" id={st.id}>
              <span className="eyebrow-pill">Our campus</span>
              <h2>A school that grows <em>with</em> your child.</h2>
              <p>{site.about_text}</p>
              <ul className="ed-points">
                <li><span><Icon name="check" size={14} /></span>{classLabel(first)} to {classLabel(last)}{site.affiliation ? ` · ${site.affiliation}` : ''}</li>
                <li><span><Icon name="check" size={14} /></span>Every update reaches parents on WhatsApp</li>
              </ul>
            </div>
          );
        }
        if (st.kind === 'place') {
          const pics = st.items.filter((f) => f.image).slice(0, 2);
          return (
            <div className="story-card" id={st.id}>
              <span className="eyebrow-pill">Campus tour · {String(i - 1).padStart(2, '0')}</span>
              <h2>{st.items.map((f) => f.title).join(' & ')}</h2>
              {st.items.map((f) => <p key={f.title}>{f.text}</p>)}
              {pics.length > 0 && <div className="story-pics">{pics.map((f) => <img key={f.image} src={f.image} alt="" loading="lazy" />)}</div>}
            </div>
          );
        }
        return (
          <div className="story-card final-card">
            <span className="eyebrow-pill">For parents</span>
            <h2>Every update, straight to your <em>WhatsApp</em>.</h2>
            <p>Admission number, fee reminders and receipts, a 10 AM absent alert, results and notices. No app to install.</p>
            <div className="ed-hero-ctas">
              {site.admissions_open && <Pill to="/admission">Apply for {site.session}</Pill>}
              {tel && <Pill href={`tel:${tel}`} tone="light" icon="phone">Book a campus visit</Pill>}
            </div>
          </div>
        );
      }} />

      <LatestNotice notices={site.notices} />

      <section className="wrap quick-bento">
        {QUICK.map((q, j) => (
          <Reveal key={q.to} delay={j * 70}>
            <Link to={q.to} className="qb">
              <span className="qb-ico"><Icon name={q.icon} size={22} /></span>
              <span className="qb-text"><b>{q.title}</b><small>{q.sub}</small></span>
              <span className="qb-go"><Icon name="arrow" size={15} /></span>
            </Link>
          </Reveal>
        ))}
      </section>

      {site.stats.length > 0 && (
        <section className="wrap stats-row">
          {site.stats.map((s, j) => <Reveal key={s.label} delay={j * 80} className="stat-cell"><b>{s.value}</b><span>{s.label}</span></Reveal>)}
        </section>
      )}

      {site.principal_message && (
        <section className="wrap ed-section">
          <Reveal>
            <Bezel className="principal-bezel">
              <div className="pr-grid">
                <div className="pr-photo">
                  {site.principal_photo ? <img src={site.principal_photo} alt={site.principal_name || 'Principal'} /> : <span>{initials(site.principal_name || 'Principal')}</span>}
                </div>
                <div className="pr-copy">
                  <span className="eyebrow-pill">From the principal’s desk</span>
                  <blockquote>“{site.principal_message}”</blockquote>
                  <div className="pr-sign"><b>{site.principal_name || 'Principal'}</b><span>Principal, {site.school_name}</span></div>
                </div>
              </div>
            </Bezel>
          </Reveal>
        </section>
      )}

      <section id="academics" className="ed-section academics3d">
        <div className="wrap">
          <SectionHead center kicker="Academics" title={<>A step up, <em>every</em> year.</>} sub={`From ${classLabel(first)} to ${classLabel(last)}, each stage builds on the last.`} />
          <Staircase stages={stages} />
        </div>
      </section>

      {site.gallery_images.length > 0 && (
        <section id="gallery" className="ed-section gallery3d">
          <div className="wrap"><SectionHead center kicker="Gallery" title={<>Life at <em>school</em>.</>} /></div>
          <Coverflow images={site.gallery_images} />
        </section>
      )}

      <section className="ed-dark">
        <div className="wrap parents3d-inner">
          <div>
            <SectionHead light kicker="Parent corner" title={<>Every update, straight to your <em>WhatsApp</em>.</>} sub="No app to install. No calls to the office." />
            <div className="auto-list3d">
              {AUTOMATION.map((a, j) => (
                <Reveal key={a.title} delay={j * 70} className="al-item">
                  <span><Icon name={a.icon} size={19} /></span>
                  <div><b>{a.title}</b><p>{a.text}</p></div>
                </Reveal>
              ))}
            </div>
          </div>
          <Phone3D site={site} />
        </div>
      </section>

      <section id="contact" className="wrap ed-section ed-contact">
        <Reveal>
          <Bezel className="h-full">
            <div className="card-head"><h3>Notice board</h3><Link to="/notices" className="feature-link">All <Icon name="arrow" size={14} /></Link></div>
            {site.notices.length === 0 ? <p className="muted">No notices right now.</p> : (
              <ul className="notice-list">
                {site.notices.slice(0, 4).map((n) => {
                  const d = new Date(`${n.created_at.replace(' ', 'T')}Z`);
                  return (
                    <li key={n.id}>
                      <span className="date-badge"><b>{d.getDate()}</b>{d.toLocaleString('en-IN', { month: 'short' })}</span>
                      <span><b>{n.title}</b>{n.body && n.body !== n.title && <small>{n.body}</small>}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Bezel>
        </Reveal>
        <Reveal delay={80}>
          <Bezel className="h-full">
            <h3>Visit us</h3>
            <div className="contact-lines">
              {site.address && <span><Icon name="pin" size={17} />{site.address}</span>}
              {site.phone && (tel ? <a href={`tel:${tel}`}><Icon name="phone" size={17} />{site.phone}</a> : <span><Icon name="phone" size={17} />{site.phone}</span>)}
              {site.email && <a href={`mailto:${site.email}`}><Icon name="mail" size={17} />{site.email}</a>}
              {site.school_timing && <span><Icon name="clock" size={17} />{site.school_timing}</span>}
            </div>
            {hasRealAddress(site.address) ? (
              <div className="map"><iframe title={`Map: ${site.school_name}`} loading="lazy" referrerPolicy="no-referrer-when-downgrade"
                src={`https://maps.google.com/maps?q=${encodeURIComponent(`${site.school_name}, ${site.address}`)}&z=15&output=embed`} /></div>
            ) : (
              <div className="map map-empty"><Icon name="pin" size={26} /><span>The map appears once the school’s full address with PIN code is added.</span></div>
            )}
          </Bezel>
        </Reveal>
      </section>

      <section className="wrap ed-section">
        <Reveal className="cta-photo" style={{ '--img': `url(${site.hero_images[1] || site.hero_images[0] || '/images/classroom.jpg'})` }}>
          <div className="cta-photo-copy">
            <span className="eyebrow-pill light">{site.admissions_open ? `Admissions open · ${site.session}` : 'Admissions'}</span>
            <h2>Give your child the <em>right start</em>.</h2>
            <p>Apply online in two minutes. Your application number comes on WhatsApp.</p>
            <div className="ed-hero-ctas">
              {site.admissions_open && <Pill to="/admission" tone="brass">Apply now</Pill>}
              {tel && <Pill href={`tel:${tel}`} tone="glass" icon="phone">Call the office</Pill>}
            </div>
          </div>
        </Reveal>
      </section>
    </>
  );
}
