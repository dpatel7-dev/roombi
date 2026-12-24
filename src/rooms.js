'use strict';
// The rooms you draw. A Roomba without a map can't see a room: it only finds out where the
// walls are by bumping into them. So you show roombi the room once, and roombi works out
// how long it needs, what to move first, and what to ask you while it cleans.
//
// Everything is in centimetres from the middle of the room (see web/plan.js, which draws it).

const crypto = require('crypto');

// what it's called in a sentence, and whether a Roomba can go there: 'legs' between its legs, 'flat' over it
const KIND = {
  sofa: ['the sofa'], chair: ['the armchair'], bed: ['the bed'], seat: ['a chair'], table: ['the table', 'legs'], coffee: ['the coffee table', 'legs'], desk: ['the desk', 'legs'], tv: ['the TV'], shelf: ['the shelf'], wardrobe: ['the wardrobe'],
  counter: ['the kitchen counter'], fridge: ['the fridge'], toilet: ['the toilet'], bath: ['the bath'], rug: ['the rug', 'flat'], plant: ['the plant'], lamp: ['the lamp'], bowls: ['the pet bowls'], stairs: ['the stairs'], box: ['the box'],
};
const TONES = ['iris', 'teal', 'leaf', 'sun', 'coral', 'berry', 'slate', 'cream', 'wood', 'ink'], PAINTS = ['lilac', 'cream', 'mint', 'peach', 'sky', 'rose'], FLOORS = ['wood', 'carpet', 'tile'], MARKS = ['spot', 'keep', 'stuck'];
const num = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : d; };
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const id = (v) => (/^[a-z0-9-]{1,40}$/.test(v || '') ? v : crypto.randomBytes(5).toString('hex'));
const pick = (list, v, d = list[0]) => (list.includes(v) ? v : d);
const list = (v, n) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').slice(0, n);
const half = (t) => (t.turn % 2 ? [t.d / 2, t.w / 2] : [t.w / 2, t.d / 2]);

/** Check and tidy up a room that came from a page. */
function tidy(r) {
  const w = num(r.w, 100, 1500, 400), d = num(r.d, 100, 1500, 350), spot = (p) => ({ x: num(p.x, -w / 2, w / 2, 0), z: num(p.z, -d / 2, d / 2, 0) });
  const out = {
    id: id(r.id), name: text(r.name, 30) || 'My room', w, d, floor: pick(FLOORS, r.floor), paint: pick(PAINTS, r.paint),
    cut: r.cut && typeof r.cut === 'object' && w >= 150 && d >= 150 ? { at: pick(['fr', 'fl', 'br', 'bl'], r.cut.at), w: num(r.cut.w, 30, w - 90, 100), d: num(r.cut.d, 30, d - 90, 100) } : null,
    dock: r.dock && typeof r.dock === 'object' ? { ...spot(r.dock), robot: text(r.dock.robot, 64) || null } : null, doors: list(r.doors, 6).map(spot),
    things: list(r.things, 40).filter((t) => Object.hasOwn(KIND, t.kind)).map((t) => ({ id: id(t.id), kind: t.kind, ...spot(t), turn: num(t.turn, 0, 3, 0) | 0, w: num(t.w, 10, 600, 60), d: num(t.d, 10, 600, 60), ...(t.tone ? { tone: pick(TONES, t.tone) } : {}), ...(t.under ? { under: true } : {}) })),
    marks: list(r.marks, 30).map((m) => ({ id: id(m.id), kind: pick(MARKS, m.kind), ...spot(m), ...(m.kind === 'keep' ? { r: num(m.r, 15, 150, 40) } : {}), ...(m.kind === 'stuck' ? { why: text(m.why, 60) || null, times: num(m.times, 1, 99, 1), at: Number(m.at) || Date.now() } : {}) })),
  };
  return { ...out, ...needs(out) };
}

/** How big the open floor is, in square metres, and how many minutes a robot that wanders needs for it. */
function needs(r) {
  let n = 0; const c = r.cut, solid = [...r.things.filter((t) => !KIND[t.kind][1] && !t.under).map((t) => [t.x, t.z, ...half(t)])], keep = r.marks.filter((m) => m.kind === 'keep');
  for (let x = -r.w / 2 + 5; x < r.w / 2; x += 10) for (let z = -r.d / 2 + 5; z < r.d / 2; z += 10) {
    if (c && (c.at[1] === 'l' ? x < -r.w / 2 + c.w : x > r.w / 2 - c.w) && (c.at[0] === 'b' ? z < -r.d / 2 + c.d : z > r.d / 2 - c.d)) continue;
    if (solid.some(([a, b, h, k]) => Math.abs(x - a) < h && Math.abs(z - b) < k) || keep.some((m) => Math.hypot(x - m.x, z - m.z) < m.r)) continue;
    n++;
  }
  const area = Math.round(n) / 100;
  return { area, minutes: Math.min(90, Math.max(10, Math.round((area * 1.6 + 4) / 5) * 5)) };
}

/** A place in words: "by the sofa". */
function where(r, x, z) {
  let best = null, far = 70;
  for (const t of r.things) {
    const [h, k] = half(t), e = Math.hypot(Math.max(0, Math.abs(x - t.x) - h), Math.max(0, Math.abs(z - t.z) - k)), [name, how] = KIND[t.kind];
    if (how === 'flat') { if (e === 0 && !best) best = `on ${name}`; } else if (e < far) { far = e; best = e === 0 && (how === 'legs' || t.under) ? `under ${name}` : `by ${name}`; }
  }
  if (r.doors.some((p) => Math.hypot(p.x - x, p.z - z) < Math.min(far, 69))) return 'by the door';
  if (best) return best;
  return Math.abs(x) < r.w / 5 && Math.abs(z) < r.d / 5 ? 'in the middle of the room' : Math.min(r.w / 2 - Math.abs(x), r.d / 2 - Math.abs(z)) < 60 ? 'by the wall' : 'on the open floor';
}

