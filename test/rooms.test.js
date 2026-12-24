'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const R = require('../src/rooms');
const P = require('../src/programs');
const { Store } = require('../src/store');
const { Hub } = require('../src/hub');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'web', f)).href);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function soon(f, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (f()) return true; await wait(20); } return !!f(); }
const dice = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

test('the page and the computer know the same furniture, colours and floors', async () => {
  const W = await load('plan.js');
  assert.deepEqual(Object.keys(W.KIND), Object.keys(R.KIND)); for (const [k, v] of Object.entries(W.KIND)) assert.equal(v.pass, R.KIND[k][1], k);
  assert.deepEqual(Object.keys(W.TONES), R.TONES); assert.deepEqual(Object.keys(W.PAINTS), R.PAINTS); assert.deepEqual(Object.keys(W.FLOORS), R.FLOORS);
  for (const k of Object.keys(W.START)) { const r = R.tidy(W.startRoom(k, true)); assert.ok(r.things.length === W.START[k][3]({ w: 400, d: 300 }).length && r.dock && r.minutes >= 10, k); }
});

test('a room that makes no sense is tidied up', () => {
  const r = R.tidy({ id: '../x', name: '  Den\u0007  ', w: 1e9, d: 'x', cut: { at: 'zz', w: -5, d: 1e6 }, floor: 'lava', paint: '__proto__', dock: { x: NaN, z: 9e9 }, doors: Array(50).fill({ x: 1, z: 1 }), things: [{ kind: 'constructor' }, { kind: 'sofa', x: -9e9, z: null, turn: 77, w: -1, d: 1e9, tone: 'nope' }, null, 'sofa'], marks: [{ kind: 'bomb', x: 5, z: 5 }, { kind: 'keep', r: 1e9 }] });
  assert.match(r.id, /^[a-f0-9]{10}$/); assert.equal(r.name, 'Den'); assert.deepEqual([r.w, r.d, r.floor, r.paint, r.doors.length, r.things.length], [1500, 350, 'wood', 'lilac', 6, 1]);
  assert.deepEqual([r.things[0].x, r.things[0].turn, r.things[0].w, r.things[0].tone], [-750, 3, 10, 'iris']); assert.deepEqual(r.marks.map((m) => [m.kind, m.r]), [['spot', undefined], ['keep', 150]]); assert.ok(r.cut.d <= r.d - 90);
  assert.throws(() => P.tidy({}), /at least one step/);
});

test('every shape of room has its walls facing indoors, and doors and docks stick to them', async () => {
  const { walls, onWall, startRoom, settle } = await load('plan.js'), { Ground } = await load('drive.js');
  for (const at of [null, 'bl', 'br', 'fl', 'fr']) {
    const r = startRoom('other', true); r.cut = at && { at, w: 130, d: 110 }; settle(r); const g = new Ground(r);
    for (const w of walls(r)) { const x = (w.a[0] + w.b[0]) / 2, z = (w.a[1] + w.b[1]) / 2; assert.ok(!g.hits((x + w.n[0] * 20) / 10, (z + w.n[1] * 20) / 10, 0.1) || (r.dock && Math.hypot(r.dock.x - x, r.dock.z - z) < 40), `${at}: indoors`); assert.ok(g.hits((x - w.n[0] * 5) / 10, (z - w.n[1] * 5) / 10, 0), `${at}: outdoors`); }
    for (const p of [...r.doors, r.dock]) assert.ok(onWall(r, p.x, p.z).far < 0.01, `${at}: on a wall`);
    assert.ok(!g.hits(g.home.x + Math.sin(g.dock.a) * 1.5, g.home.z + Math.cos(g.dock.a) * 1.5, 1.7), `${at}: the robot can get out`);
  }
});

