// The robot itself, part by part. One unit is 10 cm, so it's 3.4 across, like the real one.
// It faces +Z. Every part that can get dirty, jammed or lost is its own piece with a name,
// so the app can light it up, spin it, or pull it out.

import * as THREE from './vendor/three.js';
import { toCreasedNormals } from './vendor/three.js';

const PI = Math.PI;
const C = { shell: 0x2a2f45, deck: 0x3a4160, trim: 0x8fd6cf, plate: 0xf3f1f7, bumper: 0x343a55, rubber: 0x20222c, under: 0x4a5070, frame: 0x55b8ad, bristle: 0xf2a81d, beater: 0x6c7be8, metal: 0xd6dbe4, glass: 0x10131f, binTint: 0x9db4ff, filter: 0xffc94d, board: 0x1f8a68, cell: 0x5b6cf0 };

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const k = new THREE.Mesh(g, m); k.position.set(x, y, z); k.castShadow = true; k.receiveShadow = true; return k; };
const box = (w, h, d, r = 0.06) => {
  // a box with soft edges: a rounded outline, pushed out with a small bevel
  const s = new THREE.Shape(), a = w / 2 - r, b = d / 2 - r, c = Math.max(0.001, r * 0.9);
  s.moveTo(-a, -b - c); s.lineTo(a, -b - c); s.quadraticCurveTo(a + c, -b - c, a + c, -b); s.lineTo(a + c, b); s.quadraticCurveTo(a + c, b + c, a, b + c); s.lineTo(-a, b + c); s.quadraticCurveTo(-a - c, b + c, -a - c, b); s.lineTo(-a - c, -b); s.quadraticCurveTo(-a - c, -b - c, -a, -b - c);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, h - r * 0.6), bevelEnabled: true, bevelThickness: r * 0.3, bevelSize: r * 0.1, bevelSegments: 2, curveSegments: 5 });
  g.rotateX(-PI / 2); g.translate(0, -(h - r * 0.6) / 2, 0); return toCreasedNormals(g, 0.9);
};
/** A curved wall: part of a ring, `h` tall. Angles are measured from +Z (the front), going round. */
const arc = (r0, r1, from, to, h, bevel = 0.03) => {
  const s = new THREE.Shape(), a = PI / 2 - to, b = PI / 2 - from;
  s.absarc(0, 0, r1, a, b, false); s.absarc(0, 0, r0, b, a, true); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3, curveSegments: 48 });
  g.translate(0, 0, bevel); g.rotateX(-PI / 2); g.scale(1, 1, -1);
  const idx = g.index; if (idx) { const t = idx.array; for (let i = 0; i < t.length; i += 3) { const k = t[i]; t[i] = t[i + 2]; t[i + 2] = k; } } else { const p = g.attributes.position.array, n = 9; for (let i = 0; i < p.length; i += n) for (let j = 0; j < 3; j++) { const k = p[i + j]; p[i + j] = p[i + 6 + j]; p[i + 6 + j] = k; } }
  return toCreasedNormals(g, 0.9);
};
const lathe = (pts, n = 96) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);

/** A small picture to stick on a surface. */
function decal(size, draw, w, h = w, o = {}) {
  const cv = document.createElement('canvas'); cv.width = size; cv.height = Math.round(size * h / w);
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); draw(g, cv.width, cv.height);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false, ...o }));
  m.rotation.x = -PI / 2; return m; // lying flat, right way up for someone standing in front of the robot
}
const line = (g, c, w) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; };
export const ICONS = {
  house: (g, s, c = '#2a2f45') => { line(g, c, s * 0.075); g.beginPath(); g.moveTo(s * 0.2, s * 0.5); g.lineTo(s * 0.5, s * 0.23); g.lineTo(s * 0.8, s * 0.5); g.moveTo(s * 0.29, s * 0.45); g.lineTo(s * 0.29, s * 0.77); g.lineTo(s * 0.71, s * 0.77); g.lineTo(s * 0.71, s * 0.45); g.stroke(); },
  target: (g, s, c = '#2a2f45') => { line(g, c, s * 0.07); g.beginPath(); g.arc(s / 2, s / 2, s * 0.21, 0, 7); g.stroke(); g.beginPath(); for (const [x, y] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) { g.moveTo(s / 2 + x * s * 0.13, s / 2 + y * s * 0.13); g.lineTo(s / 2 + x * s * 0.33, s / 2 + y * s * 0.33); } g.stroke(); },
};

