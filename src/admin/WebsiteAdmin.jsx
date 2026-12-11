import { useEffect, useRef, useState } from 'react';
import { api } from '../lib.js';
import { Button, Field, Icon, Loading, useAction, useToast } from '../ui.jsx';
import { PageHead } from './AdminApp.jsx';

const THEMES = [
  { id: 'ink-brass', name: 'Ink Navy & Brass', brand: '#0f1f3a', accent: '#b08d57', note: 'Premium classic (recommended)' },
  { id: 'maroon-brass', name: 'Oxford Maroon & Brass', brand: '#5c1a24', accent: '#b08d57', note: 'Heritage, traditional' },
  { id: 'forest-brass', name: 'Forest Green & Brass', brand: '#1f3a2e', accent: '#b08d57', note: 'Calm, green campus' },
  { id: 'slate-champagne', name: 'Charcoal & Champagne', brand: '#262a31', accent: '#c2a878', note: 'Modern, international' },
];

const ICONS = [['library', 'Library'], ['lab', 'Lab'], ['sports', 'Sports'], ['shield', 'Safety'], ['bus', 'Transport'], ['music', 'Music & arts'], ['star', 'Other']];

/** Shrinks a photo in the browser (max 1600 px, JPEG) so uploads stay small and fast. */
function shrink(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => reject(new Error('This file is not a photo'));
    img.src = URL.createObjectURL(file);
  });
}

async function uploadFiles(files) {
  const urls = [];
  for (const f of files) {
    const data = await shrink(f);
    urls.push((await api('/api/staff/uploads', { method: 'POST', body: { data } })).url);
  }
  return urls;
}

function UploadButton({ multiple, onUploaded, label = 'Upload photo', size = 'sm' }) {
  const ref = useRef();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function pick(e) {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try { onUploaded(await uploadFiles(files)); } catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  }
  return (
    <>
      <input ref={ref} type="file" accept="image/*" multiple={multiple} hidden onChange={pick} />
      <Button type="button" variant="secondary" size={size} icon="upload" busy={busy} onClick={() => ref.current.click()}>{busy ? 'Uploading…' : label}</Button>
    </>
  );
}

function SinglePhoto({ value, onChange, round, empty = 'No photo' }) {
  return (
    <div className="ph-single">
      <div className={`ph-preview${round ? ' round' : ''}`}>{value ? <img src={value} alt="" /> : <span>{empty}</span>}</div>
      <div className="ph-actions">
        <UploadButton onUploaded={([u]) => onChange(u)} label={value ? 'Change' : 'Upload'} />
        {value && <Button type="button" size="sm" variant="ghost" onClick={() => onChange('')}>Remove</Button>}
      </div>
    </div>
  );
}

function PhotoList({ value, onChange, max = 40 }) {
  const move = (i, d) => {
    const next = [...value];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className="ph-list">
      {value.map((src, i) => (
        <div key={src + i} className="ph-tile">
          <img src={src} alt="" />
          <div className="ph-tile-bar">
            <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move left"><Icon name="left" size={15} /></button>
            <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label="Remove"><Icon name="trash" size={15} /></button>
            <button type="button" disabled={i === value.length - 1} onClick={() => move(i, 1)} aria-label="Move right"><Icon name="right" size={15} /></button>
          </div>
          {i === 0 && <span className="ph-first">First</span>}
        </div>
      ))}
      {value.length < max && (
        <div className="ph-add"><UploadButton multiple onUploaded={(urls) => onChange([...value, ...urls].slice(0, max))} label="Add photos" /></div>
      )}
    </div>
  );
}

