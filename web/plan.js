// Your rooms, as numbers: how big, what shape, what's in them. Everything is in
// centimetres, measured from the middle of the room. x goes right, z comes towards you.
//
//   { id, name, w, d, cut, floor, paint, dock: {x, z}, doors: [{x, z}],
//     things: [{ id, kind, x, z, turn, w, d, tone, under }],
//     marks: [{ id, kind: 'spot' | 'keep' | 'stuck', x, z, r, why, times }] }

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// pass: 'legs' means a Roomba drives between the legs, 'flat' means it drives over it.
// tall: too low or too solid to get under unless you say so.
export const KIND = {
  sofa: { name: 'Sofa', w: 200, d: 90, tone: 'iris', under: 1 }, chair: { name: 'Armchair', w: 85, d: 85, tone: 'coral', under: 1 }, bed: { name: 'Bed', w: 150, d: 205, tone: 'teal', under: 1 }, seat: { name: 'Chair', w: 45, d: 48, tone: 'wood' },
  table: { name: 'Table', w: 160, d: 90, tone: 'wood', pass: 'legs' }, coffee: { name: 'Coffee table', w: 90, d: 60, tone: 'cream', pass: 'legs' }, desk: { name: 'Desk', w: 120, d: 60, tone: 'cream', pass: 'legs' }, tv: { name: 'TV', w: 150, d: 40, tone: 'wood' },
  shelf: { name: 'Shelf', w: 80, d: 30, tone: 'cream' }, wardrobe: { name: 'Wardrobe', w: 120, d: 60, tone: 'cream' }, counter: { name: 'Kitchen counter', w: 200, d: 62, tone: 'cream' }, fridge: { name: 'Fridge', w: 70, d: 70, tone: 'cream' },
  toilet: { name: 'Toilet', w: 40, d: 68, tone: 'cream' }, bath: { name: 'Bath', w: 170, d: 75, tone: 'cream' }, rug: { name: 'Rug', w: 200, d: 140, pass: 'flat' }, plant: { name: 'Plant', w: 40, d: 40, tone: 'coral' },
  lamp: { name: 'Lamp', w: 34, d: 34, tone: 'cream' }, bowls: { name: 'Pet bowls', w: 50, d: 25, tone: 'berry' }, stairs: { name: 'Stairs down', w: 95, d: 110 }, box: { name: 'Something else', w: 60, d: 60, tone: 'wood' },
};
export const TONES = { iris: 0x6c7be8, teal: 0x1fa595, leaf: 0x58a868, sun: 0xf2a81d, coral: 0xee6a5c, berry: 0xd6619c, slate: 0x6b7190, cream: 0xf3f1f7, wood: 0x9a6b44, ink: 0x343a55 };
export const PAINTS = { lilac: 0xe4eaff, cream: 0xfff1d6, mint: 0xd2efe4, peach: 0xffdccf, sky: 0xcfe6fb, rose: 0xfadbe8 };
export const FLOORS = { wood: 'Wood', carpet: 'Carpet', tile: 'Tiles' };

