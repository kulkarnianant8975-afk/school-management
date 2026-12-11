// A school campus built in code as a premium architectural model, plus the camera
// stops the scroll story flies between. No downloaded models, so it loads fast.
import * as THREE from 'three';

const BASE = {
  wall: 0xf1eadf, wallShade: 0xe2d7c6, grass: 0x9fb48c, grassDark: 0x86a074, path: 0xe9dcc3,
  earth: 0xd9ccb6, glass: 0x8fb1c9, track: 0xc98466, white: 0xffffff, metal: 0xb9bec7,
  tree: 0x6f9466, tree2: 0x5d8458, trunk: 0x8a6a4c, bus: 0xe5b33f, tyre: 0x2b2b2b, hedge: 0x7c9a6c,
};

/** Theme colours (CSS variables) from the page, so roofs and trims match the school. */
export function themeColours(el) {
  const cs = getComputedStyle(el);
  const read = (name, fallback) => {
    const v = cs.getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? parseInt(v.slice(1), 16) : fallback;
  };
  return {
    brand: read('--brand', 0x0f1f3a), brand600: read('--brand-600', 0x1c3358),
    accent: read('--accent', 0xb08d57), paper: read('--paper', 0xfaf7f2),
  };
}

function roundedSlab(w, d, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 3, curveSegments: 16 });
  g.rotateX(-Math.PI / 2);
  return g;
}

/**
 * Sign board texture. `aspect` = board width / height, so letters are not stretched.
 * Long names wrap to two lines instead of shrinking to nothing.
 */