test('furniture stays indoors, follows its wall, and turns its back to the wall you push it against', async () => {
  const { startRoom, resize, half, slide, make } = await load('plan.js'), rnd = dice(11);
  const r = startRoom('living', true), sofa = r.things.find((t) => t.kind === 'sofa');
  for (let i = 0; i < 60; i++) { resize(r, 200 + rnd() * 700, 200 + rnd() * 600); for (const t of r.things) { const [w, d] = half(t); assert.ok(Math.abs(t.x) + w <= Math.max(r.w / 2, w) + 0.01 && Math.abs(t.z) + d <= Math.max(r.d / 2, d) + 0.01, t.kind); } }
  resize(r, 500, 400); assert.ok(Math.abs(sofa.z - sofa.d / 2 + 200) < 0.01, 'the sofa is still against the back wall');
  slide(r, sofa, -260, 30); assert.equal(sofa.turn, 1); assert.ok(Math.abs(sofa.x - sofa.d / 2 + 250) < 0.01); slide(r, sofa, 300, 0); assert.equal(sofa.turn, 3); slide(r, sofa, 0, 300); assert.equal(sofa.turn, 2); slide(r, sofa, 0, 0); assert.equal(sofa.turn, 2);
  const table = make('table'); slide(r, table, -400, 0); assert.equal(table.turn, 0, 'a table has no back');
});

test('the pretend 675 stays on the floor, gets nearly everywhere in the time roombi gives it, and finds its way home', async () => {
  const { startRoom, START, settle, resize } = await load('plan.js'), { Ground, Drive, covered, RADIUS } = await load('drive.js'), list = [];
  for (const k of Object.keys(START)) list.push([k, startRoom(k, true)]);
  const L = startRoom('living', true); L.cut = { at: 'bl', w: 150, d: 120 }; settle(L); list.push(['L-shaped', L], ['big', resize(startRoom('living', true), 760, 610)]);
  for (const [name, room] of list) {
    const { area, minutes } = R.tidy(room), g = new Ground(room), D = new Drive(g, dice(77)), dt = 1 / 15, seen = new Set(), B = 1.1; D.leave = 1.1;
    const can = []; for (let k = 0; k < g.free.length; k++) { const [x, z] = g.mid(k); if (g.hits(x, z, 0.1)) continue; for (let q = 0; q < g.free.length; q++) if (g.part[q] === g.main) { const [a, b] = g.mid(q); if ((a - x) ** 2 + (b - z) ** 2 <= B * B) { can.push(k); break; } } }
    for (let i = 0; i < minutes * 60 / dt; i++) { D.wander(dt); if (D.leave <= 0) assert.ok(!g.hits(D.x, D.z, RADIUS - 0.35), `${name}: in the furniture at ${D.x.toFixed(1)}, ${D.z.toFixed(1)}`); const c = g.at(D.x, D.z); for (const o of [-1, 0, 1]) for (const p of [-g.nx, 0, g.nx]) { const k = c + o + p; if (k >= 0 && k < g.free.length) { const [x, z] = g.mid(k); if ((x - D.x) ** 2 + (z - D.z) ** 2 <= B * B) seen.add(k); } } }
    const got = can.filter((k) => seen.has(k)).length / can.length; assert.ok(got > 0.9, `${name}: ${Math.round(got * 100)}% in ${minutes} min`); assert.ok(Math.abs(got - covered(minutes, area)) < 0.12, `${name}: says ${covered(minutes, area).toFixed(2)}, was ${got.toFixed(2)}`);
    D.plan = null; let s = 0; for (; s < 180 && !D.atHome; s += dt) D.goHome(dt, true); assert.ok(D.atHome, `${name}: got home`);
  }
});

