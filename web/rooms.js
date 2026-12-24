// Your rooms: draw one in about two minutes, then clean it. While you draw, the big picture
// turns into the drawing board: you pick things up in it and put them where they stand.

import { h, btn, icon, pick, toggle, mins } from './ui.js';
import { KIND, TONES, PAINTS, FLOORS, START, STEP_BIG, STEP_SMALL, ROOM_MIN, MIN, startRoom, make, settle, resize, slide, inside, half, size, both, FEET } from './plan.js';

const title = (t, sub) => h('header.title', null, h('h2', null, t), sub && h('p', null, sub));
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const metres = (m2) => `${m2 < 10 ? m2.toFixed(1) : Math.round(m2)} m²`, area = (m2) => (FEET ? `${Math.round(m2 * 10.764)} sq ft` : metres(m2));

/** A little picture of a room or a thing, drawn once and kept. */
const pics = new Map();
function photo(A, job, w, hh) { const k = JSON.stringify([job, w]); if (!pics.has(k)) { if (!A.stage) return null; try { pics.set(k, A.stage.snaps([job], w, hh)[0]); } catch { pics.set(k, null); } } return pics.get(k); }
const starters = {}; const starter = (k) => (starters[k] = starters[k] || startRoom(k, true));

/** The room on screen: the one being drawn, the one picked in the list, or the one the robot is in. */
export function onScreen(A, b) {
  if (A.ui.room) return A.ui.room.draft; const all = (A.s && A.s.rooms) || [], find = (id) => all.find((r) => r.id === id);
  return (A.ui.tab === 'rooms' && find(A.ui.roomId)) || (b && find(b.where)) || null;
}

// ── the list ──
export function roomsTab(A, b) {
  if (A.ui.room) return editor(A, b);
  const all = A.s.rooms || [], u = A.ui, map = b.features.position, model = b.features.model.name.replace('Roomba ', '') || 'Roomba like this';
  if (u.roomId && !all.some((r) => r.id === u.roomId)) u.roomId = null; const open = u.roomId || (all.find((r) => r.id === b.where) || all[0] || {}).id;
  const why = map ? 'This Roomba knows where it is, so it draws the floor by itself while it cleans. Draw the room too, and it drives around between your own furniture.' : `A ${model} can't see. It has no camera, and finds the walls by bumping into them. So you show roombi your room, once. It takes about 2 minutes.`;
  return [title(all.length ? 'Your rooms' : 'Draw your room', all.length ? null : why),
    h('ul.myrooms', null, all.map((r) => card(A, b, r, r.id === open))),
    map && h('section', null, h('h3', null, 'What it has seen'), h('p.sub', null, b.floor ? `${b.name} has drawn about ${area(b.floor * 0.04)} of floor so far. It fills in more every time it cleans.` : `Nothing yet. Start a clean, and watch ${b.name} draw the floor.`), b.floor > 0 && btn(u.sure === 'floor' ? 'Really start again?' : 'Start the map again', () => { if (u.sure !== 'floor') return A.set({ sure: 'floor' }); A.set({ sure: null }); return A.do('forgetFloor', { robot: b.id }); }, { kind: 'quiet', icon: 'trash' })),
    !all.length || u.newRoom ? h('section', null, h('h3', null, 'Which room is it?'), h('p.sub', null, 'Pick the closest one. You change everything after this.'), h('div.starters', null, Object.entries(START).map(([k, [name]]) => h('button', { type: 'button', disabled: A.ui.busy.saveRoom, onclick: () => begin(A, b, k) }, pic(A, starter(k), 220, 150), h('b', null, k === 'other' ? 'An empty one' : name))))) : btn('Draw another room', () => A.set({ newRoom: true }), { icon: 'plus' })];
}
const pic = (A, job, w, hh) => { const src = photo(A, job, w, hh); return src ? h('img', { src, alt: '', width: w, height: hh, draggable: 'false' }) : h('span.nopic', { style: { 'aspect-ratio': `${w} / ${hh}` } }); };
const plain = (r) => ({ w: r.w, d: r.d, cut: r.cut, floor: r.floor, paint: r.paint, dock: r.dock && { x: r.dock.x, z: r.dock.z }, doors: r.doors, things: r.things, marks: r.marks });