function signTexture(text, sub, bg, fg, aspect) {
  const W = 1536;
  const H = Math.round(W / aspect);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = fg;
  g.globalAlpha = 0.45;
  g.lineWidth = 5;
  g.strokeRect(18, 18, W - 36, H - 36);
  g.globalAlpha = 1;
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const maxW = W - 140;
  const serif = (px) => `600 ${px}px "Playfair Display Variable", Georgia, serif`;
  const subH = sub ? H * 0.2 : 0;
  // Try one line, shrinking a little; then two lines.
  let size = Math.round((H - subH) * 0.52);
  let lines = [text];
  g.font = serif(size);
  while (g.measureText(text).width > maxW && size > (H - subH) * 0.34) { size -= 2; g.font = serif(size); }
  if (g.measureText(text).width > maxW) {
    const words = text.split(/\s+/);
    let best = [text, ''];
    let bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const w = Math.max(g.measureText(l1).width, g.measureText(l2).width);
      if (w < bestW) { bestW = w; best = [l1, l2]; }
    }
    lines = best.filter(Boolean);
    size = Math.round((H - subH) * 0.34);
    g.font = serif(size);
    while (Math.max(...lines.map((l) => g.measureText(l).width)) > maxW && size > 20) { size -= 2; g.font = serif(size); }
  }
  const block = lines.length * size * 1.1;
  const top = (H - subH) / 2 - block / 2 + (sub ? H * 0.04 : 0);
  lines.forEach((l, i) => g.fillText(l, W / 2, top + size * 0.55 + i * size * 1.1));
  if (sub) {
    g.font = `600 ${Math.round(H * 0.11)}px "Plus Jakarta Sans Variable", system-ui, sans-serif`;
    g.globalAlpha = 0.8;
    g.fillText(sub.toUpperCase().split('').join(' '), W / 2, H - subH * 0.9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** Builds the campus. Returns the scene parts and named anchors for labels and camera stops. */
export function buildCampus({ theme, schoolName, city, shadows }) {
  const C = { ...BASE, roof: theme.brand, roof2: theme.brand600, trim: theme.accent };
  const mats = {};
  const mat = (color, extra = {}) => {
    const key = `${color}-${JSON.stringify(extra)}`;
    mats[key] ??= new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });
    return mats[key];
  };
  const root = new THREE.Group();
  const mesh = (geo, m, pos = [0, 0, 0], opts = {}) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(...pos);
    if (opts.rot) o.rotation.set(...opts.rot);
    o.castShadow = shadows && opts.cast !== false;
    o.receiveShadow = shadows;
    (opts.parent ?? root).add(o);
    return o;
  };
  const box = (w, h, d, m, pos, opts) => mesh(new THREE.BoxGeometry(w, h, d), m, pos, opts);

  // Island platform: grass top, earth sides.
  mesh(roundedSlab(26, 20, 1.2, 2.2), mat(C.earth), [0, -1.52, 0], { cast: false });
  // Lawn top surface sits exactly at y = 0 (0.2 depth + 0.12 bevel).
  mesh(roundedSlab(25.6, 19.6, 0.2, 2), mat(C.grass), [0, -0.32, 0], { cast: false });

  // Paths
  box(2.2, 0.06, 11, mat(C.path), [0, 0.03, 3.4], { cast: false });
  box(18, 0.06, 1.6, mat(C.path), [0, 0.03, 0.6], { cast: false });
  box(1.4, 0.06, 5, mat(C.path), [8, 0.03, 4.2], { cast: false });

  // Main block: three floors with a clock tower.
  const main = new THREE.Group();
  root.add(main);
  main.position.set(0, 0, -4.2);
  box(13, 4.2, 3.4, mat(C.wall), [0, 2.1, 0], { parent: main });
  box(13.5, 0.32, 3.9, mat(C.roof), [0, 4.36, 0], { parent: main });
  box(13.2, 0.18, 0.12, mat(C.trim, { metalness: 0.4, roughness: 0.4 }), [0, 4.1, 1.75], { parent: main });
  for (const y of [1.45, 2.85]) box(13.05, 0.08, 0.1, mat(C.wallShade), [0, y, 1.72], { parent: main });
  const winGeo = new THREE.BoxGeometry(0.62, 0.78, 0.08);
  const winMat = mat(C.glass, { roughness: 0.15, metalness: 0.3, emissive: 0x2b4e6b, emissiveIntensity: 0.08 });
  for (let f = 0; f < 3; f++) {
    for (let i = 0; i < 12; i++) {
      const x = -5.9 + i * 1.07;
      if (Math.abs(x) < 1.6) continue;
      mesh(winGeo, winMat, [x, 0.75 + f * 1.4, 1.73], { parent: main, cast: false });
    }
  }
  // Tower
  box(3, 6.4, 3.9, mat(C.wall), [0, 3.2, 0.25], { parent: main });
  box(3.3, 0.24, 4.2, mat(C.trim, { metalness: 0.4, roughness: 0.4 }), [0, 6.5, 0.25], { parent: main });
  const spire = mesh(new THREE.ConeGeometry(2.25, 2.2, 4), mat(C.roof), [0, 7.72, 0.25], { parent: main });
  spire.rotation.y = Math.PI / 4;
  // Clock
  mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.14, 40), mat(C.white), [0, 5.2, 2.22], { parent: main, rot: [Math.PI / 2, 0, 0] });
  mesh(new THREE.TorusGeometry(0.74, 0.07, 10, 40), mat(C.trim, { metalness: 0.6, roughness: 0.3 }), [0, 5.2, 2.29], { parent: main });
  // Hands pivot at the clock centre.
  const hand1 = box(0.06, 0.5, 0.04, mat(C.roof), [0, 5.2, 2.32], { parent: main, cast: false });
  hand1.geometry.translate(0, 0.22, 0);
  const hand2 = box(0.05, 0.36, 0.04, mat(C.roof), [0, 5.2, 2.33], { parent: main, cast: false, rot: [0, 0, -1.2] });
  hand2.geometry.translate(0, 0.16, 0);
  // Entrance
  box(1.6, 2.2, 0.2, mat(C.roof), [0, 1.1, 2.22], { parent: main });
  box(2.2, 0.16, 1.2, mat(C.trim, { metalness: 0.4, roughness: 0.4 }), [0, 2.45, 2.6], { parent: main });
  for (let s = 0; s < 3; s++) box(2.8 - s * 0.3, 0.12, 0.5, mat(C.path), [0, 0.06 + s * 0.12, 2.65 - s * 0.18], { parent: main });
  for (let i = 0; i < 2; i++) box(0.75, 1.1, 0.08, winMat, [(i ? 1 : -1) * 0.75, 3.6, 2.22], { parent: main, cast: false });

  // Library wing (gabled)
  const lib = new THREE.Group();
  root.add(lib);
  lib.position.set(-8.6, 0, -0.8);
  box(4.4, 2.8, 5.2, mat(C.wall), [0, 1.4, 0], { parent: lib });
  const gable = new THREE.Shape();
  gable.moveTo(-2.55, 0);
  gable.lineTo(2.55, 0);
  gable.lineTo(0, 1.5);
  gable.lineTo(-2.55, 0);
  const gGeo = new THREE.ExtrudeGeometry(gable, { depth: 5.6, bevelEnabled: false });
  gGeo.translate(0, 0, -2.8);
  mesh(gGeo, mat(C.roof), [0, 2.8, 0], { parent: lib });
  box(2.6, 1.6, 0.1, winMat, [2.21, 1.4, 0], { parent: lib, cast: false, rot: [0, Math.PI / 2, 0] });
  box(0.1, 1.9, 2.9, mat(C.trim, { metalness: 0.4, roughness: 0.4 }), [2.24, 1.4, 0], { parent: lib, cast: false });
  box(2.2, 1.4, 0.1, winMat, [0, 1.4, 2.62], { parent: lib, cast: false });

  // Science lab with glass dome
  const lab = new THREE.Group();
  root.add(lab);
  lab.position.set(8.6, 0, -0.8);
  box(4.4, 2.8, 5.2, mat(C.wall), [0, 1.4, 0], { parent: lab });
  box(4.8, 0.24, 5.6, mat(C.roof), [0, 2.92, 0], { parent: lab });
  mesh(new THREE.SphereGeometry(1.35, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), mat(C.glass, { roughness: 0.1, metalness: 0.5, transparent: true, opacity: 0.85 }), [0, 3.04, 0], { parent: lab });
  mesh(new THREE.TorusGeometry(1.36, 0.06, 8, 40), mat(C.trim, { metalness: 0.6, roughness: 0.3 }), [0, 3.06, 0], { parent: lab, rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 3; i++) box(0.9, 1, 0.1, winMat, [-1.3 + i * 1.3, 1.5, 2.62], { parent: lab, cast: false });
  box(0.1, 1.2, 3.6, winMat, [-2.21, 1.5, 0], { parent: lab, cast: false });

  // Running track with field
  const track = new THREE.Group();
  root.add(track);
  track.position.set(-6.4, 0.05, 5.6);
  const ring = new THREE.Shape();
  const oval = (rx, rz) => { const p = new THREE.Path(); p.absellipse(0, 0, rx, rz, 0, Math.PI * 2, false, 0); return p; };
  ring.absellipse(0, 0, 4.6, 2.9, 0, Math.PI * 2, false, 0);
  ring.holes.push(oval(3.7, 2.0));
  const tGeo = new THREE.ShapeGeometry(ring, 64);
  tGeo.rotateX(-Math.PI / 2);
  mesh(tGeo, mat(C.track), [0, 0.02, 0], { parent: track, cast: false });
  const field = new THREE.Shape();
  field.absellipse(0, 0, 3.7, 2.0, 0, Math.PI * 2, false, 0);
  const fGeo = new THREE.ShapeGeometry(field, 64);
  fGeo.rotateX(-Math.PI / 2);
  mesh(fGeo, mat(C.grassDark), [0, 0.01, 0], { parent: track, cast: false });
  for (const x of [-2.6, 2.6]) {
    box(0.06, 0.6, 0.06, mat(C.white), [x, 0.3, -0.45], { parent: track });
    box(0.06, 0.6, 0.06, mat(C.white), [x, 0.3, 0.45], { parent: track });
    box(0.06, 0.06, 0.96, mat(C.white), [x, 0.6, 0], { parent: track });
  }
  box(0.05, 0.01, 4, mat(C.white), [0, 0.04, 0], { parent: track, cast: false, rot: [0, Math.PI / 2, 0] });

  // School bus by the gate
  const bus = new THREE.Group();
  root.add(bus);
  bus.position.set(8.2, 0, 6.2);
  bus.rotation.y = -0.35;
  box(3.4, 1.25, 1.3, mat(C.bus, { roughness: 0.5 }), [0, 0.85, 0], { parent: bus });
  box(3.42, 0.4, 1.32, mat(0x33414f, { roughness: 0.2, metalness: 0.4 }), [0.1, 1.15, 0], { parent: bus, cast: false });
  box(0.5, 0.95, 1.31, mat(C.bus, { roughness: 0.5 }), [1.45, 0.62, 0], { parent: bus });
  box(3.44, 0.08, 1.34, mat(C.roof), [0, 0.62, 0], { parent: bus, cast: false });
  for (const [x, z] of [[-1, 0.62], [1, 0.62], [-1, -0.62], [1, -0.62]]) {
    mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.18, 20), mat(C.tyre), [x, 0.26, z], { parent: bus, rot: [Math.PI / 2, 0, 0] });
  }

  // Gate with the school's name
  const gate = new THREE.Group();
  root.add(gate);
  gate.position.set(0, 0, 8.7);
  for (const x of [-1.9, 1.9]) {
    box(0.6, 3.2, 0.6, mat(C.roof), [x, 1.6, 0], { parent: gate });
    box(0.75, 0.2, 0.75, mat(C.trim, { metalness: 0.5, roughness: 0.35 }), [x, 3.3, 0], { parent: gate });
  }
  // The board is mounted on the front of the pillars so nothing hides the name.
  const SIGN_W = 4.7;
  const SIGN_H = 1.05;
  const signMat = new THREE.MeshStandardMaterial({ map: signTexture(schoolName, city, hex(C.roof), '#f4ead6', SIGN_W / SIGN_H), roughness: 0.7 });
  box(SIGN_W, SIGN_H, 0.18, [mat(C.roof), mat(C.roof), mat(C.roof), mat(C.roof), signMat, mat(C.roof)], [0, 2.62, 0.42], { parent: gate });
  box(SIGN_W + 0.16, 0.08, 0.26, mat(C.trim, { metalness: 0.5, roughness: 0.35 }), [0, 2.62 + SIGN_H / 2 + 0.04, 0.42], { parent: gate });
  for (const x of [-4.6, 4.6]) box(5.2, 0.6, 0.3, mat(C.wallShade), [x + (x < 0 ? -0.6 : 0.6), 0.3, 0], { parent: gate });

  // Flag
  const flagGroup = new THREE.Group();
  root.add(flagGroup);
  flagGroup.position.set(3.2, 0, 1.8);
  mesh(new THREE.CylinderGeometry(0.05, 0.07, 5.4, 10), mat(C.metal, { metalness: 0.6, roughness: 0.3 }), [0, 2.7, 0], { parent: flagGroup });
  const flagGeo = new THREE.PlaneGeometry(1.5, 0.95, 12, 4);
  const flag = mesh(flagGeo, new THREE.MeshStandardMaterial({ color: C.trim, side: THREE.DoubleSide, roughness: 0.7 }), [0.78, 4.85, 0], { parent: flagGroup });
  const flagBase = flagGeo.attributes.position.array.slice();

  // Hedges along the edge and trees
  for (const [x, z, w, d] of [[-7.6, 9.2, 7, 0.6], [7.6, 9.2, 7, 0.6], [-12.4, 0, 0.6, 15], [12.4, 0, 0.6, 15], [0, -9.3, 22, 0.6]]) {
    box(w, 0.6, d, mat(C.hedge), [x, 0.3, z]);
  }
  const treeSpots = [[-11, -7.6], [-11.2, 3.2], [-10.8, 8.2], [11, -7.8], [11.2, 2.6], [10.6, 9], [-4.6, -8], [4.6, -8.1], [-2.4, 7.8], [2.4, 7.8], [-1.6, 3.6], [1.6, 3.6], [5.2, 4.4], [-11, -2.4], [11, -2.2], [-8.8, 8.6]];
  const trees = [];
  treeSpots.forEach(([x, z], i) => {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    const s = 0.8 + ((i * 37) % 10) / 22;
    t.scale.setScalar(s);
    mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.2, 8), mat(C.trunk), [0, 0.6, 0], { parent: t });
    mesh(new THREE.IcosahedronGeometry(0.95, 1), mat(i % 3 ? C.tree : C.tree2, { flatShading: true }), [0, 1.75, 0], { parent: t });
    if (i % 2) mesh(new THREE.IcosahedronGeometry(0.6, 1), mat(C.tree, { flatShading: true }), [0.25, 2.45, 0.1], { parent: t });
    root.add(t);
    trees.push(t);
  });
  // Benches
  for (const x of [-3.2, 3.2]) {
    box(1.2, 0.08, 0.4, mat(C.trunk), [x, 0.42, 2.2]);
    box(1.2, 0.36, 0.06, mat(C.trunk), [x, 0.6, 2.02]);
  }

  // Anchors for labels and camera stops
  const anchors = {
    main: new THREE.Vector3(0, 8.4, -4),
    classroom: new THREE.Vector3(3.6, 4.9, -2.4),
    library: new THREE.Vector3(-8.6, 4.8, -0.8),
    lab: new THREE.Vector3(8.6, 4.7, -0.8),
    sports: new THREE.Vector3(-6.4, 1.4, 5.6),
    transport: new THREE.Vector3(8.2, 2.1, 6.2),
    gate: new THREE.Vector3(0, 3.8, 8.7),
  };

  const tick = (t) => {
    // Flag waves, clock moves.
    const p = flagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = flagBase[i * 3];
      p.array[i * 3 + 2] = Math.sin(x * 3.2 + t * 3) * 0.08 * (x + 0.75);
    }
    p.needsUpdate = true;
    hand2.rotation.z = -1.2 - t * 0.05;
    hand1.rotation.z = -t * 0.6;
  };

  return { root, anchors, tick, trees };
}

/** Camera stops: where the camera sits and what it looks at, per story step. */
export const STOPS = {
  wide: { pos: [31, 25, 37], look: [0, 0.5, 0] },
  main: { pos: [3.8, 6.4, 19.5], look: [0, 3.4, -4] },
  classroom: { pos: [9.6, 4.6, 9.4], look: [3, 2.4, -3] },
  library: { pos: [0.6, 6, 10.4], look: [-8.6, 1.6, -0.8] },
  lab: { pos: [0.4, 6.2, 10.6], look: [8.6, 2, -0.8] },
  sports: { pos: [1.2, 9, 16], look: [-6.4, 0, 5.4] },
  transport: { pos: [16.2, 4.8, 15.6], look: [8.2, 0.9, 6.2] },
  gate: { pos: [-2.6, 3.2, 19.5], look: [0, 2.2, 8.7] },
  end: { pos: [-33, 23, 34], look: [0, 0.5, 0] },
};
