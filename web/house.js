// Builds a room you drew in 3D: floor, walls, doors, furniture and the places you marked.
// Everything here only knows how to look. Where things are comes from plan.js. One unit is 10 cm.

import * as THREE from './vendor/three.js';
import { mat, mesh, box } from './roomba3d.js';
import { KIND, TONES, PAINTS, outline, walls, onWall, half, DOOR } from './plan.js';

const PI = Math.PI, HIGH = 9;
export const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
export function canvasTexture(w, h, draw, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } return t;
}

// ── floors: a picture that repeats every 1.4 metres ──
const WOOD = { light: ['#d8b48a', '#cfa97d', '#e0be97', '#c99f72', '#d5b083'], dark: ['#7a5f4c', '#6f5544', '#846853', '#664d3e', '#785c49'] };
const drawFloor = {
  wood: (night) => (g, W, H) => {
    const colors = WOOD[night ? 'dark' : 'light'], rows = 8, h = H / rows;
    for (let r = 0; r < rows; r++) { let x = -rnd() * 400; while (x < W) { const w = 300 + rnd() * 340; g.fillStyle = colors[Math.floor(rnd() * colors.length)]; g.fillRect(x, r * h, w, h); g.globalAlpha = 0.07; g.strokeStyle = '#3a2416'; for (let i = 0; i < 9; i++) { const y = r * h + rnd() * h, d = (rnd() - 0.5) * 16; g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + w * 0.3, y + d, x + w * 0.6, y - d, x + w, y + d * 0.4); g.stroke(); } g.globalAlpha = 0.35; g.fillStyle = '#4a3020'; g.fillRect(x + w - 1.5, r * h, 2, h); g.globalAlpha = 1; x += w; } g.globalAlpha = 0.35; g.fillStyle = '#4a3020'; g.fillRect(0, r * h, W, 2); g.globalAlpha = 1; }
  },
  carpet: (night) => (g, W, H) => { g.fillStyle = night ? '#4d5273' : '#c9cbe0'; g.fillRect(0, 0, W, H); for (let i = 0; i < 26000; i++) { g.globalAlpha = 0.05 + rnd() * 0.09; g.fillStyle = rnd() > 0.5 ? '#ffffff' : '#2a2f55'; g.fillRect(rnd() * W, rnd() * H, 3 + rnd() * 3, 3 + rnd() * 3); } g.globalAlpha = 1; },
  tile: (night) => (g, W, H) => { const n = 4, k = W / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const v = Math.floor(rnd() * 9); g.fillStyle = night ? `rgb(${78 + v},${88 + v},${110 + v})` : (i + j) % 2 ? `rgb(${226 + v},${238 + v},${240 + v})` : `rgb(${240 + v},${244 + v},${246 + v})`; g.fillRect(i * k, j * k, k, k); } g.strokeStyle = night ? '#3b425c' : '#b9c6d2'; g.lineWidth = 7; for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * k, 0); g.lineTo(i * k, H); g.moveTo(0, i * k); g.lineTo(W, i * k); g.stroke(); } },
};
const floorPics = new Map();
export function floorPicture(kind, night) { const k = `${kind}${night ? 1 : 0}`; if (!floorPics.has(k)) floorPics.set(k, canvasTexture(1024, 1024, drawFloor[kind](night), [1 / 14, 1 / 14])); return floorPics.get(k); }

// ── furniture ──
// Each one gets its size (w across, d deep, both in units of 10 cm), its colour, and M to
// make materials with, so the whole thing can fade when the robot is behind it. The back
// of each faces away from you (towards -z), which is the side that goes against the wall.
const lighter = (c, k = 0.18) => new THREE.Color(c).lerp(new THREE.Color(0xffffff), k).getHex(), darker = (c, k = 0.2) => new THREE.Color(c).lerp(new THREE.Color(0x1c1f33), k).getHex();
const tube = (r0, r1, h, n = 20) => new THREE.CylinderGeometry(r0, r1, h, n);
const legs = (g, m, w, d, h, r = 0.14, inset = 0.4) => { for (const i of [-1, 1]) for (const j of [-1, 1]) g.add(mesh(tube(r, r * 0.75, h, 12), m, i * (w / 2 - inset), h / 2, j * (d / 2 - inset))); };
const BOOKS = [0x1fa595, 0xf2a81d, 0xee6a5c, 0x6c7be8, 0xd6619c, 0xf3f1f7, 0x58a868];