function card(A, b, r, open) {
  const u = A.ui, s = A.s, spots = r.marks.filter((m) => m.kind === 'spot').length, keep = r.marks.filter((m) => m.kind === 'keep').length, job = u.roomJob || (u.roomJob = { what: 'all', minutes: 'auto' }), what = spots ? job.what : 'all', busy = !!s.run;
  const last = [...s.history].reverse().find((x) => x.robot === b.id && x.room === r.id), saw = last && last.saw, times = [10, 15, 20, 30, 45, 60, 90].filter((m) => m !== r.minutes);
  const start = async () => { if (await A.do('cleanRoom', { id: r.id, what, minutes: job.minutes === 'auto' ? undefined : +job.minutes, robot: b.id })) A.look('whole'); };
  return h('li', { 'data-key': r.id, class: open ? 'on' : '' },
    h('button.open', { type: 'button', 'aria-expanded': String(open), onclick: () => { A.ui.roomId = r.id; A.look('whole'); } }, pic(A, plain(r), 400, 220), h('b', null, r.name), h('span', null, `${both(r)}. ${r.dock ? 'The dock is in here.' : 'You carry it in.'}`)),
    open && h('div.do', null,
      h('p.big', null, 'Clean ', spots ? pick(what, [['all', 'the whole room'], ['both', `the ${spots > 1 ? `${spots} dirty spots` : 'dirty spot'}, then everything`], ['spots', spots > 1 ? `just the ${spots} dirty spots` : 'just the dirty spot']], (v) => { job.what = v; A.draw(); }, { label: 'What to clean', tone: 'leaf' }) : 'the whole room', ' ', what !== 'spots' && pick(String(job.minutes), [['auto', `for as long as it needs (${mins(r.minutes)})`], ...times.map((m) => [String(m), `for ${mins(m)}`])], (v) => { job.minutes = v; A.draw(); }, { label: 'How long', tone: 'teal' }), '.'),
      h('div.row', null, btn(busy ? 'Something is running' : 'Start', start, { kind: 'main', icon: 'play', disabled: busy || !b.online || u.busy.cleanRoom }), btn('Change the room', () => edit(A, r), { icon: 'plan' })),
      h('p.hint', null, r.dock ? 'It asks you to get the room ready, then does the rest by itself.' : 'It tells you when to carry it in, and beeps when it\'s done.', keep > 0 && ` First it reminds you to block off the ${keep > 1 ? `${keep} places` : 'place'} it should keep out of.`),
      r.dock && h('p.hint', null, h('button.link', { type: 'button', onclick: async () => { if (await A.do('roomProgram', { id: r.id })) { A.ui.tab = 'time'; A.toast(`Saved ${r.name} as a program. Pick a time for it here.`); A.draw(); } } }, 'Clean it at a set time')),
      saw && Object.keys(saw).length > 0 && h('div.saw', null, h('h3', null, 'What it noticed last time'), h('div.facts', null, saw.dirt > 0 && fact(saw.dirt, saw.dirt > 1 ? 'extra dirty places' : 'extra dirty place'), saw.bumps > 0 && fact(saw.bumps, 'bumps'), saw.drops > 0 && fact(saw.drops, saw.drops > 1 ? 'edges it backed off from' : 'edge it backed off from')), saw.drops > 0 && !r.things.some((t) => t.kind === 'stairs') && h('p.hint', null, 'Got stairs in here? Add them to the room. If not, a very dark floor can look like an edge to it.'))));
}
const fact = (n, t) => h('div', null, h('b', null, n.toLocaleString()), h('span', null, t));

async function begin(A, b, kind) {
  const other = (A.s.rooms || []).some((r) => r.dock), draft = startRoom(kind, !other), r = await A.do('saveRoom', { room: draft, robot: b.id }); if (!r) return;
  A.ui.newRoom = false; edit(A, r);
}

