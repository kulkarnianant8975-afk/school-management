import { createContext, useContext, useEffect, useState } from 'react';
import { api, prettyDate, classLabel, navigate, telOf } from '../lib.js';
import { Icon, Link, SchoolMark, Loading } from '../ui.jsx';
import { HomePage } from './Home.jsx';
import { AdmissionPage } from './Admission.jsx';
import { FeesPage, PayPage } from './Fees.jsx';
import { ResultPage } from './Result.jsx';

const SiteCtx = createContext(null);
export const useSite = () => useContext(SiteCtx);

/** Scrolls to a home-page section, going to the home page first when needed. */
export function goToSection(id) {
  const scroll = () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (window.location.pathname !== '/') { navigate('/'); setTimeout(scroll, 80); } else scroll();
}

const NAV = [
  { label: 'Home', to: '/' },
  { label: 'About', section: 'about' },
  { label: 'Academics', section: 'academics' },
  { label: 'Facilities', section: 'facilities' },
  { label: 'Gallery', section: 'gallery' },
  { label: 'Notices', to: '/notices' },
  { label: 'Contact', section: 'contact' },
];

const PARENT = [
  ['/admission', 'Admission', 'admission', 'Apply online'],
  ['/fees', 'Pay Fees', 'fees', 'Pay by UPI, get receipt'],
  ['/result', 'Results', 'result', 'Report card & PDF'],
  ['/notices', 'Notices', 'notice', 'Circulars & holidays'],
];

function NavItem({ item, active, onDone }) {
  if (item.to) return <Link to={item.to} className={active ? 'active' : ''} onClick={onDone}>{item.label}</Link>;
  return (
    <a href={`/#${item.section}`} onClick={(e) => { e.preventDefault(); onDone?.(); goToSection(item.section); }}>{item.label}</a>
  );
}

export function SiteApp({ path }) {
  const [site, setSite] = useState(null);
  const [menu, setMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { api('/api/site').then(setSite).catch(() => setSite({ error: true })); }, []);
  useEffect(() => {
    if (site?.school_name) document.title = `${site.school_name}, ${site.city}`;
  }, [site]);
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    document.body.style.overflow = menu ? 'hidden' : '';
    const key = (e) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', key);
    return () => { document.body.style.overflow = ''; window.removeEventListener('keydown', key); };
  }, [menu]);
  if (!site) return <Loading />;
  if (site.error) return <div className="center-note">The school website is not reachable right now. Please try again.</div>;

  const p = path.split('?')[0];
  let page;
  if (p === '/' || p === '') page = <HomePage />;
  else if (p === '/admission') page = <AdmissionPage />;
  else if (p === '/fees') page = <FeesPage />;
  else if (p.startsWith('/pay/')) page = <PayPage token={p.slice(5)} />;
  else if (p === '/result' || p.startsWith('/result/')) page = <ResultPage signed={p.slice(8)} />;
  else if (p === '/notices') page = <NoticesPage />;
  else page = <div className="page narrow"><h1 className="page-title">Page not found</h1><Link to="/" className="btn btn-primary">Go to home</Link></div>;

  const tel = telOf(site.phone);
  const waPhone = tel?.slice(-10);
  const close = () => setMenu(false);
  return (
    <SiteCtx.Provider value={site}>
      <div className={`site school theme-${site.site_theme || 'ink-brass'}`}>
        <div className="grain" aria-hidden="true" />
        <header className={`isle-wrap${scrolled ? ' scrolled' : ''}${menu ? ' open' : ''}`}>
          <nav className="isle" aria-label="Main">
            <Link to="/" className="isle-brand" onClick={close}>
              <SchoolMark name={site.school_name} logo={site.logo} size={34} />
              <span><strong>{site.school_name}</strong><small>{site.city}</small></span>
            </Link>
            <span className="isle-links">
              {NAV.slice(1).map((n) => <NavItem key={n.label} item={n} active={n.to && p.startsWith(n.to)} />)}
            </span>
            <span className="isle-cta">
              <Link to="/fees" className="isle-text-link hide-md">Pay fees</Link>
              {site.admissions_open && (
                <Link to="/admission" className="pill pill-dark pill-sm">Apply<span className="pill-ico"><Icon name="arrow" size={14} /></span></Link>
              )}
              <button className={`burger${menu ? ' x' : ''}`} onClick={() => setMenu(!menu)} aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu}>
                <span /><span />
              </button>
            </span>
          </nav>
        </header>
        <div className={`fullmenu${menu ? ' open' : ''}`} role="dialog" aria-label="Menu" aria-hidden={!menu}>
          <div className="wrap fullmenu-inner">
            <nav className="fm-nav">
              {NAV.map((n, i) => (
                <span key={n.label} className="fm-item" style={{ '--i': i }}>
                  <NavItem item={n} onDone={close} active={n.to && (n.to === '/' ? p === '/' : p.startsWith(n.to))} />
                </span>
              ))}
            </nav>
            <div className="fm-side">
              <span className="eyebrow-pill">Parent corner</span>
              {PARENT.map(([to, label, icon, sub], i) => (
                <Link key={to} to={to} className="fm-parent" onClick={close} style={{ '--i': i + 3 }}>
                  <span className="fm-ico"><Icon name={icon} size={20} /></span>
                  <span><b>{label}</b><small>{sub}</small></span>
                </Link>
              ))}
              {tel && <a className="pill pill-light" href={`tel:${tel}`}>Call the office<span className="pill-ico"><Icon name="phone" size={14} /></span></a>}
            </div>
          </div>
        </div>
        <main key={p}>{page}</main>
        {waPhone && (
          <a className="wa-float" href={`https://api.whatsapp.com/send?phone=91${waPhone}&text=${encodeURIComponent(`Namaste, I have a query about ${site.school_name}.`)}`}
            target="_blank" rel="noreferrer" aria-label="Chat with the school on WhatsApp">
            <WhatsAppGlyph size={26} /><span>WhatsApp us</span>
          </a>
        )}
        <footer className="school-footer">
          <div className="wrap school-footer-grid">
            <div className="sf-about">
              <div className="brand school-brand light">
                <SchoolMark name={site.school_name} logo={site.logo} size={46} />
                <span><strong>{site.school_name}</strong><small>{site.affiliation || site.city}</small></span>
              </div>
              <p>{site.tagline}</p>
              {site.established && <p className="sf-est">Serving {site.city} since {site.established}</p>}
            </div>
            <div>
              <h4>Quick links</h4>
              {NAV.slice(1).map((n) => <NavItem key={n.label} item={n} />)}
            </div>
            <div>
              <h4>Parent corner</h4>
              {PARENT.map(([to, label]) => <Link key={to} to={to}>{label}</Link>)}
              <Link to="/admin">Staff login</Link>
            </div>
            <div className="sf-contact">
              <h4>Contact</h4>
              {site.address && <span><Icon name="pin" size={16} />{site.address}</span>}
              {site.phone && (tel ? <a href={`tel:${tel}`}><Icon name="phone" size={16} />{site.phone}</a> : <span><Icon name="phone" size={16} />{site.phone}</span>)}
              {site.email && <a href={`mailto:${site.email}`}><Icon name="mail" size={16} />{site.email}</a>}
              {site.school_timing && <span><Icon name="clock" size={16} />{site.school_timing}</span>}
            </div>
          </div>
          <div className="wrap school-footer-base">
            <span>© {new Date().getFullYear()} {site.school_name}, {site.city}. All rights reserved.</span>
            <span>Website by Pioneers Digital Marketing</span>
          </div>
        </footer>
      </div>
    </SiteCtx.Provider>
  );
}