test('places in words, and things to do first', () => {
  const r = R.tidy({ name: 'Living room', w: 400, d: 400, doors: [{ x: 0, z: 200 }, { x: 200, z: 0 }], things: [{ kind: 'sofa', x: 0, z: -155, w: 200, d: 90 }, { kind: 'table', x: -100, z: 90, w: 120, d: 80 }, { kind: 'rug', x: 100, z: 60, w: 100, d: 100 }], marks: [{ kind: 'keep', x: 10, z: -90, r: 30 }] });
  assert.deepEqual([[0, -100], [-100, 90], [100, 60], [0, 180], [185, -190], [30, -10]].map(([x, z]) => R.where(r, x, z)), ['by the sofa', 'under the table', 'on the rug', 'by the door', 'by the wall', 'in the middle of the room']);
  assert.deepEqual(R.todo(r).map((x) => x.split(/[,.]/)[0]), ['Shut the 2 doors', 'Block off the place by the sofa it should keep out of', 'Pick up cables']);
  assert.deepEqual(['Living room', 'My room', 'Mia\'s room', 'Kitchen', 'The den', 'Studio 2'].map(R.call), ['the living room', 'your room', 'Mia\'s room', 'the kitchen', 'the den', 'Studio 2']);
  const a = R.stuckAt(R.tidy(r), 50, 150, 'The big brushes are jammed'), b = R.stuckAt(a, 70, 140, null); assert.deepEqual(b.marks.filter((m) => m.kind === 'stuck').map((m) => [m.times, m.why]), [[2, 'The big brushes are jammed']]); assert.match(R.todo(b).join(), /got stuck there twice \(the big brushes are jammed\)/);
});

test('cleaning a room: with the dock in it, by hand, and just the spots', () => {
  const r = R.tidy({ id: 'r1', name: 'Kitchen', w: 400, d: 300, dock: { x: 0, z: -150 }, doors: [{ x: 0, z: 150 }], marks: [{ id: 'm1', kind: 'spot', x: 100, z: 50 }, { id: 'm2', kind: 'spot', x: -100, z: 50 }] }), kinds = (o, q = r) => P.tidy(R.program(q, o)).steps.map((s) => s.type).join(' ');
  assert.equal(kinds({}), 'ask clean home'); assert.equal(kinds({ what: 'spots' }), 'ask ask spot ask spot home'); assert.equal(kinds({ what: 'both' }), 'ask ask spot ask spot ask clean home'); assert.equal(kinds({ alone: true, what: 'both' }), 'clean home');
  const far = R.tidy({ ...r, dock: null }); assert.equal(kinds({}, far), 'ask clean beep ask'); assert.match(R.program(far).steps[0].text, /^Carry the Roomba into the kitchen/);
  const p = P.tidy(R.program(r, { what: 'both' })); assert.equal(p.room, 'r1'); assert.equal(p.steps[0].list.length, 2); assert.equal(p.steps[1].mark, 'm1'); assert.equal(p.steps[2].mark, 'm1'); assert.equal(p.steps.find((s) => s.type === 'clean').minutes, r.minutes);
  assert.throws(() => R.program(R.tidy({ ...r, marks: [] }), { what: 'spots' }), /Mark a dirty spot/);
});