// ── drawing ──
const STEPS = [['size', 'Size'], ['dock', 'Dock and doors'], ['things', 'Furniture'], ['clean', 'What to clean']];
function edit(A, r) {
  if (!A.stage) { A.toast('This browser can\'t show the 3D picture, so you can\'t draw in it. Try another browser.', true); return; }
  A.ui.roomId = r.id; A.ui.part = null; A.ui.room = { draft: structuredClone(r), step: 'size', sel: null, undo: [] }; A.stage.edit(hands(A)); top(A);
}
const top = (A) => { A.draw(); requestAnimationFrame(() => requestAnimationFrame(() => { const x = document.querySelector('.panel .scroll'); if (x) x.scrollTop = 0; if (innerWidth < 860) scrollTo(0, 0); })); };
/** Remember how it was, change it, show it, and save it a moment later. */
function change(A, fn, { drag = false, keep = true } = {}) {
  const e = A.ui.room; if (!e) return; if (keep) { e.undo.push(JSON.stringify(e.draft)); if (e.undo.length > 60) e.undo.shift(); }
  fn(e.draft); settle(e.draft); A.stage.house(e.draft, { quick: drag }); if (!drag) { save(A); A.draw(); }
}
function save(A) { const e = A.ui.room; clearTimeout(e.timer); e.timer = setTimeout(() => { e.timer = null; send(A, e); }, 700); }
async function send(A, e) { try { const r = await A.net.do('saveRoom', { room: e.draft, robot: A.bot.id }); Object.assign(e.draft, { area: r.area, minutes: r.minutes }); return r; } catch (x) { A.toast(x.message, true); return null; } }
export async function finish(A) { const e = A.ui.room; if (!e) return; clearTimeout(e.timer); const id = e.draft.id; if (!await send(A, e)) return; if (A.s.rooms) A.s.rooms = A.s.rooms.map((r) => (r.id === id ? { ...e.draft } : r)); A.ui.room = null; A.ui.roomId = id; A.stage.edit(null); A.look('whole'); top(A); }
function undo(A) { const e = A.ui.room, was = e && e.undo.pop(); if (!was) return; e.draft = JSON.parse(was); e.sel = null; A.stage.select(null); A.stage.house(e.draft); save(A); A.draw(); }
function select(A, ref) { const e = A.ui.room; e.sel = ref; A.stage.select(ref); if (ref) { const s = { thing: 'things', mark: 'clean', door: 'dock', dock: 'dock' }[ref.type]; if (s) e.step = s; } A.draw(); }
const chosen = (e) => { const s = e.sel, r = e.draft; return !s ? null : s.type === 'thing' ? r.things.find((t) => t.id === s.id) : s.type === 'mark' ? r.marks.find((t) => t.id === s.id) : null; };

const hands = (A) => ({
  pick: (ref) => select(A, ref),
  move: (ref, x, z, done) => {
    const e = A.ui.room; if (!e) return; if (done) { if (e.moving) { e.moving = false; change(A, () => {}, { keep: false }); } return; }
    const first = !e.moving; e.moving = true;
    change(A, (r) => {
      if (ref.type === 'dock' && r.dock) Object.assign(r.dock, { x, z }); else if (ref.type === 'door' && r.doors[ref.id]) Object.assign(r.doors[ref.id], { x, z });
      else if (ref.type === 'mark') { const m = r.marks.find((k) => k.id === ref.id); if (m) Object.assign(m, { x, z }); } else if (ref.type === 'thing') { const t = r.things.find((k) => k.id === ref.id); if (t) slide(r, t, x, z); }
      else if (ref.type === 'grip') { x -= 3.5; z -= 3.5; if (ref.of === 'mark') { const m = r.marks.find((k) => k.id === ref.id); m.r = clamp(Math.round(Math.max(x - m.x, z - m.z) / 5) * 5, 15, 150); return; } const t = r.things.find((k) => k.id === ref.id), [hw, hd] = half(t), l = t.x - hw, b = t.z - hd, w = clamp(Math.round((Math.min(x, r.w / 2) - l) / 2.5) * 2.5, 15, 600), d = clamp(Math.round((Math.min(z, r.d / 2) - b) / 2.5) * 2.5, 15, 600); if (t.turn % 2) { t.w = d; t.d = w; } else { t.w = w; t.d = d; } t.x = l + w / 2; t.z = b + d / 2; }
    }, { drag: true, keep: first });
  },
});
/** Arrow keys nudge what you picked, R turns it, Delete takes it out, Ctrl+Z goes back. */
export function keys(A, e) {
  const u = A.ui.room; if (!u || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.nodeName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(A); return; } const t = chosen(u); if (!t || e.ctrlKey || e.metaKey) return;
  const by = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
  if (by) { e.preventDefault(); change(A, () => { t.x += by[0]; t.z += by[1]; }); } else if (e.key.toLowerCase() === 'r' && u.sel.type === 'thing') change(A, () => { t.turn = (t.turn + 1) % 4; }); else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); drop(A, u.sel); } else if (e.key === 'Escape') select(A, null);
}
const drop = (A, ref) => { const e = A.ui.room; e.sel = null; A.stage.select(null); change(A, (r) => { if (ref.type === 'thing') r.things = r.things.filter((t) => t.id !== ref.id); if (ref.type === 'mark') r.marks = r.marks.filter((t) => t.id !== ref.id); if (ref.type === 'door') r.doors.splice(ref.id, 1); }); };
/** Somewhere free near the middle, so new things don't land on top of each other. */
function gapFor(r, hw, hd) { let best = [0, 0], room = -Infinity; for (let i = 0; i < 90; i++) { const a = i * 2.4, k = Math.sqrt(i / 90), [x, z] = inside(r, Math.cos(a) * k * r.w * 0.42, Math.sin(a) * k * r.d * 0.42, hw, hd); const free = Math.min(60, ...r.things.filter((t) => t.kind !== 'rug').map((t) => { const [p, q] = half(t); return Math.max(Math.abs(x - t.x) - p - hw, Math.abs(z - t.z) - q - hd); }), ...r.marks.map((m) => Math.hypot(m.x - x, m.z - z) - 40)) - k * 20; if (free > room) { room = free; best = [x, z]; } } return best; }