/** The corners of the room, going round. */
export function outline(r) {
  const a = r.w / 2, b = r.d / 2, c = r.cut;
  if (!c) return [[-a, -b], [a, -b], [a, b], [-a, b]];
  return { bl: [[-a + c.w, -b], [a, -b], [a, b], [-a, b], [-a, -b + c.d], [-a + c.w, -b + c.d]], br: [[-a, -b], [a - c.w, -b], [a - c.w, -b + c.d], [a, -b + c.d], [a, b], [-a, b]], fr: [[-a, -b], [a, -b], [a, b - c.d], [a - c.w, b - c.d], [a - c.w, b], [-a, b]], fl: [[-a, -b], [a, -b], [a, b], [-a + c.w, b], [-a + c.w, b - c.d], [-a, b - c.d]] }[c.at];
}
/** Each wall: where it starts, how long it is, which way it runs (u) and which way is indoors (n). */
export function walls(r) {
  const p = outline(r);
  return p.map((a, i) => { const b = p[(i + 1) % p.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]), u = [(b[0] - a[0]) / len, (b[1] - a[1]) / len]; return { a, b, len, u, n: [-u[1], u[0]] }; });
}
/** Put a point on the nearest wall, `half` away from its ends. → { x, z, a: which way it faces, wall, t } */
export function onWall(r, x, z, half = 0) {
  let best = null;
  walls(r).forEach((w, wall) => {
    if (w.len < half * 2) return;
    const t = clamp((x - w.a[0]) * w.u[0] + (z - w.a[1]) * w.u[1], half, w.len - half), px = w.a[0] + w.u[0] * t, pz = w.a[1] + w.u[1] * t, far = Math.hypot(px - x, pz - z);
    if (!best || far < best.far) best = { x: px, z: pz, a: Math.atan2(w.n[0], w.n[1]), wall, t, far };
  });
  return best;
}
export const DOOR = 42, DOCK = 20; // half as wide as a door, and as a dock
/** How much floor a thing takes up, after turning it: half its width and half its depth. */
export const half = (t) => (t.turn % 2 ? [t.d / 2, t.w / 2] : [t.w / 2, t.d / 2]);
const cutBox = (r) => { const c = r.cut; if (!c) return null; const l = c.at[1] === 'l', b = c.at[0] === 'b'; return { x0: l ? -r.w / 2 : r.w / 2 - c.w, x1: l ? -r.w / 2 + c.w : r.w / 2, z0: b ? -r.d / 2 : r.d / 2 - c.d, z1: b ? -r.d / 2 + c.d : r.d / 2 }; };
/** Keep a box of this size inside the room. */
export function inside(r, x, z, hw = 0, hd = 0) {
  x = clamp(x, -r.w / 2 + Math.min(hw, r.w / 2), r.w / 2 - Math.min(hw, r.w / 2)); z = clamp(z, -r.d / 2 + Math.min(hd, r.d / 2), r.d / 2 - Math.min(hd, r.d / 2));
  const c = cutBox(r);
  if (c && x + hw > c.x0 && x - hw < c.x1 && z + hd > c.z0 && z - hd < c.z1) { // slide out of the missing corner, the short way
    const l = c.x0 <= -r.w / 2, b = c.z0 <= -r.d / 2, nx = l ? c.x1 + hw : c.x0 - hw, nz = b ? c.z1 + hd : c.z0 - hd;
    if (Math.abs(nx - x) < Math.abs(nz - z)) x = nx; else z = nz;
  }
  return [x, z];
}
/** Change the size, and let the furniture move along with the walls it stands against. */
export function resize(r, w, d) {
  const move = (v, from, to, h) => (from / 2 - Math.abs(v) - h < 45 ? v + Math.sign(v) * (to - from) / 2 : v * to / from);
  const all = (p, hw = 0, hd = 0) => { p.x = move(p.x, r.w, w, hw); p.z = move(p.z, r.d, d, hd); };
  for (const t of r.things) all(t, ...half(t));
  for (const p of [...r.doors, ...(r.dock ? [r.dock] : []), ...r.marks]) all(p);
  r.w = w; r.d = d;
  if (r.cut) { r.cut.w = clamp(r.cut.w, 30, w - 90); r.cut.d = clamp(r.cut.d, 30, d - 90); }
  return settle(r);
}
const BACKED = new Set(['sofa', 'chair', 'bed', 'seat', 'desk', 'tv', 'shelf', 'wardrobe', 'counter', 'fridge', 'toilet']); // these have a back that goes against a wall
/** Move a thing: stay indoors, stick to walls when close, and turn its back to the wall it's pushed against. */
export function slide(r, t, x, z) {
  const put = () => { let [hw, hd] = half(t); let [a, b] = inside(r, Math.round(x / 2.5) * 2.5, Math.round(z / 2.5) * 2.5, hw, hd); const W = r.w / 2, D = r.d / 2, near = (i) => (t.turn === i && BACKED.has(t.kind) ? 32 : 12); if (a - hw + W < near(1)) a = hw - W; if (W - a - hw < near(3)) a = W - hw; if (b - hd + D < near(0)) b = hd - D; if (D - b - hd < near(2)) b = D - hd; [t.x, t.z] = [a, b]; return [b - hd + D, a - hw + W, D - b - hd, W - a - hw]; }; // gaps: back, left, front, right
  const gap = put(); if (!BACKED.has(t.kind)) return; const [hw, hd] = half(t), push = [-(z - hd + r.d / 2), -(x - hw + r.w / 2), z + hd - r.d / 2, x + hw - r.w / 2]; // how hard you're pushing into each wall
  if (gap[t.turn] > 1) { const on = [0, 1, 2, 3].filter((i) => gap[i] < 1).sort((a, b) => push[b] - push[a])[0]; if (on !== undefined) { t.turn = on; put(); } }
}
/** After any change: everything indoors, the dock and doors on a wall. */
export function settle(r) {
  for (const t of r.things) [t.x, t.z] = inside(r, t.x, t.z, ...half(t));
  for (const m of r.marks) [m.x, m.z] = inside(r, m.x, m.z, 12, 12);
  for (const p of r.doors) { const o = onWall(r, p.x, p.z, DOOR); if (o) { p.x = o.x; p.z = o.z; } }
  if (r.dock) { const o = onWall(r, r.dock.x, r.dock.z, DOCK); if (o) { r.dock.x = o.x; r.dock.z = o.z; } }
  return r;
}