test('from the app: draw, clean, get stuck, and see what it noticed', async () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'roombi-test-'))), hub = new Hub(store, { minute: 100, where: () => ({ kind: 'home' }) });
  try {
    await hub.do('pretend'); hub.toy.speed = 600; await soon(() => hub.bot().now.battery !== null); const bot = hub.bot(), me = () => hub.snapshot().robots[0];
    const live = await hub.do('saveRoom', { room: { name: 'Living room', w: 400, d: 350, dock: { x: 0, z: -175 } } }), bed = await hub.do('saveRoom', { room: { name: 'Bedroom', w: 300, d: 300 } });
    assert.equal(me().where, live.id, 'it lives in the room with the dock');
    await hub.do('cleanRoom', { id: bed.id, minutes: 5 }); assert.equal(me().where, bed.id, 'the picture follows it into the bedroom'); assert.match(hub.snapshot().run.ask, /Carry the Roomba into the bedroom/); assert.equal(hub.snapshot().run.list.length, 1);
    await hub.do('answer'); assert.ok(await soon(() => bot.now.doing === 'cleaning')); await hub.do('trouble', { kind: 'brushes' }); assert.ok(await soon(() => bot.now.doing === 'stuck')); await hub.do('stuckAt', { id: bed.id, x: 40, z: 60 }); assert.match(hub.room(bed.id).marks[0].why, /brush/i);
    await hub.do('resume'); assert.ok(await soon(() => /bedroom is done/.test((hub.snapshot().run || {}).ask))); hub.toy.mission({ phase: 'charge', cycle: 'none' }); await soon(() => bot.now.docked); await hub.do('answer'); assert.ok(await soon(() => !hub.runner)); hub._changed(); assert.ok(await soon(() => me().where === live.id), 'back on its dock, back in the living room');
    await hub.do('clean'); assert.ok(await soon(() => bot.now.minutes >= 6)); await hub.do('home'); assert.ok(await soon(() => bot.now.docked)); assert.ok(await soon(() => { const h = store.get('history').at(-1); return h.room === live.id && h.saw && h.saw.bumps > 0; }), 'bumps are counted for that one clean');
    await hub.do('roomProgram', { id: live.id }); const p = hub.snapshot().programs.find((x) => x.room === live.id); assert.deepEqual(p.steps.map((s) => s.type), ['clean', 'home']); await hub.do('saveSchedule', { schedule: { program: p.id, robot: bot.id, days: [1], time: '10:00' } });
    await hub.do('saveRoom', { room: { ...bed, dock: { x: 0, z: -150 } } }); assert.equal(hub.room(live.id).dock, null, 'a dock is only ever in one room'); assert.equal(me().where, bed.id);
    await hub.do('deleteRoom', { id: live.id }); assert.ok(!hub.snapshot().programs.some((x) => x.room === live.id) && !hub.snapshot().schedules.length); await assert.rejects(hub.do('cleanRoom', { id: live.id }), /room is gone/);
    for (let i = 0; i < 19; i++) await hub.do('saveRoom', { room: { name: `Room ${i}`, w: 900, d: 900, things: Array(40).fill({ kind: 'wardrobe', x: -123.4, z: -234.5, w: 123.4, d: 56.7, turn: 3, tone: 'coral' }), marks: Array(30).fill({ kind: 'keep', x: -111.1, z: -222.2, r: 45 }) } });
    await assert.rejects(hub.do('saveRoom', { room: { name: 'One more', w: 300, d: 300 } }), /a lot of rooms/); const size = JSON.stringify(hub.snapshot()).length * 4 / 3; assert.ok(size < 260000, `a house full of rooms still fits through the relay (${Math.round(size / 1000)} KB)`);
  } finally { hub.close(); }
});

test('a robot that knows where it is draws its own floor', async () => {
  const s = new R.Seen(); s.add(0, 0, 1000); s.add(200, 0, 4000); assert.ok(s.cells.has('5,0'), 'fills in the way between two reports'); const n = s.cells.size; s.add(200, 900, 5000); assert.ok(s.cells.size < n + 12 && !s.cells.has('10,20'), 'but not when it was carried'); assert.equal(s.add(200, 900, 6000), false);
  const hub = new Hub(new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'roombi-test-'))), { minute: 100, where: () => ({ kind: 'home' }) });
  try { await hub.do('pretend'); hub.toy.speed = 60; await soon(() => hub.bot().now.battery !== null); assert.equal(await hub.do('floor'), ''); hub.toy.tell({ cap: { pose: 1 } }); await hub.do('clean'); assert.ok(await soon(() => hub.snapshot().robots[0].floor > 20, 9000)); assert.match(await hub.do('floor'), /^-?\d+,-?\d+( -?\d+,-?\d+)+$/); await hub.do('stop'); await hub.do('forgetFloor'); assert.equal(hub.snapshot().robots[0].floor, 0); } finally { hub.close(); }
});