const FURNITURE = {
  sofa(g, w, d, tone, M, t) {
    const c = M(tone, { roughness: 1 }), c2 = M(lighter(tone, 0.14), { roughness: 1 }), up = t.under ? 1.35 : 0.5, arm = Math.min(1.7, w * 0.12), inner = w - arm * 2, n = Math.max(1, Math.round(inner / 7.5));
    g.add(mesh(box(w - 0.3, 1.9, d, 0.3), c, 0, up + 0.95, 0), mesh(box(w - 0.4, 3.7, d * 0.24, 0.4), c, 0, up + 3.1, -d * 0.38), mesh(box(arm, 3.2, d, 0.45), c, -w / 2 + arm / 2, up + 1.6, 0), mesh(box(arm, 3.2, d, 0.45), c, w / 2 - arm / 2, up + 1.6, 0));
    for (let i = 0; i < n; i++) { const k = inner / n, x = -inner / 2 + k * (i + 0.5); g.add(mesh(box(k - 0.12, 1, d * 0.72, 0.3), c2, x, up + 2.35, d * 0.11)); const b = mesh(box(k - 0.3, 2.3, 0.9, 0.36), c2, x, up + 3.9, -d * 0.22); b.rotation.x = -0.18; g.add(b); }
    const p = [[0xf2a81d, -1], [0xee6a5c, 1]]; for (const [col, s] of n > 1 ? p : p.slice(0, 1)) { const q = mesh(box(2.3, 0.75, 2.3, 0.36), M(col === tone ? 0x1fa595 : col, { roughness: 1 }), s * (inner / 2 - 1.5), up + 3.7, d * 0.02); q.rotation.set(1.15, s * -0.3, s * 0.12); g.add(q); }
    legs(g, M(TONES.wood), w, d, up, 0.2);
  },
  chair(g, w, d, tone, M, t) { FURNITURE.sofa(g, w, d, tone, M, t); },
  bed(g, w, d, tone, M, t) {
    const up = t.under ? 1.3 : 0.4, wood = M(0xb98a5e, { roughness: 0.7 }), two = w > 11;
    g.add(mesh(box(w, 1.1, d, 0.2), wood, 0, up + 0.55, 0), mesh(box(w, 5.4, 0.6, 0.3), wood, 0, up + 2.7, -d / 2 + 0.3), mesh(box(w - 0.5, 1.7, d - 0.9, 0.5), M(0xffffff, { roughness: 1 }), 0, up + 1.9, 0.15), mesh(box(w - 0.1, 1.15, d * 0.64, 0.45), M(tone, { roughness: 1 }), 0, up + 2.4, d * 0.17), mesh(box(w - 0.05, 1.2, d * 0.1, 0.4), M(lighter(tone, 0.45), { roughness: 1 }), 0, up + 2.45, -d * 0.16));
    for (const s of two ? [-1, 1] : [0]) { const p = mesh(box(two ? w * 0.4 : w * 0.7, 0.95, 3.2, 0.42), M(0xf3f1f7, { roughness: 1 }), s * w * 0.23, up + 3.15, -d / 2 + 2.9); p.rotation.x = 0.16; g.add(p); }
    legs(g, wood, w, d, up, 0.22);
  },
  seat(g, w, d, tone, M) { const m = M(tone, { roughness: 0.6 }); g.add(mesh(box(w, 0.35, d, 0.2), m, 0, 4.5, 0), mesh(box(w * 0.94, 1.9, 0.3, 0.14), m, 0, 7.9, -d / 2 + 0.2)); for (const s of [-1, 1]) g.add(mesh(tube(0.13, 0.13, 4.6, 10), m, s * (w / 2 - 0.4), 6.6, -d / 2 + 0.22)); legs(g, m, w, d, 4.4, 0.15, 0.35); },
  table(g, w, d, tone, M) { const m = M(tone, { roughness: 0.55 }); g.add(mesh(box(w, 0.4, d, 0.3), m, 0, 7.3, 0), mesh(box(w - 1.4, 0.5, d - 1.4, 0.1), M(darker(tone, 0.15)), 0, 6.85, 0)); legs(g, m, w, d, 7.1, 0.26); g.add(mesh(new THREE.SphereGeometry(0.8, 20, 12, 0, PI * 2, PI / 2, PI / 2), M(0xf3f1f7, { side: THREE.DoubleSide, roughness: 0.4 }), 0, 8.3, 0)); for (const [i, c] of [0xf2a81d, 0xee6a5c, 0x58a868].entries()) g.add(mesh(new THREE.SphereGeometry(0.33, 14, 10), M(c, { roughness: 0.5 }), Math.cos(i * 2.1) * 0.32, 8.22, Math.sin(i * 2.1) * 0.32)); },
  coffee(g, w, d, tone, M) {
    const round = Math.abs(w - d) < Math.max(w, d) * 0.14, top = M(tone, { roughness: 0.35 }), wood = M(TONES.wood, { roughness: 0.6 });
    if (round) { g.add(mesh(tube(w / 2, w / 2, 0.24, 56), top, 0, 3.4, 0)); } else g.add(mesh(box(w, 0.26, d, 0.5), top, 0, 3.4, 0));
    const x = round ? w * 0.36 : w / 2 - 0.45, z = round ? w * 0.36 : d / 2 - 0.45; for (const i of [-1, 1]) for (const j of [-1, 1]) { const l = mesh(tube(0.13, 0.09, 3.35, 12), wood, i * x * 0.94, 1.67, j * z * 0.94); l.rotation.set(j * 0.09, 0, -i * 0.09); g.add(l); }
    const mug = M(tone === 0xee6a5c ? 0xf3f1f7 : 0xee6a5c), k = Math.min(1, w / 6); g.add(mesh(tube(0.3, 0.26, 0.62, 24), mug, 0.8 * k, 3.84, 0.35), mesh(new THREE.TorusGeometry(0.18, 0.05, 8, 20), mug, 0.8 * k + 0.32, 3.86, 0.35)); const b = mesh(box(1.6, 0.22, 1.15, 0.04), M(0x1fa595), -0.8 * k, 3.64, -0.2); b.rotation.y = 0.5; const b2 = mesh(box(1.4, 0.18, 1.05, 0.04), M(0xf2a81d), -0.75 * k, 3.84, -0.2); b2.rotation.y = 0.2; g.add(b, b2);
  },
  desk(g, w, d, tone, M) { const m = M(tone, { roughness: 0.5 }), k = M(0x2a2f45, { roughness: 0.4 }); g.add(mesh(box(w, 0.32, d, 0.12), m, 0, 7.3, 0)); legs(g, M(0x343a55, { roughness: 0.4 }), w, d, 7.1, 0.16, 0.35); g.add(mesh(box(4.2, 2.5, 0.16, 0.07), k, 0, 9.3, -d * 0.2), mesh(tube(0.12, 0.12, 0.9, 10), k, 0, 7.9, -d * 0.2), mesh(box(1.5, 0.08, 0.9, 0.04), k, 0, 7.5, -d * 0.2)); const s = mesh(new THREE.PlaneGeometry(3.9, 2.2), M(0x6c7be8, { emissive: 0x6c7be8, emissiveIntensity: 0.55 }), 0, 9.3, -d * 0.2 + 0.1); s.castShadow = false; g.add(s, mesh(box(2.6, 0.1, 0.85, 0.05), M(0xf3f1f7), 0, 7.52, d * 0.16)); },
  tv(g, w, d, tone, M) { const m = M(tone, { roughness: 0.6 }); g.add(mesh(box(w, 2.6, d, 0.14), m, 0, 2, 0)); for (const s of [-1, 1]) g.add(mesh(box(w * 0.46, 2, 0.1, 0.04), M(lighter(tone, 0.12)), s * w * 0.24, 2, d / 2)); legs(g, M(0x343a55), w, d, 0.7, 0.16); const tw = Math.min(w * 0.92, 14), th = tw * 0.52, k = M(0x151827, { roughness: 0.25 }); g.add(mesh(box(tw, th, 0.22, 0.09), k, 0, 3.9 + th / 2, 0), mesh(box(tw * 0.3, 0.5, 1.4, 0.08), k, 0, 3.45, 0)); const pic = canvasTexture(256, 134, (c, W, H) => { const s = c.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#3b4a9c'); s.addColorStop(0.62, '#ee8a6a'); s.addColorStop(1, '#f2c14d'); c.fillStyle = s; c.fillRect(0, 0, W, H); c.fillStyle = '#ffe9a8'; c.beginPath(); c.arc(W * 0.7, H * 0.6, 17, 0, 7); c.fill(); for (const [col, y, a] of [['#26307a', 0.66, 0.18], ['#1b2256', 0.8, 0.1]]) { c.fillStyle = col; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 8) c.lineTo(x, H * (y + a * Math.sin(x * 0.021 + y * 20) * 0.7)); c.lineTo(W, H); c.fill(); } }); const s = mesh(new THREE.PlaneGeometry(tw * 0.95, th * 0.92), M(0xffffff, { map: pic, emissive: 0xffffff, emissiveMap: pic, emissiveIntensity: 0.5, roughness: 0.3 }), 0, 3.9 + th / 2, 0.13); s.castShadow = false; g.add(s); },
  shelf(g, w, d, tone, M) { const m = M(tone, { roughness: 0.7 }), h = 9.2, rows = 4; g.add(mesh(box(w, h, 0.2, 0.05), M(darker(tone, 0.12)), 0, h / 2, -d / 2 + 0.1)); for (const s of [-1, 1]) g.add(mesh(box(0.24, h, d, 0.05), m, s * (w / 2 - 0.12), h / 2, 0)); for (let i = 0; i <= rows; i++) g.add(mesh(box(w, 0.22, d, 0.05), m, 0, 0.3 + i * (h - 0.4) / rows, 0)); for (let i = 0; i < rows; i++) { let x = -w / 2 + 0.5; const y = 0.42 + i * (h - 0.4) / rows; while (x < w / 2 - 0.9) { if ((x * 7 + i * 13) % 5 < 0.9) { x += 0.9; continue; } const a = 0.26 + ((x * 31 + i * 17) % 1 + 1) % 1 * 0.22, k = 1.25 + ((x * 17 + i * 5) % 1 + 1) % 1 * 0.5; g.add(mesh(new THREE.BoxGeometry(a, k, d * 0.6), M(BOOKS[Math.abs(Math.round(x * 9 + i * 5)) % BOOKS.length], { roughness: 0.8 }), x + a / 2, y + k / 2, 0)); x += a + 0.03; } } },
  wardrobe(g, w, d, tone, M) { const h = 9.6, m = M(tone, { roughness: 0.6 }), n = Math.max(1, Math.round(w / 6)); g.add(mesh(box(w, h, d, 0.16), m, 0, h / 2, 0)); for (let i = 0; i < n; i++) { const k = w / n, x = -w / 2 + k * (i + 0.5); g.add(mesh(box(k - 0.2, h - 0.9, 0.14, 0.05), M(lighter(tone, 0.3), { roughness: 0.5 }), x, h / 2 + 0.1, d / 2 + 0.02), mesh(new THREE.SphereGeometry(0.17, 12, 8), M(TONES.wood), x + (i % 2 ? -1 : 1) * (k / 2 - 0.55), h / 2, d / 2 + 0.2)); } },
  counter(g, w, d, tone, M) { const h = 8.7, n = Math.max(1, Math.round(w / 5)); g.add(mesh(box(w, h - 0.8, d - 0.3, 0.08), M(tone, { roughness: 0.6 }), 0, h / 2 + 0.1, -0.15), mesh(box(w, 0.4, d, 0.1), M(0xb98a5e, { roughness: 0.45 }), 0, h, 0), mesh(box(w - 0.2, 0.6, d - 0.9, 0.04), M(0x343a55), 0, 0.3, -0.35)); for (let i = 0; i < n; i++) { const k = w / n, x = -w / 2 + k * (i + 0.5); g.add(mesh(box(k - 0.22, h - 2, 0.12, 0.05), M(i % 3 === 1 ? 0x1fa595 : lighter(tone, 0.25)), x, h / 2 + 0.1, d / 2 - 0.27), mesh(box(1.4, 0.12, 0.12, 0.05), M(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }), x, h - 1.9, d / 2 - 0.12)); } const sx = -w * 0.24, steel = M(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }); g.add(mesh(box(4, 0.1, 3, 0.4), steel, sx, h + 0.2, 0.1), mesh(box(3.4, 0.04, 2.4, 0.4), M(0x8b93ad, { metalness: 0.5, roughness: 0.4 }), sx, h + 0.26, 0.1), mesh(new THREE.TorusGeometry(0.55, 0.1, 8, 20, PI), steel, sx, h + 0.75, -1.3)); if (w > 14) { const hx = w * 0.26; g.add(mesh(box(4.4, 0.1, 3.8, 0.2), M(0x1b1e2c, { roughness: 0.2 }), hx, h + 0.22, 0)); for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const r = mesh(new THREE.TorusGeometry(0.62, 0.05, 6, 28), M(0xee6a5c, { emissive: 0xee6a5c, emissiveIntensity: 0.3 }), hx + i * 1.05, h + 0.29, j * 0.9); r.rotation.x = PI / 2; g.add(r); } } },
  fridge(g, w, d, tone, M) { const h = 9.8, m = M(tone, { roughness: 0.35 }), s = M(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }); g.add(mesh(box(w, h, d - 0.3, 0.3), m, 0, h / 2, -0.15), mesh(box(w, h * 0.32, 0.34, 0.22), M(lighter(tone, 0.4), { roughness: 0.3 }), 0, h * 0.83, d / 2 - 0.2), mesh(box(w, h * 0.64, 0.34, 0.22), M(lighter(tone, 0.4), { roughness: 0.3 }), 0, h * 0.335, d / 2 - 0.2)); for (const [y, k] of [[h * 0.79, 1.6], [h * 0.5, 2.6]]) g.add(mesh(tube(0.1, 0.1, k, 10), s, -w / 2 + 0.6, y, d / 2 + 0.16)); for (const [x, y, c] of [[0.8, 4.6, 0xf2a81d], [1.6, 5.2, 0xee6a5c], [0.3, 5.5, 0x1fa595]]) g.add(mesh(box(0.5, 0.5, 0.08, 0.1), M(c), x, y, d / 2 + 0.02)); },
  toilet(g, w, d, tone, M) { const m = M(tone, { roughness: 0.2 }); const bowl = mesh(tube(w * 0.46, w * 0.3, 3.7, 36), m, 0, 1.85, d * 0.14); bowl.scale.z = 1.25; const seat = mesh(new THREE.TorusGeometry(w * 0.36, w * 0.12, 10, 36), M(lighter(tone, 0.4), { roughness: 0.2 }), 0, 3.85, d * 0.14); seat.rotation.x = PI / 2; seat.scale.set(1, 1.25, 0.7); g.add(bowl, seat, mesh(box(w, 3.6, d * 0.26, 0.3), m, 0, 5.2, -d / 2 + d * 0.13), mesh(box(w + 0.1, 0.35, d * 0.28, 0.2), m, 0, 7.1, -d / 2 + d * 0.14), mesh(tube(0.26, 0.26, 0.14, 16), M(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }), 0, 7.35, -d / 2 + d * 0.13)); },
  bath(g, w, d, tone, M) { const h = 5.4, m = M(tone, { roughness: 0.2 }), k = 0.75; g.add(mesh(box(w, 0.5, d, 0.5), m, 0, h, 0), mesh(box(w - 0.3, h, d - 0.3, 0.6), m, 0, h / 2, 0), mesh(box(w - k * 2, 0.12, d - k * 2, 0.9), M(0x8fd0ee, { roughness: 0.08 }), 0, h + 0.24, 0)); const s = M(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }); g.add(mesh(new THREE.TorusGeometry(0.5, 0.12, 8, 20, PI), s, -w / 2 + 0.7, h + 0.9, 0), mesh(tube(0.12, 0.12, 0.8, 10), s, -w / 2 + 0.2, h + 0.6, 0)); for (const [x, z, r] of [[1.5, 0.4, 0.5], [2.2, -0.5, 0.35], [2.6, 0.6, 0.42], [1.9, 1.1, 0.3]]) g.add(mesh(new THREE.SphereGeometry(r, 14, 10), M(0xffffff, { roughness: 0.4 }), x, h + 0.3, Math.min(d / 2 - 1.3, z))); },
  rug(g, w, d, tone, M, t) {
    const stripes = ['#1fa595', '#f2a81d', '#f3f1f7', '#6c7be8', '#ee6a5c', '#f3f1f7', '#1fa595', '#6c7be8', '#f2a81d'], own = t.tone && TONES[t.tone] ? `#${TONES[t.tone].toString(16).padStart(6, '0')}` : null;
    const pic = canvasTexture(1024, 640, (c, W, H) => { if (own) { c.fillStyle = own; c.fillRect(0, 0, W, H); c.strokeStyle = 'rgba(255,255,255,.6)'; for (const [i, k] of [[36, 14], [66, 5]]) { c.lineWidth = k; c.strokeRect(i, i, W - i * 2, H - i * 2); } } else { let x = 0; const k = [90, 40, 22, 160, 60, 22, 200, 70, 40], sum = k.reduce((a, b) => a + b); stripes.forEach((s, i) => { c.fillStyle = s; const v = k[i] / sum * W; c.fillRect(x, 0, v + 1, H); x += v; }); } c.globalAlpha = 0.12; for (let y = 0; y < H; y += 4) { c.fillStyle = y % 8 ? '#fff' : '#000'; c.fillRect(0, y, W, 2); } c.globalAlpha = 0.07; for (let i = 0; i < 9000; i++) { c.fillStyle = rnd() > 0.5 ? '#fff' : '#000'; c.fillRect(rnd() * W, rnd() * H, 2, 3); } });
    const wide = w >= d, a = wide ? w : d, b = wide ? d : w, m = mesh(box(w, 0.09, d, Math.min(0.4, w / 6)), M(0xffffff, { map: pic, roughness: 1 }), 0, 0.045, 0), p = m.geometry.attributes.position, uv = m.geometry.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (wide ? p.getX(i) : p.getZ(i)) / a + 0.5, (wide ? p.getZ(i) : p.getX(i)) / b + 0.5); m.castShadow = false; g.add(m);
  },
  plant(g, w, d, tone, M) { const k = Math.min(w, d) / 4; g.add(mesh(tube(1.75, 1.3, 2.6, 36), M(tone, { roughness: 0.8 }), 0, 1.3, 0), mesh(tube(1.6, 1.6, 0.1, 30), M(0x4a3020, { roughness: 1 }), 0, 2.56, 0)); const leaf = new THREE.SphereGeometry(1, 14, 10); leaf.scale(0.5, 0.07, 1.5); leaf.translate(0, 0, 1.45); const a = M(0x2f9c74, { roughness: 0.7 }), b = M(0x46b98a, { roughness: 0.7 }); for (let i = 0; i < 17; i++) { const h = new THREE.Group(); h.rotation.y = i * 2.4; h.position.y = 2.6 + i * 0.2; const l = mesh(leaf, i % 3 ? a : b); l.rotation.x = -0.35 - i * 0.055; l.scale.setScalar(1.05 - i * 0.018); h.add(l); g.add(h); } g.scale.setScalar(k); },
  lamp(g, w, d, tone, M) { const k = Math.min(w, d) / 3.4; g.add(mesh(tube(1.5, 1.6, 0.25, 32), M(TONES.wood), 0, 0.12, 0), mesh(tube(0.08, 0.08, 8, 10), M(0x343a55), 0, 4.1, 0)); const s = mesh(new THREE.CylinderGeometry(1.05, 1.7, 2, 36, 1, true), M(lighter(tone, 0.2), { side: THREE.DoubleSide, emissive: 0xffc27a, emissiveIntensity: 0 }), 0, 8.8, 0); s.castShadow = false; s.name = 'shade'; g.add(s); g.scale.set(k, 1, k); },
  bowls(g, w, d, tone, M) { const r = Math.min(w / 4.4, d / 2.1); for (const [s, c] of [[-1, 0x8fd0ee], [1, 0x9a6b44]]) g.add(mesh(tube(r, r * 1.15, 0.6, 30), M(tone), s * w * 0.25, 0.3, 0), mesh(tube(r * 0.84, r * 0.84, 0.06, 30), M(c, { roughness: s < 0 ? 0.1 : 1 }), s * w * 0.25, 0.62, 0)); },
  stairs(g, w, d, tone, M) { const pic = canvasTexture(128, 256, (c, W, H) => { const n = 7; for (let i = 0; i < n; i++) { const v = 1 - i / n; c.fillStyle = `rgb(${154 * v | 0},${107 * v | 0},${68 * v | 0})`; c.fillRect(0, H - (i + 1) * H / n, W, H / n + 1); c.fillStyle = 'rgba(0,0,0,.5)'; c.fillRect(0, H - (i + 1) * H / n, W, 5); } }), m = mesh(new THREE.PlaneGeometry(w, d), M(0xffffff, { map: pic, roughness: 0.9 }), 0, 0.03, 0); m.rotation.x = -PI / 2; m.castShadow = false; g.add(m); const p = M(0xf3f1f7), n = Math.max(2, Math.round(d / 2)); for (const s of [-1, 1]) { for (let i = 0; i <= n; i++) g.add(mesh(tube(0.13, 0.13, 7, 10), p, s * (w / 2 - 0.15), 3.5, -d / 2 + 0.2 + (d - 0.4) * i / n)); g.add(mesh(box(0.4, 0.34, d, 0.12), M(TONES.wood), s * (w / 2 - 0.15), 7.1, 0)); } g.add(mesh(box(w, 0.3, 0.3, 0.08), M(0xf2a81d), 0, 0.1, d / 2 - 0.1)); },
  box(g, w, d, tone, M) { const h = Math.min(6, Math.max(2.5, (w + d) / 2.4)); g.add(mesh(box(w, h, d, 0.1), M(tone === TONES.wood ? 0xc99f72 : tone, { roughness: 0.95 }), 0, h / 2, 0), mesh(box(w * 0.16, 0.05, d + 0.02, 0.01), M(0xf2dcae, { roughness: 0.6 }), 0, h + 0.02, 0)); },
};