// ── sizes in words ──
const lang = typeof navigator === 'undefined' ? 'en-US' : navigator.language || '';
export const FEET = /^en-(US|LR)|^my/i.test(lang);
export const STEP_BIG = FEET ? 15.24 : 10, STEP_SMALL = FEET ? 5.08 : 5, ROOM_MIN = FEET ? 121.92 : 100, MIN = FEET ? 15.24 : 15; // so sliders land on whole numbers
export function size(cm, feet = FEET) {
  if (!feet) return cm >= 100 ? `${(cm / 100).toFixed(1).replace(/\.0$/, '')} m` : `${Math.round(cm)} cm`;
  const n = Math.round(cm / 2.54); return n < 36 ? `${n} in` : `${Math.floor(n / 12)} ft${n % 12 ? ` ${n % 12} in` : ''}`;
}
export const both = (r) => `${size(r.w)} by ${size(r.d)}`;

let made = 0;
export const newId = () => `${Date.now().toString(36).slice(-5)}${(made++ % 1296).toString(36).padStart(2, '0')}`;
export const make = (kind, x = 0, z = 0, turn = 0, more = {}) => { const k = KIND[kind]; return { id: newId(), kind, x, z, turn, w: k.w, d: k.d, tone: k.tone, ...more }; };

// Rooms to start from. You move things to where they really are.
const back = (r, kind, x, more = {}) => { const k = KIND[kind]; return make(kind, x, -r.d / 2 + (more.d || k.d) / 2, 0, more); };
const ft = (a, b) => (FEET ? [a * 30.48, b * 30.48] : [Math.round(a * 3) * 10, Math.round(b * 3) * 10]);
export const START = {
  living: ['Living room', ...ft(14, 12), (r) => [make('rug', -50, 10, 0, { w: 220 }), back(r, 'sofa', -60), make('coffee', -50, 20), make('tv', -50, r.d / 2 - 20, 2), make('plant', r.w / 2 - 22, -r.d / 2 + 22)]],
  bedroom: ['Bedroom', ...ft(12.5, 11.5), (r) => [make('rug', 0, 60, 0, { w: 230, d: 130 }), back(r, 'bed', -20), make('wardrobe', r.w / 2 - 30, -60, 3), back(r, 'shelf', -140, { w: 50 })]],
  kitchen: ['Kitchen', ...ft(12, 11), (r) => [back(r, 'counter', -40), back(r, 'fridge', 105), make('table', -20, 60, 0, { w: 120, d: 75 }), make('seat', -55, 122, 2), make('seat', 15, 122, 2)]],
  bathroom: ['Bathroom', ...ft(8.5, 7.5), (r) => [make('bath', -r.w / 2 + 37.5, 15, 1), back(r, 'toilet', 70), make('rug', 20, 50, 0, { w: 80, d: 55 })]],
  hall: ['Hallway', ...ft(14, 5), (r) => [make('rug', 0, 10, 0, { w: 240, d: 70 }), back(r, 'shelf', -120)]],
  other: ['My room', ...ft(12.5, 11), () => []],
};
export function startRoom(kind, dock) {
  const [name, w, d, things] = START[kind] || START.other, r = { id: null, name, w, d, cut: null, floor: kind === 'bathroom' || kind === 'kitchen' ? 'tile' : kind === 'bedroom' ? 'carpet' : 'wood', paint: { bedroom: 'peach', kitchen: 'cream', bathroom: 'sky', hall: 'mint' }[kind] || 'lilac', dock: null, doors: [], things: [], marks: [] };
  r.things = things(r); r.doors = [{ x: kind === 'hall' ? r.w / 2 : -r.w / 2, z: kind === 'hall' ? 0 : r.d / 2 - 60 }];
  if (kind === 'bathroom') r.doors = [{ x: 40, z: r.d / 2 }];
  if (dock) r.dock = { x: kind === 'bathroom' ? 10 : kind === 'hall' ? 60 : r.w / 2, z: kind === 'living' || kind === 'bedroom' || kind === 'other' || kind === 'kitchen' ? r.d / 2 - 70 : -r.d / 2 };
  return settle(r);
}
/** The made-up living room, for before you've drawn yours. */
export const DEMO = (() => { const r = { id: 'demo', name: '', w: 440, d: 330, cut: null, floor: 'wood', paint: 'lilac', dock: { x: 95, z: -165 }, doors: [], things: [], marks: [] }; r.things = [{ ...make('sofa', -85, -120), id: 'a' }, { ...make('rug', -70, 25, 0, { w: 230, d: 140 }), id: 'b' }, { ...make('coffee', -75, 28, 0, { w: 62, d: 62 }), id: 'c' }, { ...make('lamp', -200, -145), id: 'd' }, { ...make('plant', 196, -142), id: 'e' }]; return r; })();