const slider = (A, label, value, min, max, step, put) => h('label.slider', null, h('span', null, label), h('b', null, size(value)), h('input', { type: 'range', min, max, step, value: String(Math.round(value * 100) / 100), oninput: (x) => { const e = A.ui.room, first = !e.sliding; e.sliding = true; change(A, (r) => put(r, +x.target.value), { drag: true, keep: first }); A.draw(); }, onchange: () => { A.ui.room.sliding = false; change(A, () => {}, { keep: false }); } }));
const SHAPES = [[null, 'M4 4h16v16H4z', 'Four corners'], ['br', 'M4 4h8v8h8v8H4z', 'Back right corner missing'], ['bl', 'M12 4h8v16H4v-8h8z', 'Back left corner missing'], ['fr', 'M4 4h16v8h-8v8H4z', 'Front right corner missing'], ['fl', 'M4 4h16v16h-8v-8H4z', 'Front left corner missing']];
const shape = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', 34); s.setAttribute('height', 34); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const dots = (label, all, on, put) => h('div.dots', { role: 'group', 'aria-label': label }, Object.entries(all).map(([k, c]) => h('button', { type: 'button', 'aria-pressed': String(on === k), 'aria-label': k, title: k, style: { '--dot': hex(c) }, onclick: () => put(k) })));

const cantReach = (A) => A.stage.ground.missed.length > 0 && h('p.missed', null, 'Red stripes: it can\'t get in there. It needs a gap of about ', size(35), '. Check that everything is where it really stands.');