export function buildRobot() {
  const root = new THREE.Group(), P = {}; // P: part name → the pieces that light up
  const add = (part, ...ms) => { P[part] = (P[part] || []).concat(ms); for (const m of ms) m.userData.part = m.userData.part || part; return ms[0]; };
  const M = {
    shell: mat(C.shell, { roughness: 0.42 }), deck: mat(C.deck, { roughness: 0.5 }), trim: mat(C.trim, { roughness: 0.35 }), plate: mat(C.plate, { roughness: 0.4 }), bumper: mat(C.bumper, { roughness: 0.6 }), rubber: mat(C.rubber, { roughness: 0.92 }),
    under: mat(C.under, { roughness: 0.75 }), frame: mat(C.frame, { roughness: 0.55 }), metal: mat(C.metal, { roughness: 0.25, metalness: 0.9 }), glass: mat(C.glass, { roughness: 0.08, metalness: 0.2 }),
    bin: mat(C.binTint, { roughness: 0.18, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
  };

  // ── outside ──
  const lower = new THREE.Group(), lid = new THREE.Group();
  root.add(lower, lid);
  // the tub: a floor plate and the back half of the wall (the bumper is the front half)
  add('body', mesh(lathe([[0, 0.12], [1.46, 0.12], [1.55, 0.16], [1.57, 0.24], [1.5, 0.26], [0, 0.26]]), M.under)); lower.add(P.body[0]);
  const wallL = add('body', mesh(arc(1.5, 1.68, 1.65, 2.52, 0.6), M.shell, 0, 0.16, 0)); const wallR = add('body', mesh(arc(1.5, 1.68, -2.52, -1.65, 0.6), M.shell, 0, 0.16, 0));
  lower.add(wallL, wallR);
  const bumper = new THREE.Group();
  bumper.add(add('bumper', mesh(arc(1.55, 1.72, -1.635, 1.635, 0.58), M.bumper, 0, 0.15, 0)), add('bumper', mesh(arc(1.71, 1.745, -1.5, 1.5, 0.13, 0.015), mat(C.trim, { roughness: 0.6 }), 0, 0.36, 0)));
  lower.add(bumper);
  // the lid: a dark deck with a bright ring, and a pale plate with the buttons on it
  lid.add(add('body', mesh(lathe([[0, 0.76], [1.66, 0.76], [1.7, 0.78], [1.69, 0.84], [1.62, 0.885], [1.4, 0.9], [0, 0.9]]), M.deck)));
  lid.add(add('body', mesh(lathe([[1.47, 0.88], [1.47, 0.915], [1.44, 0.935], [1.35, 0.94], [1.32, 0.925], [1.32, 0.88]]), M.trim)));
  lid.add(add('body', mesh(lathe([[0, 0.9], [1.0, 0.9], [1.04, 0.91], [1.03, 0.94], [0.98, 0.95], [0, 0.95]], 80), M.plate)));
  // the carry handle: an arch lying flat across the back of the plate
  const handle = new THREE.TorusGeometry(1.13, 0.05, 10, 48, PI * 0.78); handle.rotateX(PI / 2); handle.rotateY(PI * 0.89); lid.add(add('body', mesh(handle, M.shell, 0, 0.93, 0)));
  // the look-around sensor at the very front: this is how it sees its dock and virtual walls
  const eye = mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.17, 28), mat(0x191c2b, { roughness: 0.1, transparent: true, opacity: 0.88 }), 0, 0.97, 1.44); lid.add(add('eye', eye));
  lid.add(add('eye', mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.03, 28), M.shell, 0, 1.07, 1.44)));

  // the big CLEAN button with a ring of light round it
  const ring = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x59d6a5, emissiveIntensity: 1.1, roughness: 0.4 });
  const ringMesh = mesh(new THREE.TorusGeometry(0.47, 0.036, 12, 64), ring, 0, 0.955, -0.02); ringMesh.rotation.x = PI / 2; ringMesh.castShadow = false; lid.add(ringMesh);
  const clean = new THREE.Group(), house = new THREE.Group(), target = new THREE.Group();
  const press = (g, r, part) => { g.add(add(part, mesh(lathe([[0, 0], [r - 0.03, 0], [r, 0.015], [r, 0.05], [r - 0.03, 0.075], [r * 0.5, 0.07], [0, 0.062]], 48), mat(0xffffff, { roughness: 0.32 })))); return g; };
  press(clean, 0.42, 'clean').position.set(0, 0.945, -0.02); press(house, 0.18, 'house').position.set(0.7, 0.945, -0.02); press(target, 0.18, 'target').position.set(-0.7, 0.945, -0.02);
  const label = decal(256, (g, s) => { g.fillStyle = '#2a2f45'; g.font = `800 ${s * 0.24}px "Rounded", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CLEAN', s / 2, s * 0.53); }, 0.74); label.position.y = 0.079; clean.add(label);
  for (const [k, g] of [['house', house], ['target', target]]) { const d = decal(128, (x, s) => ICONS[k](x, s), 0.32); d.position.y = 0.08; g.add(d); }
  lid.add(clean, house, target);
  // three little lights: battery, Wi-Fi, and "I need help"
  const lights = {};
  const led = (name, x, draw) => { const d = decal(96, (g, s) => { line(g, '#fff', s * 0.09); g.fillStyle = '#fff'; draw(g, s); }, 0.17, 0.17, { color: 0x9aa0b5 }); d.position.set(x, 0.953, 0.66); lid.add(d); lights[name] = d.material; };
  led('battery', 0.27, (g, s) => { g.strokeRect(s * 0.16, s * 0.32, s * 0.56, s * 0.36); g.fillRect(s * 0.78, s * 0.42, s * 0.08, s * 0.16); g.fillRect(s * 0.25, s * 0.41, s * 0.26, s * 0.18); });
  led('wifi', 0, (g, s) => { for (const r of [0.16, 0.31, 0.46]) { g.beginPath(); g.arc(s / 2, s * 0.76, s * r, PI * 1.25, PI * 1.75); g.stroke(); } g.beginPath(); g.arc(s / 2, s * 0.76, s * 0.05, 0, 7); g.fill(); });
  led('help', -0.27, (g, s) => { g.beginPath(); g.moveTo(s * 0.5, s * 0.2); g.lineTo(s * 0.5, s * 0.58); g.stroke(); g.beginPath(); g.arc(s * 0.5, s * 0.78, s * 0.06, 0, 7); g.fill(); });

  // ── the bin, at the back. It slides out. ──
  const bin = new THREE.Group(); lower.add(bin);
  bin.add(add('bin', mesh(arc(1.5, 1.69, 2.56, 2 * PI - 2.56, 0.58), mat(0x6c7be8, { roughness: 0.45 }), 0, 0.17, 0)));
  const tub = mesh(box(1.72, 0.42, 0.62, 0.08), M.bin, 0, 0.47, -1.12); tub.castShadow = false; tub.userData.part = 'bin'; bin.add(tub);
  bin.add(add('bin', mesh(box(0.36, 0.07, 0.12, 0.04), M.plate, 0, 0.78, -1.6)));
  const filter = new THREE.Group(); filter.add(add('filter', mesh(box(0.8, 0.3, 0.1, 0.03), mat(C.filter, { roughness: 0.8 }), 0.34, 0.47, -0.86)));
  for (let i = 0; i < 9; i++) filter.add(add('filter', mesh(new THREE.BoxGeometry(0.02, 0.25, 0.03), mat(0xe0a010, { roughness: 0.9 }), 0.02 + i * 0.08, 0.47, -0.8)));
  bin.add(filter);
  const dust = mesh(new THREE.IcosahedronGeometry(1, 4), mat(0x9b93a8, { roughness: 1 }), 0, 0.3, -1.12); { const p = dust.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.13 * Math.sin(p.getX(i) * 9 + p.getY(i) * 11) * Math.cos(p.getZ(i) * 8 + p.getX(i) * 5); p.setXYZ(i, p.getX(i) * k * 0.7, p.getY(i) * k, p.getZ(i) * k * 0.24); } dust.geometry.computeVertexNormals(); } dust.castShadow = false; bin.add(dust);

  // ── underneath ──
  const spin = {};
  const wheel = (side, part) => {
    const g = new THREE.Group(), roll = new THREE.Group(); g.position.set(side * 1.12, 0.33, 0.02);
    const tyre = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 40); tyre.rotateZ(PI / 2); roll.add(add(part, mesh(tyre, M.rubber)));
    const hub = new THREE.CylinderGeometry(0.19, 0.19, 0.26, 24); hub.rotateZ(PI / 2); roll.add(add(part, mesh(hub, M.frame)));
    for (let i = 0; i < 18; i++) { const a = i / 18 * 2 * PI, t = mesh(new THREE.BoxGeometry(0.24, 0.045, 0.05), M.rubber, 0, Math.sin(a) * 0.345, Math.cos(a) * 0.345); t.rotation.x = -a; roll.add(add(part, t)); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * 2 * PI; roll.add(add(part, mesh(new THREE.BoxGeometry(0.27, 0.05, 0.05), M.under, 0, Math.sin(a) * 0.11, Math.cos(a) * 0.11))); }
    g.add(roll, add(part, mesh(box(0.36, 0.2, 0.92, 0.08), M.under, 0, 0.16, 0))); lower.add(g); spin[part] = roll;
  };
  wheel(1, 'wheelL'); wheel(-1, 'wheelR');
  P.wheels = [...P.wheelL, ...P.wheelR];

  // the front wheel, half pale and half dark so the robot can see it turning
  const caster = new THREE.Group(); caster.position.set(0, 0.17, 1.12);
  const ball = new THREE.SphereGeometry(0.17, 24, 16); const roller = new THREE.Group();
  roller.rotation.x = 0.6; roller.add(add('caster', mesh(ball, M.rubber)), add('caster', mesh(new THREE.SphereGeometry(0.172, 24, 16, 0, PI), M.plate))); caster.add(roller, add('caster', mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 28), M.under, 0, 0.03, 0))); lower.add(caster); spin.caster = roller;

  // the brush deck: a frame with a bristle brush and a rubber beater that turn towards each other
  const deck = new THREE.Group(); deck.position.set(0, 0.17, -0.42); lower.add(deck);
  for (const [w, d, x, z] of [[1.78, 0.1, 0, 0.36], [1.78, 0.1, 0, -0.36], [0.12, 0.82, 0.86, 0], [0.12, 0.82, -0.86, 0]]) deck.add(add('brushes', mesh(box(w, 0.12, d, 0.04), M.frame, x, -0.02, z)));
  for (const s of [1, -1]) deck.add(add('brushes', mesh(box(0.16, 0.06, 0.16, 0.03), mat(0xffc94d), s * 0.62, -0.08, -0.4)));
  for (let i = 0; i < 6; i++) deck.add(add('brushes', mesh(new THREE.BoxGeometry(0.02, 0.015, 0.68), M.metal, -0.7 + i * 0.28, -0.085, 0)));
  const bristles = new THREE.Group(), beater = new THREE.Group(); bristles.position.set(0, 0.04, 0.17); beater.position.set(0, 0.04, -0.17); deck.add(bristles, beater);
  const core = new THREE.CylinderGeometry(0.065, 0.065, 1.6, 16); core.rotateZ(PI / 2); bristles.add(add('brushes', mesh(core, M.shell))); beater.add(add('brushes', mesh(core, M.shell)));
  { // 252 bundles of bristles in two spirals, drawn in one go
    const n = 252, g = new THREE.CylinderGeometry(0.011, 0.016, 0.1, 5); g.translate(0, 0.11, 0); const im = new THREE.InstancedMesh(g, mat(C.bristle, { roughness: 0.9 }), n), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { const row = i % 6, k = Math.floor(i / 6) / 41; o.position.set(-0.76 + k * 1.52, 0, 0); o.rotation.set(row / 6 * 2 * PI + (k < 0.5 ? k : 1 - k) * 4, 0, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }
    bristles.add(add('brushes', im));
  }
  for (let i = 0; i < 5; i++) { const f = mesh(new THREE.BoxGeometry(1.52, 0.1, 0.03), mat(C.beater, { roughness: 0.7 })), h = new THREE.Group(); f.position.y = 0.1; h.add(add('brushes', f)); h.rotation.x = i / 5 * 2 * PI; beater.add(h); }
  spin.bristles = bristles; spin.beater = beater;

  // the side brush, out at the front corner, sweeps the edges
  const side = new THREE.Group(); side.position.set(-1.12, 0.1, 0.98); lower.add(side);
  side.add(add('sideBrush', mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.07, 24), mat(C.filter))), add('sideBrush', mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 12), M.metal)));
  for (let i = 0; i < 3; i++) { const h = new THREE.Group(); h.rotation.y = i / 3 * 2 * PI; const arm = mesh(box(0.3, 0.035, 0.07, 0.03), mat(C.filter), 0.24, -0.02, 0); h.add(add('sideBrush', arm)); for (let j = 0; j < 7; j++) { const b = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 4), mat(0x3a3f55, { roughness: 1 }), 0.55, -0.035, 0); b.rotation.set(0, (j - 3) * 0.07, PI / 2 - 0.05); b.position.z = (j - 3) * 0.02; h.add(add('sideBrush', b)); } side.add(h); }
  spin.side = side;

  // four drop sensors along the front edge, and the two charging strips
  for (const a of [-1.05, -0.38, 0.38, 1.05]) { const g = new THREE.Group(); g.rotation.y = a; g.add(add('cliff', mesh(box(0.3, 0.05, 0.13, 0.04), M.glass, 0, 0.1, 1.42))); lower.add(g); }
  for (const s of [1, -1]) lower.add(add('contacts', mesh(box(0.34, 0.03, 0.15, 0.03), M.metal, s * 0.42, 0.105, 1.08)));
  // the battery cover, with its four screws
  lower.add(add('battery', mesh(box(1.3, 0.04, 0.52, 0.06), M.shell, 0, 0.11, 0.44)));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) lower.add(add('battery', mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 12), M.metal, x * 0.57, 0.095, 0.44 + z * 0.18)));

  // ── inside: you see this when the lid comes off ──
  const guts = new THREE.Group(); lower.add(guts);
  const cells = [];
  for (let i = 0; i < 12; i++) { const g = new THREE.CylinderGeometry(0.105, 0.105, 0.42, 20); const m = mat(0x474d68, { roughness: 0.45 }); const k = mesh(g, m, -0.6 + (i % 6) * 0.24, 0.42, 0.33 + Math.floor(i / 6) * 0.24); guts.add(add('battery', k)); guts.add(add('battery', mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), M.metal, k.position.x, 0.645, k.position.z))); cells.push(m); }
  guts.add(add('battery', mesh(box(1.5, 0.12, 0.6, 0.05), mat(0x2f8f86), 0, 0.27, 0.45)));
  guts.add(add('brain', mesh(box(1.3, 0.04, 0.42, 0.03), mat(C.board, { roughness: 0.7 }), 0, 0.5, 0.92)));
  for (const [x, z, w, d] of [[-0.35, 0.92, 0.24, 0.24], [0.1, 0.98, 0.16, 0.16], [0.42, 0.88, 0.2, 0.12], [0.12, 0.78, 0.1, 0.06]]) guts.add(add('brain', mesh(box(w, 0.06, d, 0.02), M.glass, x, 0.55, z)));
  for (let i = 0; i < 8; i++) guts.add(add('brain', mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.09, 10), i % 3 ? M.metal : mat(C.filter), -0.58 + i * 0.165, 0.56, 1.08)));
  for (const s of [1, -1]) { const g = new THREE.CylinderGeometry(0.13, 0.13, 0.34, 20); g.rotateZ(PI / 2); guts.add(add(s > 0 ? 'wheelL' : 'wheelR', mesh(g, M.metal, s * 0.78, 0.45, 0.02))); }
  const cover = mesh(box(1.7, 0.3, 0.66, 0.08), mat(C.frame, { transparent: true, opacity: 0.42, depthWrite: false }), 0, 0.45, -0.42); cover.castShadow = false; guts.add(add('brushes', cover));
  const fan = new THREE.Group(); fan.position.set(-0.5, 0.5, -1.12); for (let i = 0; i < 9; i++) { const b = mesh(new THREE.BoxGeometry(0.19, 0.1, 0.02), mat(0xf3f1f7), 0.12, 0, 0), h = new THREE.Group(); b.rotation.y = 0.5; h.rotation.y = i / 9 * 2 * PI; h.add(add('fan', b)); fan.add(h); }
  fan.add(add('fan', mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.13, 16), M.shell)), add('fan', mesh(new THREE.TorusGeometry(0.25, 0.025, 8, 32).rotateX(PI / 2), M.shell))); bin.add(fan); spin.fan = fan;

  return { root, lower, lid, bumper, bin, filter, dust, cells, ring, lights, clean, house, target, spin, parts: P, brushDeck: deck, caster, side };
}

/** The dock: a tower with a light and a window, and a ramp with two metal strips. It faces +Z. */
export function buildDock() {
  const g = new THREE.Group(), shell = mat(0x343a55, { roughness: 0.5 }), parts = [];
  const put = (m) => { m.userData.part = 'dock'; parts.push(m); g.add(m); return m; };
  put(mesh(box(1.7, 0.95, 0.55, 0.14), shell, 0, 0.5, -0.25)); put(mesh(box(1.72, 0.1, 0.57, 0.12), mat(C.trim), 0, 0.96, -0.25));
  const ramp = new THREE.Shape(); ramp.moveTo(0, 0); ramp.lineTo(1.15, 0); ramp.lineTo(1.1, 0.03); ramp.lineTo(0, 0.09); const rg = new THREE.ExtrudeGeometry(ramp, { depth: 1.5, bevelEnabled: false }); rg.rotateY(-PI / 2); rg.translate(0.75, 0, 0);
  put(mesh(rg, shell, 0, 0, 0)); for (const s of [1, -1]) put(mesh(box(0.3, 0.03, 0.14, 0.03), mat(C.metal, { roughness: 0.25, metalness: 0.9 }), s * 0.42, 0.085, 0.45));
  put(mesh(box(0.5, 0.2, 0.04, 0.02), mat(C.glass, { roughness: 0.1 }), 0, 0.66, 0.03));
  const light = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x59d6a5, emissiveIntensity: 1 }); put(mesh(new THREE.SphereGeometry(0.045, 12, 10), light, 0.55, 0.72, 0.04));
  const cable = new THREE.CatmullRomCurve3([[0.7, 0.08, -0.45], [1.6, 0.04, -0.35], [2.6, 0.04, -0.5], [3.6, 0.04, -0.62]].map((p) => new THREE.Vector3(...p))); put(mesh(new THREE.TubeGeometry(cable, 40, 0.035, 8), mat(0x20222c)));
  return { root: g, light, parts };
}

export { mat, mesh, box, decal };
