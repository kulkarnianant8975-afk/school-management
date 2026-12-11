import { useEffect, useRef, useState } from 'react';
import { Icon, Link } from '../ui.jsx';

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * (3 - 2 * t);

/**
 * Scroll story over a 3D campus. The stage (canvas) stays pinned while each step
 * scrolls past; the camera flies between the stops named in `steps[i].stop`.
 */
export function CampusStory({ site, steps, renderStep }) {
  const section = useRef(null);
  const host = useRef(null);
  const label = useRef(null);
  const [active, setActive] = useState(0);
  const [state, setState] = useState('loading'); // loading | ready | failed

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      let THREE;
      let campus;
      try {
        [THREE, campus] = await Promise.all([import('three'), import('./Campus3D.js')]);
      } catch { setState('failed'); return; }
      if (disposed || !host.current) return;
      const el = host.current;
      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
      } catch { setState('failed'); return; }
      const small = window.innerWidth < 760;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 1.75));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      el.appendChild(renderer.domElement);

      const theme = campus.themeColours(el);
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(theme.paper, 42, 90);
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);

      scene.add(new THREE.HemisphereLight(0xfff8ee, 0xc9c2b4, 1.25));
      const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
      sun.position.set(14, 22, 12);
      sun.castShadow = true;
      sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
      Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 70 });
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.02;
      sun.shadow.radius = 3;
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0xdfe7ff, 0.5);
      fill.position.set(-12, 8, -10);
      scene.add(fill);

      const built = campus.buildCampus({ theme, schoolName: site.school_name, city: site.city, shadows: true });
      scene.add(built.root);

      const stops = steps.map((s) => campus.STOPS[s.stop] ?? campus.STOPS.wide);
      const V = (a) => new THREE.Vector3(...a);
      const camPos = V(stops[0].pos);
      const camLook = V(stops[0].look);
      const goalPos = new THREE.Vector3();
      const goalLook = new THREE.Vector3();
      let aspect = 1;

      const resize = () => {
        const w = el.clientWidth;
        const h = el.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        aspect = w / h;
        camera.aspect = aspect;
        // Wide screens: text cards sit on the left, so frame the campus right of centre.
        if (aspect >= 1.1) camera.setViewOffset(w * 1.34, h, 0, 0, w, h); else camera.clearViewOffset();
        // The camera stands further back on narrow screens; keep the haze behind the campus.
        scene.fog.near = aspect < 1 ? 75 : 42;
        scene.fog.far = aspect < 1 ? 170 : 90;
        camera.updateProjectionMatrix();
      };
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      resize();

      let progress = 0;
      const readScroll = () => {
        const sec = section.current;
        if (!sec) return;
        const r = sec.getBoundingClientRect();
        const total = sec.offsetHeight - window.innerHeight;
        progress = clamp(-r.top / Math.max(1, total), 0, 1) * (steps.length - 1);
      };
      window.addEventListener('scroll', readScroll, { passive: true });
      readScroll();

      let visible = true;
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { rootMargin: '100px' });
      io.observe(section.current);

      const still = reduced();
      const v = new THREE.Vector3();
      let lastActive = -1;
      let raf = 0;
      const t0 = performance.now();
      const frame = () => {
        raf = requestAnimationFrame(frame);
        if (!visible || document.hidden) return;
        const t = (performance.now() - t0) / 1000;
        const i = Math.floor(progress);
        const f = ease(progress - i);
        const a = stops[i];
        const b = stops[Math.min(i + 1, stops.length - 1)];
        goalPos.set(...a.pos).lerp(v.set(...b.pos), f);
        goalLook.set(...a.look).lerp(v.set(...b.look), f);
        // Slow orbit on the opening and closing views.
        if (!still) {
          const orbit = (i === 0 ? 1 - f : 0) + (i >= stops.length - 2 ? (i === stops.length - 1 ? 1 : f) : 0);
          if (orbit > 0) {
            const ang = Math.sin(t * 0.12) * 0.22 * orbit;
            goalPos.sub(goalLook).applyAxisAngle(THREE.Object3D.DEFAULT_UP, ang).add(goalLook);
          }
        }
        // Narrow screens: step back so buildings fit.
        if (aspect < 1) {
          goalPos.sub(goalLook).multiplyScalar(1 + (1 - aspect) * 0.9).add(goalLook);
          goalLook.y -= 2.4; // cards sit at the bottom on phones: frame the campus higher
        }
        const k = still ? 1 : 0.075;
        camPos.lerp(goalPos, k);
        camLook.lerp(goalLook, k);
        camera.position.copy(camPos);
        camera.lookAt(camLook);
        if (!still) built.tick(t);

        const act = Math.round(progress);
        if (act !== lastActive) { lastActive = act; setActive(act); }
        // Label pinned to the building of the current step.
        const anchor = built.anchors[steps[act]?.stop];
        const lab = label.current;
        if (lab) {
          if (anchor && Math.abs(progress - act) < 0.28) {
            v.copy(anchor).project(camera);
            const x = (v.x * 0.5 + 0.5) * el.clientWidth;
            const y = (-v.y * 0.5 + 0.5) * el.clientHeight;
            lab.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
            lab.style.opacity = v.z < 1 ? '1' : '0';
          } else lab.style.opacity = '0';
        }
        renderer.render(scene, camera);
      };
      frame();
      setState('ready');

      cleanup = () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
        io.disconnect();
        window.removeEventListener('scroll', readScroll);
        scene.traverse((o) => {
          o.geometry?.dispose?.();
          const m = o.material;
          if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); });
        });
        renderer.dispose();
        renderer.domElement.remove();
      };
    })();
    return () => { disposed = true; cleanup(); };
  }, [site.school_name, site.city, site.site_theme, steps]);

  const labelText = steps[active]?.label;
  return (
    <section className={`story story-${state}`} ref={section} style={{ '--n': steps.length }} aria-label="Campus tour">
      <div className="story-stage">
        <div className="story-canvas" ref={host} aria-hidden="true" />
        {state === 'failed' && <img className="story-fallback" src={site.hero_images[0]} alt="" />}
        <div className="story-label" ref={label} aria-hidden="true"><span>{labelText}</span></div>
        <div className="story-dots" aria-hidden="true">
          {steps.map((s, i) => <span key={i} className={i === active ? 'on' : ''} />)}
        </div>
        {active === 0 && <div className="story-hint" aria-hidden="true"><span />Scroll to tour the campus</div>}
      </div>
      <div className="story-steps">
        {steps.map((s, i) => (
          <div key={i} className={`story-step step-${s.kind || 'place'}${i === active ? ' is-active' : ''}`}>
            {renderStep(s, i)}
          </div>
        ))}
      </div>
    </section>
  );
}

export function StepLinks({ links }) {
  return (
    <div className="step-links">
      {links.map(([to, icon, label]) => <Link key={to} to={to}><Icon name={icon} size={16} />{label}</Link>)}
    </div>
  );
}