export function WhatsAppGlyph({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.28-.1-.48-.15-.68.15-.2.3-.77.97-.95 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.68-1.63-.93-2.23-.24-.58-.49-.5-.68-.51h-.58c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.22 1.36.19 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.8h-.01a9.8 9.8 0 0 1-5-1.37l-.36-.21-3.72.98 1-3.63-.24-.37a9.8 9.8 0 0 1-1.5-5.22c0-5.42 4.41-9.83 9.84-9.83 2.63 0 5.1 1.03 6.95 2.88a9.77 9.77 0 0 1 2.88 6.96c0 5.42-4.41 9.83-9.84 9.83zm8.37-18.2A11.76 11.76 0 0 0 12.05.13C5.53.13.22 5.43.22 11.95c0 2.08.54 4.12 1.58 5.91L.12 24l6.28-1.65a11.8 11.8 0 0 0 5.65 1.44h.01c6.52 0 11.83-5.3 11.83-11.83 0-3.16-1.23-6.13-3.47-8.36z" />
    </svg>
  );
}

function NoticesPage() {
  const site = useSite();
  return (
    <div className="page narrow">
      <span className="eyebrow"><b>05</b>Notice</span>
      <h1 className="page-title">School notices</h1>
      <p className="lead">Every notice also reaches parents directly on WhatsApp.</p>
      <div className="stack">
        {site.notices.length === 0 && <div className="card muted">No notices yet.</div>}
        {site.notices.map((n) => (
          <article key={n.id} className="card notice-card">
            <div className="notice-meta">
              <Icon name="notice" size={16} />{prettyDate(n.created_at)}
              {n.audience !== 'all' && <span className="badge badge-blue">{classLabel(n.audience)}</span>}
            </div>
            <h3>{n.title}</h3>
            {n.body && n.body !== n.title && <p>{n.body}</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