/** One piece of furniture, standing at 0,0. Its materials are listed, so it can fade. */
export function buildThing(t) {
  const g = new THREE.Group(), mats = [], M = (c, o) => { const m = mat(c, o); mats.push(m); return m; }, k = KIND[t.kind];
  FURNITURE[t.kind](g, t.w / 10, t.d / 10, TONES[t.tone] ?? TONES[k.tone] ?? 0xffffff, M, t);
  g.userData = { mats, shade: g.getObjectByName('shade') || null }; return g;
}

/** Something flat painted on the floor. */
const sticker = (size, draw, w, y) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w), new THREE.MeshBasicMaterial({ map: canvasTexture(size, size, draw), transparent: true, depthWrite: false, toneMapped: false })); m.rotation.x = -PI / 2; m.position.y = y; m.renderOrder = 2; return m; };
/** The places you marked: a yellow pin, a striped fence, or a red flag. */
export function buildMark(m) {
  const g = new THREE.Group();
  if (m.kind === 'spot') {
    g.add(sticker(128, (c) => { c.strokeStyle = '#f2a81d'; c.lineWidth = 9; c.setLineDash([22, 13]); c.beginPath(); c.arc(64, 64, 56, 0, 7); c.stroke(); c.fillStyle = 'rgba(242,168,29,.26)'; c.beginPath(); c.arc(64, 64, 50, 0, 7); c.fill(); }, 6, 0.15));
    const pin = new THREE.Group(), y = mat(0xf2a81d, { roughness: 0.4, emissive: 0xf2a81d, emissiveIntensity: 0.25 }); pin.add(mesh(new THREE.SphereGeometry(0.72, 24, 18), y, 0, 2.5, 0), mesh(new THREE.ConeGeometry(0.6, 1.7, 24), y, 0, 1.35, 0), mesh(new THREE.SphereGeometry(0.3, 16, 12), mat(0xffffff), 0, 2.62, 0.52)); pin.children[1].rotation.x = PI; pin.name = 'pin'; g.add(pin);
    const crumb = mat(0x8a6a4c, { roughness: 1 }); for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.35 + (i % 7) * 0.32; g.add(mesh(new THREE.DodecahedronGeometry(0.07 + (i % 4) * 0.03, 0), crumb, Math.cos(a) * r, 0.17, Math.sin(a) * r)); }
  } else if (m.kind === 'keep') {
    const r = (m.r || 40) / 10; g.add(sticker(256, (c) => { c.save(); c.beginPath(); c.arc(128, 128, 122, 0, 7); c.clip(); c.fillStyle = 'rgba(207,74,56,.2)'; c.fillRect(0, 0, 256, 256); c.strokeStyle = 'rgba(207,74,56,.5)'; c.lineWidth = 12; for (let i = -256; i < 256; i += 36) { c.beginPath(); c.moveTo(i, 256); c.lineTo(i + 256, 0); c.stroke(); } c.restore(); c.strokeStyle = '#cf4a38'; c.lineWidth = 9; c.beginPath(); c.arc(128, 128, 122, 0, 7); c.stroke(); }, r * 2, 0.15));
    const stripes = canvasTexture(256, 32, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 256, 32); c.fillStyle = '#cf4a38'; for (let i = -1; i < 9; i++) { c.beginPath(); c.moveTo(i * 36, 32); c.lineTo(i * 36 + 18, 32); c.lineTo(i * 36 + 36, 0); c.lineTo(i * 36 + 18, 0); c.fill(); } }), w = Math.min(4.4, r * 1.5), bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, 0.16), mat(0xffffff, { map: stripes })); bar.position.y = 1.9; bar.castShadow = true; g.add(bar); for (const s of [-1, 1]) g.add(mesh(tube(0.1, 0.1, 2.2, 10), mat(0x343a55), s * w * 0.4, 1.1, 0), mesh(box(0.2, 0.12, 1.3, 0.05), mat(0x343a55), s * w * 0.4, 0.06, 0));
  } else { g.add(mesh(tube(0.07, 0.07, 4.2, 10), mat(0x343a55), 0, 2.1, 0), mesh(tube(0.5, 0.55, 0.14, 24), mat(0x343a55), 0, 0.07, 0)); const f = new THREE.Shape(); f.moveTo(0, 0); f.lineTo(1.9, -0.65); f.lineTo(0, -1.35); const flag = mesh(new THREE.ExtrudeGeometry(f, { depth: 0.06, bevelEnabled: false }), mat(0xcf4a38, { side: THREE.DoubleSide, emissive: 0xcf4a38, emissiveIntensity: 0.25 }), 0.06, 4.15, -0.03); g.add(flag); }
  return g;
}