const PAGES = {
  size(A, r) {
    const c = r.cut, cutTo = (at) => change(A, (q) => { q.cut = at ? { at, w: c ? c.w : Math.round(q.w * 0.4 / STEP_BIG) * STEP_BIG, d: c ? c.d : Math.round(q.d * 0.4 / STEP_BIG) * STEP_BIG } : null; for (const t of q.things) [t.x, t.z] = inside(q, t.x, t.z, ...half(t)); });
    return [h('p', null, 'You\'re looking down at it from above. Make it about the right size: close is good enough.'),
      slider(A, 'Side to side', r.w, ROOM_MIN, 1200, STEP_BIG, (q, v) => resize(q, v, q.d)), slider(A, 'Top to bottom', r.d, ROOM_MIN, 1200, STEP_BIG, (q, v) => resize(q, q.w, v)),
      h('p.hint', null, 'No tape measure? Walk along the wall heel to toe. One shoe is about one foot (30 cm).'),
      h('h3', null, 'Shape'), h('div.shapes', { role: 'group', 'aria-label': 'Shape' }, SHAPES.map(([k, d, t]) => h('button', { type: 'button', title: t, 'aria-label': t, 'aria-pressed': String((c ? c.at : null) === k), onclick: () => cutTo(k) }, shape(d)))),
      c && [slider(A, 'Missing corner, side to side', c.w, 2 * STEP_BIG, r.w - 90, STEP_BIG, (q, v) => { q.cut.w = v; }), slider(A, 'Missing corner, top to bottom', c.d, 2 * STEP_BIG, r.d - 90, STEP_BIG, (q, v) => { q.cut.d = v; })],
      h('h3', null, 'Floor and walls'), h('div.quick', { role: 'group', 'aria-label': 'Floor' }, Object.entries(FLOORS).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(r.floor === k), onclick: () => change(A, (q) => { q.floor = k; }) }, t))), dots('Wall colour', PAINTS, r.paint, (k) => change(A, (q) => { q.paint = k; }))];
  },
  dock(A, r, b) {
    const other = A.s.rooms.find((x) => x.id !== r.id && x.dock && (!x.dock.robot || x.dock.robot === b.id));
    return [h('p', null, r.dock ? 'Drag the dock along the walls to where it really stands. The robot sits in front of it.' : 'No dock in this room: you\'ll carry the Roomba in.'),
      toggle('The dock is in this room', !!r.dock, (v) => change(A, (q) => { q.dock = v ? { x: q.w / 4, z: -q.d / 2, robot: A.s.robots.length > 1 ? b.id : null } : null; }), { note: other ? `It's in ${other.name} at the moment. Turning this on moves it here.` : null }),
      h('h3', null, 'Doors'), h('p', null, r.doors.length ? 'Drag each green arrow to where the door is. Open doorways count too.' : 'No doors yet. Add one, so roombi can remind you to shut it.'),
      h('ul.parts', null, r.doors.map((_, i) => h('li', { class: A.ui.room.sel && A.ui.room.sel.type === 'door' && A.ui.room.sel.id === i ? 'on' : '' }, h('button.name', { type: 'button', onclick: () => select(A, { type: 'door', id: i }) }, r.doors.length > 1 ? `Door ${i + 1}` : 'The door'), h('button.icon', { type: 'button', 'aria-label': 'Take it out', onclick: () => drop(A, { type: 'door', id: i }) }, icon('trash', 19))))),
      r.doors.length < 6 && btn('Add a door', () => { change(A, (q) => { const n = q.doors.length; q.doors.push([{ x: 0, z: q.d / 2 }, { x: q.w / 2, z: 0 }, { x: -q.w / 2, z: 0 }, { x: q.w / 3, z: q.d / 2 }, { x: q.w / 2, z: q.d / 3 }, { x: -q.w / 2, z: q.d / 3 }][n % 6]); }); select(A, { type: 'door', id: A.ui.room.draft.doors.length - 1 }); }, { icon: 'plus' })];
  },
  things(A, r) {
    const e = A.ui.room, t = e.sel && e.sel.type === 'thing' && chosen(e), k = t && KIND[t.kind];
    const add = (kind) => { const x = make(kind); [x.x, x.z] = kind === 'rug' ? [0, 0] : gapFor(r, x.w / 2, x.d / 2); change(A, (q) => { if (kind === 'rug') q.things.unshift(x); else q.things.push(x); }); select(A, { type: 'thing', id: x.id }); top(A); };
    return [t ? h('div.picked', { 'data-key': `p${t.id}` }, h('header', null, h('b', null, k.name), btn('Turn it', () => change(A, () => { t.turn = (t.turn + 1) % 4; }), { icon: 'turn' }), h('button.icon', { type: 'button', 'aria-label': 'Take it out', title: 'Take it out', onclick: () => drop(A, e.sel) }, icon('trash', 20))),
      slider(A, 'Wide', t.w, MIN, 400, STEP_SMALL, (q, v) => { const x = q.things.find((y) => y.id === t.id); x.w = v; }), slider(A, 'Deep', t.d, MIN, 400, STEP_SMALL, (q, v) => { const x = q.things.find((y) => y.id === t.id); x.d = v; }),
      k.under && toggle('It can drive underneath', !!t.under, (v) => change(A, () => { t.under = v || undefined; }), { note: `Is there a gap of at least ${size(10)}? Then yes.` }),
      t.kind !== 'stairs' && dots('Colour', TONES, t.tone, (c) => change(A, () => { t.tone = c; })), t.kind === 'rug' && t.tone && h('button.link', { type: 'button', onclick: () => change(A, () => { delete t.tone; }) }, 'Stripes again'),
      btn('Done with it', () => select(A, null), { icon: 'check' })) : h('p', null, 'Tap a thing to add it, then drag it to its place in the picture. The big things are enough.'),
    !t && cantReach(A),
    !t && h('div.kit', null, Object.entries(KIND).map(([kind, x]) => h('button', { type: 'button', onclick: () => add(kind) }, pic(A, { kind }, 132, 100), h('span', null, x.name))))];
  },
  clean(A, r) {
    const e = A.ui.room, m = e.sel && e.sel.type === 'mark' && chosen(e), add = (kind) => { const [x, z] = gapFor(r, 30, 30), id = make('box').id; change(A, (q) => { q.marks.push({ id, kind, x, z, ...(kind === 'keep' ? { r: 40 } : {}) }); }); select(A, { type: 'mark', id }); }, name = { spot: 'Dirty spot', keep: 'Keep out', stuck: 'It got stuck here' };
    return [h('div.marks', null,
      h('button.spot', { type: 'button', onclick: () => add('spot') }, icon('spot', 26), h('b', null, 'Mark a dirty spot'), h('span', null, 'Under the table, by the litter box. Clean it first, or on its own.')),
      h('button.keep', { type: 'button', onclick: () => add('keep') }, icon('x', 26), h('b', null, 'Mark a place to keep out of'), h('span', null, A.bot.features.position ? 'Cables, pet bowls, a wobbly vase. roombi reminds you to block it off first.' : 'Cables, pet bowls, a wobbly vase. The robot can\'t see the mark, so roombi reminds you to block it off first.'))),
    r.marks.length > 0 && h('p', null, 'Drag each one to its place in the picture.'), cantReach(A),
    h('ul.parts', null, r.marks.map((x) => h('li', { 'data-key': x.id, class: m && m.id === x.id ? 'on' : '' }, h('i', { class: x.kind }), h('button.name', { type: 'button', onclick: () => select(A, { type: 'mark', id: x.id }) }, name[x.kind], x.kind === 'stuck' && h('small', null, `${x.why ? `${x.why}. ` : ''}${x.times > 1 ? `${x.times} times.` : ''}`)), h('button.icon', { type: 'button', 'aria-label': 'Take it out', onclick: () => drop(A, { type: 'mark', id: x.id }) }, icon(x.kind === 'stuck' ? 'check' : 'trash', 19))))),
    m && m.kind === 'keep' && slider(A, 'How big', m.r * 2, 2 * MIN, 300, 2 * STEP_SMALL, (q, v) => { q.marks.find((y) => y.id === m.id).r = v / 2; }),
    !r.marks.length && h('p.hint', null, 'Nothing special? Then you\'re done: it cleans the whole room.')];
  },
};