export function WebsiteAdminPage() {
  const [s, setS] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => { api('/api/staff/settings').then(setS); }, []);
  if (!s) return <Loading />;
  const set = (k) => (e) => setS({ ...s, [k]: e?.target ? e.target.value : e });
  const KEYS = ['site_theme', 'logo', 'affiliation', 'established', 'school_timing', 'hero_title', 'hero_subtitle', 'hero_images', 'about_text', 'about_image',
    'principal_name', 'principal_message', 'principal_photo', 'stat_students', 'stat_teachers', 'stat_years', 'stat_result', 'facilities', 'gallery_images', 'tagline'];
  const save = () => run(() => api('/api/staff/settings', { method: 'PUT', body: Object.fromEntries(KEYS.map((k) => [k, s[k]])) }), 'Website updated');
  const fac = s.facilities;
  const setFac = (i, patch) => setS({ ...s, facilities: fac.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  return (
    <>
      <PageHead title="Website" sub="Everything parents see on the school website. Changes show as soon as you save.">
        <a className="btn btn-secondary" href="/" target="_blank" rel="noreferrer"><Icon name="globe" size={16} />View website</a>
        <Button onClick={save} busy={busy} icon="check">Save website</Button>
      </PageHead>

      <div className="settings-grid">
        <section className="card form span-all">
          <h3 className="form-section">School colours</h3>
          <p className="muted small">Pick the pair closest to the school’s logo or uniform. The whole website, including the 3D scene, uses it.</p>
          <div className="theme-picks">
            {THEMES.map((t) => (
              <button type="button" key={t.id} className={`theme-pick${(s.site_theme || 'ink-brass') === t.id ? ' on' : ''}`} onClick={() => setS({ ...s, site_theme: t.id })} aria-pressed={(s.site_theme || 'ink-brass') === t.id}>
                <span className="tp-preview" style={{ background: t.brand }}>
                  <span className="tp-bar" style={{ background: t.accent }} />
                  <span className="tp-btn" style={{ background: t.accent }} />
                  <span className="tp-card" />
                </span>
                <b>{t.name}</b>
                <small>{t.note}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="card form">
          <h3 className="form-section">School identity</h3>
          <div className="logo-row">
            <SinglePhoto value={s.logo} onChange={set('logo')} round empty="Logo" />
            <p className="muted small">Square logo works best. Without one, the first letter of the school name is shown.</p>
          </div>
          <Field label="Board / medium line" hint="Shown under the school name, e.g. English Medium · Affiliated to CBSE"><input value={s.affiliation} onChange={set('affiliation')} /></Field>
          <div className="grid-2">
            <Field label="Established (year)"><input inputMode="numeric" maxLength={4} value={s.established} onChange={set('established')} /></Field>
            <Field label="School timing"><input placeholder="Mon–Sat · 7:30 AM – 1:30 PM" value={s.school_timing} onChange={set('school_timing')} /></Field>
          </div>
          <Field label="Tagline"><input value={s.tagline} onChange={set('tagline')} /></Field>
        </section>

        <section className="card form">
          <h3 className="form-section">Home page banner</h3>
          <Field label="Banner heading" hint={`Empty = “Welcome to ${s.school_name}”`}><input value={s.hero_title} onChange={set('hero_title')} /></Field>
          <Field label="Banner line"><input value={s.hero_subtitle} onChange={set('hero_subtitle')} placeholder={s.tagline} /></Field>
          <span className="field-label">Banner photos (slideshow). Wide photos of the campus, assembly or classrooms look best.</span>
          <PhotoList value={s.hero_images} onChange={set('hero_images')} max={6} />
        </section>

        <section className="card form">
          <h3 className="form-section">About the school</h3>
          <Field label="About text"><textarea rows={5} value={s.about_text} onChange={set('about_text')} /></Field>
          <span className="field-label">About photo</span>
          <SinglePhoto value={s.about_image} onChange={set('about_image')} />
          <span className="field-label">Numbers (leave empty to hide)</span>
          <div className="grid-2">
            <Field label="Students"><input placeholder="850+" value={s.stat_students} onChange={set('stat_students')} /></Field>
            <Field label="Teachers"><input placeholder="40+" value={s.stat_teachers} onChange={set('stat_teachers')} /></Field>
            <Field label="Years of excellence"><input placeholder="15" value={s.stat_years} onChange={set('stat_years')} /></Field>
            <Field label="Board result"><input placeholder="98%" value={s.stat_result} onChange={set('stat_result')} /></Field>
          </div>
        </section>

        <section className="card form">
          <h3 className="form-section">Principal’s message</h3>
          <div className="logo-row">
            <SinglePhoto value={s.principal_photo} onChange={set('principal_photo')} round empty="Photo" />
            <Field label="Principal’s name"><input value={s.principal_name} onChange={set('principal_name')} /></Field>
          </div>
          <Field label="Message" hint="Leave empty to hide this section"><textarea rows={6} value={s.principal_message} onChange={set('principal_message')} /></Field>
        </section>

        <section className="card form span-all">
          <div className="card-head">
            <h3 className="form-section">Facilities</h3>
            <Button type="button" size="sm" icon="plus" onClick={() => setS({ ...s, facilities: [...fac, { title: '', text: '', icon: 'star' }] })}>Add facility</Button>
          </div>
          <p className="muted small">Facilities with a photo show as large photo cards; the rest show with an icon.</p>
          <div className="fac-edit">
            {fac.map((f, i) => (
              <div key={i} className="fac-row">
                <SinglePhoto value={f.image} onChange={(u) => setFac(i, u ? { image: u, icon: undefined } : { image: undefined, icon: f.icon || 'star' })} empty="Icon only" />
                <div className="fac-fields">
                  <input placeholder="Facility name" value={f.title} onChange={(e) => setFac(i, { title: e.target.value })} />
                  <textarea rows={2} placeholder="One line about it" value={f.text} onChange={(e) => setFac(i, { text: e.target.value })} />
                  {!f.image && (
                    <select value={f.icon || 'star'} onChange={(e) => setFac(i, { icon: e.target.value })}>
                      {ICONS.map(([v, l]) => <option key={v} value={v}>Icon: {l}</option>)}
                    </select>
                  )}
                </div>
                <button type="button" className="icon-btn" onClick={() => setS({ ...s, facilities: fac.filter((_, j) => j !== i) })} aria-label="Remove facility"><Icon name="trash" size={17} /></button>
              </div>
            ))}
          </div>
        </section>

        <section className="card form span-all">
          <h3 className="form-section">Photo gallery</h3>
          <p className="muted small">Annual day, sports day, trips, classrooms… Select many photos at once.</p>
          <PhotoList value={s.gallery_images} onChange={set('gallery_images')} />
        </section>
      </div>
      <div className="sticky-save"><Button onClick={save} busy={busy} icon="check" className="btn-lg">Save website</Button></div>
    </>
  );
}