/** The floor and walls. Walls between you and the room fold down, like a dolls' house. */
export function buildShell(room) {
  const g = new THREE.Group(), pts = outline(room).map(([x, z]) => new THREE.Vector2(x / 10, -z / 10)), shape = new THREE.Shape(pts), out = { root: g, walls: [], doors: [] };
  out.floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat(0xffffff, { roughness: room.floor === 'carpet' ? 1 : room.floor === 'tile' ? 0.3 : 0.62 })); out.floor.rotation.x = -PI / 2; out.floor.receiveShadow = true; g.add(out.floor);
  out.paint = mat(PAINTS[room.paint] ?? PAINTS.lilac, { roughness: 0.95 }); out.skirt = mat(0xffffff, { roughness: 0.6 }); out.cap = mat(0xffffff, { roughness: 0.8 });
  const wood = mat(0xc99f72, { roughness: 0.7 }), knob = mat(0xd6dbe4, { metalness: 0.7, roughness: 0.3 }), list = walls(room), gaps = list.map(() => []);
  for (const p of room.doors) { const o = onWall(room, p.x, p.z, DOOR); if (o) gaps[o.wall].push(o.t); }
  list.forEach((w, i) => {
    const wall = new THREE.Group(), tall = new THREE.Group(), stub = new THREE.Group(), L = w.len / 10, D = DOOR / 10, a = Math.atan2(w.n[0], w.n[1]);
    wall.position.set(w.a[0] / 10, 0, w.a[1] / 10); wall.rotation.y = a; wall.add(tall, stub); // now +x runs along the wall and +z points indoors
    let from = -0.4; const piece = (x0, x1) => { const n = x1 - x0; if (n < 0.05) return; const c = (x0 + x1) / 2, m = mesh(new THREE.BoxGeometry(n, HIGH, 0.4), out.paint, c, HIGH / 2, -0.2); m.castShadow = false; tall.add(m, mesh(new THREE.BoxGeometry(n, 0.8, 0.14), out.skirt, c, 0.4, 0.06), mesh(new THREE.BoxGeometry(n, 0.12, 0.5), out.cap, c, HIGH + 0.05, -0.2)); const s = mesh(new THREE.BoxGeometry(n, 0.45, 0.4), out.cap, c, 0.225, -0.2); s.castShadow = false; stub.add(s); };
    for (const t of gaps[i].sort((x, y) => x - y)) {
      const c = t / 10; piece(from, c - D); from = c + D;
      const way = new THREE.Mesh(new THREE.PlaneGeometry(D * 2, 5), out.floor.material); way.rotation.x = -PI / 2; way.position.set(c, -0.01, -2.5); way.receiveShadow = true; wall.add(way); { const uv = way.geometry.attributes.uv; for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * D * 2, uv.getY(q) * 5); }
      const sill = mesh(new THREE.BoxGeometry(D * 2, 0.08, 0.5), wood, c, 0.03, -0.2); sill.castShadow = false; wall.add(sill); for (const s of [-1, 1]) tall.add(mesh(new THREE.BoxGeometry(0.3, HIGH + 0.1, 0.6), out.skirt, c + s * D, HIGH / 2, -0.2));
      const hinge = new THREE.Group(); hinge.position.set(c - D + 0.15, 0, -0.2); hinge.add(mesh(box(D * 2 - 0.3, HIGH - 0.3, 0.26, 0.05), wood, D - 0.15, HIGH / 2, 0), mesh(new THREE.SphereGeometry(0.22, 14, 10), knob, D * 2 - 0.8, HIGH / 2 - 0.3, 0.26), mesh(new THREE.SphereGeometry(0.22, 14, 10), knob, D * 2 - 0.8, HIGH / 2 - 0.3, -0.26)); hinge.rotation.y = 1.9; wall.add(hinge); out.doors.push({ hinge, tall, open: 1 });
    }
    piece(from, L + 0.4); g.add(wall); out.walls.push({ tall, stub, x: w.a[0] / 10, z: w.a[1] / 10, n: w.n });
  });
  return out;
}