/** Its name inside a sentence: "the kitchen", "Mia's room". */
const call = (name) => (/^my /i.test(name) ? name.replace(/^my /i, 'your ') : /^(the )?(living |dining |bath|bed|guest |laundry |play|sitting |spare )?(room|kitchen|hall|hallway|office|bathroom|bedroom|basement|attic|garage|playroom|lounge|study|den|nursery)$/i.test(name) ? `the ${name.toLowerCase().replace(/^the /, '')}` : name);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** What to do by hand before it starts. */
function todo(r) {
  const out = [], n = r.doors.length;
  if (n) out.push(n > 1 ? `Shut the ${n} doors, so it stays in. No door? Put a box across the gap.` : 'Shut the door, so it stays in. No door? Put a box across the gap.');
  for (const m of r.marks.filter((k) => k.kind === 'keep' && where(r, k.x, k.z) !== 'by the pet bowls').slice(0, 3)) out.push(`Block off the place ${where(r, m.x, m.z)} it should keep out of. A box or a chair on its side works.`);
  if (r.things.some((t) => t.kind === 'bowls')) out.push('Put the pet bowls somewhere else for now.');
  for (const m of r.marks.filter((k) => k.kind === 'stuck').sort((a, b) => b.times - a.times).slice(0, 2)) out.push(`Look ${where(r, m.x, m.z)}. It got stuck there ${m.times > 2 ? `${m.times} times` : m.times === 2 ? 'twice' : 'before'}${m.why ? ` (${m.why.toLowerCase()})` : ''}.`);
  out.push('Pick up cables, socks and loose paper.');
  return out;
}

/**
 * The steps for cleaning a room. what: 'all' the floor, 'spots' only the dirty spots, or
 * 'both' (spots first). alone: leave out anything that needs you, for a timetable.
 */
function program(r, { what = 'all', minutes, alone = false } = {}) {
  const spots = r.marks.filter((m) => m.kind === 'spot'), here = !!r.dock, steps = [];
  if (!spots.length && what !== 'all') { if (what === 'spots') throw Object.assign(new Error('Mark a dirty spot in this room first.'), { status: 400 }); what = 'all'; }
  if (alone && here) what = 'all';
  if (!alone || !here) steps.push({ type: 'ask', text: here ? `Get ${call(r.name)} ready.` : `Carry the Roomba into ${call(r.name)} and put it on the floor.`, list: todo(r) });
  if (what !== 'all') for (const m of spots) steps.push({ type: 'ask', text: `Put the Roomba on the yellow spot, ${where(r, m.x, m.z)}.`, mark: m.id }, { type: 'spot', mark: m.id });
  if (what !== 'spots') { if (what === 'both') steps.push({ type: 'ask', text: 'The spots are done. Now the whole floor: put it anywhere on open floor.' }); steps.push({ type: 'clean', until: 'minutes', minutes: num(minutes, 5, 180, r.minutes) }); }
  if (here) steps.push({ type: 'home' }); else steps.push({ type: 'beep', times: 3 }, { type: 'ask', text: `${cap(call(r.name))} is done. Put the Roomba back on its dock.` });
  return { name: r.name, room: r.id, color: 'leaf', about: what === 'spots' ? 'Just the dirty spots.' : here ? 'The room you drew, with the dock in it.' : 'The room you drew. You carry it in.', steps, rules: { stuck: 'help', low: 'finish', bin: 'home' } };
}

/** It got stuck here. Twice in the same place counts up instead of making a second flag. */
function stuckAt(r, x, z, why) {
  const near = r.marks.find((m) => m.kind === 'stuck' && Math.hypot(m.x - x, m.z - z) < 60);
  if (near) Object.assign(near, { times: near.times + 1, why: why || near.why, at: Date.now() }); else r.marks.push({ kind: 'stuck', x, z, why, times: 1 });
  return tidy(r);
}

// ── robots that know where they are draw the floor themselves ──
// Squares of 20 cm that the robot has been over, measured from its dock.
const CELL = 20;
class Seen {
  constructor(keys = []) { this.cells = new Set(keys); this.last = null; }
  /** It's here now. Fills in the line since the last place, as wide as the robot. → is any of it new? */
  add(x, y, t = Date.now()) {
    const p = this.last, n = this.cells.size; this.last = { x, y, t };
    const far = p ? Math.hypot(x - p.x, y - p.y) : 0, k = p && t - p.t < 9000 && far < 250 ? Math.ceil(far / 10) : 0;
    for (let i = 0; i <= k; i++) { const a = k ? p.x + (x - p.x) * i / k : x, b = k ? p.y + (y - p.y) * i / k : y; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) { const c = Math.round(a / CELL) + u, e = Math.round(b / CELL) + v; if (Math.hypot(c * CELL - a, e * CELL - b) <= 19) this.cells.add(`${c},${e}`); } }
    if (this.cells.size > 12000) this.cells = new Set([...this.cells].slice(-9000));
    return this.cells.size !== n;
  }
}

module.exports = { tidy, needs, where, call, todo, program, stuckAt, Seen, KIND, TONES, PAINTS, FLOORS };