function editor(A, b) {
  const e = A.ui.room, r = e.draft, i = STEPS.findIndex(([k]) => k === e.step), go = (k) => { e.step = k; if (e.sel) { e.sel = null; A.stage.select(null); } top(A); };
  return [h('div.drawhead', null, h('input.progname', { type: 'text', value: r.name, maxlength: 30, 'aria-label': 'Name of the room', oninput: (x) => { r.name = x.target.value; save(A); } }), h('button.link', { type: 'button', disabled: !e.undo.length, onclick: () => undo(A) }, 'Undo')),
    h('ol.drawsteps', null, STEPS.map(([k, t], n) => h('li', null, h('button', { type: 'button', 'aria-current': n === i ? 'step' : undefined, class: n < i ? 'past' : '', onclick: () => go(k) }, t)))),
    h('div.drawpage', { 'data-key': e.step }, PAGES[e.step](A, r, b)),
    h('div.row.drawend', null, i < STEPS.length - 1 ? btn('Next', () => go(STEPS[i + 1][0]), { kind: 'main' }) : btn('Done', () => finish(A), { kind: 'main', icon: 'check' }), i < STEPS.length - 1 && btn('Done', () => finish(A)), btn(A.ui.sure === r.id ? 'Really delete it?' : 'Delete the room', async () => { if (A.ui.sure !== r.id) { A.set({ sure: r.id }); return; } clearTimeout(e.timer); if (!await A.do('deleteRoom', { id: r.id })) return; A.ui.room = null; A.ui.roomId = null; A.ui.sure = null; A.stage.edit(null); A.look('room'); top(A); }, { kind: 'quiet', icon: 'trash' }))];
}