/** Stripes on the floor it can't get to. */
export function buildMissed(ground) {
  const k = 8, t = canvasTexture(ground.nx * k, ground.nz * k, (c) => { c.fillStyle = '#cf4a38'; for (const q of ground.missed) { const i = q % ground.nx, j = (q - i) / ground.nx; for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) if ((i * k + a + j * k + b) % 12 < 5) c.fillRect(i * k + a, j * k + b, 1, 1); } }), m = new THREE.Mesh(new THREE.PlaneGeometry(ground.w, ground.d), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.75, depthWrite: false, toneMapped: false })); m.rotation.x = -PI / 2; m.position.y = 0.13; m.renderOrder = 2; return m;
}

/** The floor a robot with a map has drawn by itself: a tile wherever it has been, and a low wall round the edge. */
export function buildSeen(keys, night) {
  const g = new THREE.Group(), set = new Set(keys), o = new THREE.Object3D(), edges = [];
  for (const k of keys) { const [x, y] = k.split(',').map(Number); for (const [a, b] of [[1, 0], [0, 1]]) for (const n of [2, 3]) if (set.has(`${x + a * n},${y + b * n}`)) for (let i = 1; i < n; i++) set.add(`${x + a * i},${y + b * i}`); } // slivers narrower than the robot aren't walls, it just hasn't been there yet
  const cells = [...set].map((k) => k.split(',').map(Number));
  for (const [x, y] of cells) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!set.has(`${x + a},${y + b}`)) edges.push([x, y, a, b]);
  const wood = WOOD[night ? 'dark' : 'light'], tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 0.12, 2), mat(0xffffff, { roughness: 0.65 }), Math.max(1, cells.length)), c = new THREE.Color(); tiles.receiveShadow = true;
  cells.forEach(([x, y], i) => { o.position.set(y * 2, 0.0, x * 2); o.rotation.set(0, 0, 0); o.updateMatrix(); tiles.setMatrixAt(i, o.matrix); tiles.setColorAt(i, c.set(wood[Math.abs(x * 7 + Math.floor((y + x * 3) / 5) * 3) % wood.length])); });
  const rim = new THREE.InstancedMesh(new THREE.BoxGeometry(2.3, 1.5, 0.3), mat(night ? 0x4a527f : 0xe4eaff, { roughness: 0.9 }), Math.max(1, edges.length)); rim.castShadow = true; rim.receiveShadow = true;
  edges.forEach(([x, y, a, b], i) => { o.position.set((y + b / 2) * 2 + b * 0.15, 0.72, (x + a / 2) * 2 + a * 0.15); o.rotation.set(0, b ? PI / 2 : 0, 0); o.updateMatrix(); rim.setMatrixAt(i, o.matrix); });
  if (cells.length) g.add(tiles, rim); return g;
}
export const release = (o) => o.traverse((m) => { if (m.geometry) m.geometry.dispose(); });
export { half };
