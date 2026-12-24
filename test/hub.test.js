'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { Store } = require('../src/store');
const { Accounts, keys, lock, unlock, mac, sha, xor } = require('../src/accounts');
const { Hub } = require('../src/hub');
const { Server, goodHost } = require('../src/server');
const { Remote } = require('../src/remote');
const { Robot } = require('../src/robot');
const { PretendRobot, PretendLink } = require('../src/pretend');
const P = require('../src/programs');
const S = require('../src/schedule');
const C = require('../src/care');
const { newer } = require('../src/cli');
const { FakeRobot } = require('./fake-robot');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'roombi-test-'));
async function soon(test_, ms = 5000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await test_(); if (v) return v; await wait(25); } return test_(); }

// one pretend minute = 60 ms for the runner, and 1000× speed for the robot
const MIN = 60;
function pretend(state, opts = {}) { const toy = new PretendRobot({ speed: 1000, tick: 20, state, ...opts }); const bot = new Robot({ id: 'T', pretend: true }, { link: () => new PretendLink(toy), search: async () => [] }); bot.start(); return { toy, bot, end: () => { bot.stop(); toy.end(); } }; }
async function runs(program, { state, during, opts } = {}) { const x = pretend(state, opts); await soon(() => x.bot.now.battery !== null); const r = new P.Runner(x.bot, P.tidy(program), { minute: MIN }); const told = []; r.on('tell', (...a) => told.push(a)); const p = r.run(); if (during) await during(r, x); const end = await p; await wait(60); x.end(); return { end, told, log: x.toy.log.filter(([t]) => t === 'cmd').map(([, m]) => m.command), r }; }

test('a quick tidy: clean for some minutes, then home', async () => {
  const { end, log, told } = await runs({ name: 'Q', steps: [{ type: 'clean', until: 'minutes', minutes: 5 }, { type: 'home' }] });
  assert.equal(end.state, 'done'); assert.deepEqual(log, ['start', 'pause', 'dock']); assert.ok(end.cleaned >= 4.5 && end.cleaned < 12, `cleaned ${end.cleaned}`); assert.match(told.at(-1)[0], /finished/);
});
test('stops in the room when nothing sends it home', async () => { const { log } = await runs({ steps: [{ type: 'clean', until: 'minutes', minutes: 2 }, { type: 'beep', times: 1 }] }); assert.deepEqual(log, ['start', 'stop', 'find']); });
test('waits for a person, then carries on', async () => {
  const { end, log } = await runs({ steps: [{ type: 'ask', text: 'Shut the door' }, { type: 'clean', until: 'minutes', minutes: 1 }, { type: 'home' }] }, { during: async (r) => { await soon(() => r.now.ask); assert.equal(r.now.ask, 'Shut the door'); r.answer(); } });
  assert.equal(end.state, 'done'); assert.equal(log[0], 'start');
});
test('stuck: beeps, tells you, and carries on once it\'s free', async () => {
  const { end, told, log } = await runs({ steps: [{ type: 'clean', until: 'minutes', minutes: 6 }, { type: 'home' }], rules: { stuck: 'help' } }, { during: async (r, x) => { await soon(() => x.bot.now.moving); x.toy.trouble('brushes'); await soon(() => r.now.trouble); assert.equal(r.now.trouble.part, 'brushes'); await wait(60); x.bot.resume(); } });
  assert.equal(end.state, 'done'); assert.ok(log.includes('find')); assert.ok(told.some(([t, , urgent]) => /hand/.test(t) && urgent));
});
test('stuck: has another go first when asked to', async () => { const { end, told } = await runs({ steps: [{ type: 'clean', until: 'minutes', minutes: 4 }, { type: 'home' }], rules: { stuck: 'retry' } }, { during: async (r, x) => { await soon(() => x.bot.now.moving); x.toy.trouble('wheel'); } }); assert.equal(end.state, 'done'); assert.ok(!told.some(([t]) => /hand/.test(t))); });
test('a full bin sends it home and waits for you', async () => {
  const { end, log } = await runs({ steps: [{ type: 'clean', until: 'minutes', minutes: 6 }, { type: 'home' }], rules: { bin: 'home' } }, { state: { cap: { binFullDetect: 1 } }, during: async (r, x) => { await soon(() => x.bot.now.moving); x.toy.trouble('bin'); await soon(() => r.now.ask); assert.match(r.now.ask, /bin/i); assert.ok(x.bot.now.docked); x.toy.trouble('bin'); r.answer(); } });
  assert.equal(end.state, 'done'); assert.equal(log.filter((c) => c === 'start').length, 2);
});
test('battery runs out: charges, then does the rest', async () => { const { end, log } = await runs({ steps: [{ type: 'clean', until: 'minutes', minutes: 60 }, { type: 'home' }], rules: { low: 'finish' } }, { state: { batPct: 20 }, opts: { speed: 6000 } }); assert.equal(end.state, 'done'); assert.ok(log.filter((c) => c === 'start').length >= 2); });
test('no spot over Wi-Fi: asks you to press the button, and remembers', async () => { const x = pretend({}, { spot: false }); await soon(() => x.bot.now.battery !== null); const until = x.bot.until.bind(x.bot); x.bot.until = (t, ms, s) => until(t, Math.min(ms, 100), s); assert.equal(await x.bot.spot(), false); assert.equal(x.bot.cfg.spot, false); x.end(); });
test('stopping a program stops it now', async () => { const { end } = await runs({ steps: [{ type: 'wait', minutes: 500 }] }, { during: async (r) => { await wait(30); r.stop(); } }); assert.equal(end.state, 'stopped'); });
test('skips settings a model doesn\'t have', async () => { const { end } = await runs({ steps: [{ type: 'set', key: 'power', value: 'high' }, { type: 'empty' }] }); assert.equal(end.state, 'done'); });
test('programs from a page are checked', () => {
  assert.throws(() => P.tidy({ steps: [] }), /at least one/); assert.throws(() => P.tidy({ steps: [{ type: 'constructor' }, { type: '__proto__' }, null] }), /at least one/);
  const p = P.tidy({ id: '../../x', name: ' <b>hi</b>\n', repeat: 99, color: 'nope', steps: [{ type: 'clean', until: 'minutes', minutes: 1e9 }, { type: 'until', time: '99:99' }, { type: 'set', key: 'constructor', value: 1 }], rules: { stuck: 'explode' } });
  assert.match(p.id, /^[a-f0-9]{12}$/); assert.equal(p.repeat, 5); assert.equal(p.steps[0].minutes, 180); assert.equal(p.steps[1].time, '15:00'); assert.equal(p.steps[2].key, 'passes'); assert.equal(p.rules.stuck, 'help');
  assert.equal(P.STARTERS().length, 5);
});

test('timetables: right day, right minute, once, a bit late is fine', () => {
  const s = S.tidy({ program: 'quick', robot: 'T', days: [3, 3, 9], time: '14:30' }); assert.deepEqual(s.days, [3]);
  const at = (h, m, d = 23) => new Date(2026, 11, d, h, m); // a Wednesday
  assert.equal(S.due([s], {}, at(14, 29)).length, 0); const [hit] = S.due([s], {}, at(14, 30)); assert.ok(hit); assert.equal(S.due([s], {}, at(14, 45)).length, 1); assert.equal(S.due([s], {}, at(14, 46)).length, 0); assert.equal(S.due([s], { [s.id]: hit.mark }, at(14, 31)).length, 0); assert.equal(S.due([s], {}, at(14, 30, 24)).length, 0);
  assert.equal(S.next([s], at(14, 31)).at.getDate(), 30); assert.throws(() => S.tidy({ days: [], time: '10:00' }), /day/); assert.throws(() => S.tidy({ days: [1], time: '9' }), /time/);
});
test('care: days only count if it has been cleaning; pets halve it', () => {
  const now = Date.now(), day = 86400000, get = (n, o, id) => C.look({ since: now - 8 * day, ...n }, { now, ...o }).find((p) => p.id === id);
  assert.equal(get({}, { lastJob: 0 }, 'filter').due, 'ok'); assert.equal(get({}, { lastJob: now - day }, 'filter').due, 'now'); assert.equal(get({ since: now - 4 * day }, { lastJob: now }, 'filter').due, 'ok'); assert.equal(get({ since: now - 4 * day, pets: true }, { lastJob: now }, 'filter').due, 'now'); assert.equal(get({}, { jobs: 2, lastJob: now }, 'bin').due, 'now'); assert.equal(get({ bin: { at: now, jobs: 2 } }, { jobs: 2, lastJob: now }, 'bin').due, 'ok');
});
test('versions compare as numbers', () => { assert.ok(newer('1.10.0', '1.9.9')); assert.ok(!newer('1.0.0', '1.0.0')); assert.ok(!newer(undefined, '1.0.0')); });
test('memory survives a file cut short', () => { const dir = tmp(); const s = new Store(dir); s.set('a', { n: 1 }); s.set('a', { n: 2 }); fs.writeFileSync(s.file('a'), '{"n":'); assert.deepEqual(new Store(dir).get('a', null), { n: 1 }); if (process.platform !== 'win32') assert.equal(fs.statSync(s.file('a') + '.bak').mode & 0o77, 0); });

// ── accounts and the app server ──
const salt = 'ab'.repeat(16);
const signUp = (password, name = 'dhruv') => { const k = keys(password, salt, 10); return { name, salt, auth: k.auth.toString('hex'), box: k.box.toString('hex') }; };
const prove = (password, c) => { const { auth } = keys(password, c.salt, 10); return xor(auth, mac(sha(auth), Buffer.from(c.nonce, 'hex'))).toString('hex'); };
async function app(fn, { port } = {}) {
  const dir = tmp(), store = new Store(dir), accounts = new Accounts(store), hub = new Hub(store, { accounts, minute: MIN, port });
  const server = new Server(hub, accounts, { port: 0 }); await server.listen();
  const call = (p, body, headers = {}, method = body ? 'POST' : 'GET') => new Promise((resolve, reject) => { const req = http.request({ host: '127.0.0.1', port: server.port, path: p, method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => { let j; try { j = JSON.parse(s); } catch { j = s; } resolve({ status: res.statusCode, body: j, cookie: (res.headers['set-cookie'] || [''])[0].split(';')[0], headers: res.headers }); }); }); req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined); });
  try { await fn({ dir, store, accounts, hub, server, call }); } finally { server.close(); hub.close(); }
}

test('make an account, sign out, sign in again; the password never travels', () => app(async ({ call, store, accounts }) => {
  assert.equal((await call('/api/hello')).body.state, 'new');
  const up = await call('/api/signup', signUp('correct horse')); assert.equal(up.status, 200); assert.match(up.cookie, /^roombi=[0-9a-f]{64}$/); assert.match(up.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.equal((await call('/api/hello', null, { cookie: up.cookie })).body.state, 'in');
  assert.notEqual((await call('/api/signup', signUp('x', 'other'))).status, 200);
  const c = (await call('/api/challenge', { name: 'Dhruv' })).body; assert.equal(c.salt, salt);
  const okay = await call('/api/signin', { nonce: c.nonce, proof: prove('correct horse', c), device: 'Phone <script>' }); assert.equal(okay.status, 200);
  assert.equal((await call('/api/signin', { nonce: c.nonce, proof: prove('correct horse', c) })).status, 401); // each question works once
  const c2 = (await call('/api/challenge', { name: 'dhruv' })).body; assert.equal((await call('/api/signin', { nonce: c2.nonce, proof: prove('wrong', c2) })).status, 401);
  assert.equal((await call('/api/challenge', { name: 'nobody' })).body.salt, (await call('/api/challenge', { name: 'nobody' })).body.salt); // doesn't give away who exists
  const saved = fs.readFileSync(store.file('account'), 'utf8'); assert.ok(!saved.includes('correct horse')); assert.ok(!saved.includes(signUp('correct horse').auth)); assert.ok(!saved.includes('<script>')); assert.ok(!saved.includes(up.cookie.slice(7)));
  await call('/api/signout', {}, { cookie: okay.cookie }); assert.equal((await call('/api/snapshot', {}, { cookie: okay.cookie })).status, 401); assert.equal(accounts.list().length, 1);
}));
test('guessing passwords gets you locked out', () => app(async ({ call }) => { await call('/api/signup', signUp('pw')); let last; for (let i = 0; i < 9; i++) { const c = (await call('/api/challenge', { name: 'dhruv' })); if (c.status !== 200) { last = c.status; break; } last = (await call('/api/signin', { nonce: c.body.nonce, proof: 'ab'.repeat(32) })).status; } assert.equal(last, 429); }));
test('other websites and strangers are turned away', () => app(async ({ call, server }) => {
  const { cookie } = await call('/api/signup', signUp('pw'));
  assert.equal((await call('/api/do', { do: 'pretend' })).status, 401);
  assert.equal((await call('/api/do', { do: 'pretend' }, { cookie, origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('/api/do', { do: 'pretend' }, { cookie, host: 'evil.example' })).status, 421);
  assert.equal((await call('/api/do', { do: 'pretend' }, { cookie, 'content-type': 'text/plain' })).status, 415);
  assert.equal((await call('/api/do', { do: 'pretend' }, { cookie, origin: `http://127.0.0.1:${server.port}` })).status, 200);
  for (const p of ['/../package.json', '/%2e%2e/src/hub.js', '/..%5csrc%5chub.js', '/%', '/nothing.js', '/api/nothing']) assert.equal((await call(p)).status, 404, p);
  assert.ok(goodHost('192.168.1.5:7675')); assert.ok(goodHost('localhost')); assert.ok(!goodHost('roombi.evil.com'));
}));
test('scan the code once and you\'re in', () => app(async ({ call, accounts }) => { await call('/api/signup', signUp('pw')); const p = accounts.pass(); const r = await call('/api/pass', { pass: p, device: 'iPhone' }); assert.equal(r.status, 200); assert.equal((await call('/api/pass', { pass: p })).status, 401); assert.equal((await call('/api/snapshot', {}, { cookie: r.cookie })).status, 200); }));

test('set up a robot from nothing, clean, and find it in the history', async () => {
  const f = await new FakeRobot({ speed: 300, tick: 50 }).start();
  try {
    await app(async ({ call, hub, store, dir }) => {
      const { cookie } = await call('/api/signup', signUp('pw')), act = async (d, w) => { const r = await call('/api/do', { do: d, with: w }, { cookie }); assert.equal(r.status, 200, `${d}: ${JSON.stringify(r.body)}`); return r.body.result; };
      const { find } = require('../src/find'); hub._find = (o) => find({ ...o, ip: '127.0.0.1', listen: 0, port: f.udpPort });
      const [hit] = await act('find'); assert.equal(hit.model.name, 'Roomba 675');
      await act('pair', { blid: hit.blid }); await wait(60); assert.equal(hub.snapshot().setup.pairing.state, 'waiting');
      f.pairing = true; assert.ok(await soon(() => hub.snapshot().setup.pairing.state === 'done', 8000)); f.pairing = false;
      assert.ok(await soon(() => hub.bot().online)); await wait(100);
      const snap = JSON.stringify((await call('/api/snapshot', {}, { cookie })).body); assert.ok(!snap.includes(f.password)); assert.ok(!snap.includes(hub.accounts.me.box));
      await act('runProgram', { id: 'quick' }); await assert.rejects(() => hub.do('runProgram', { id: 'deep' }), /still running/);
      assert.ok(await soon(() => hub.lastRun && hub.lastRun.state === 'done', 15000)); const h = hub.snapshot().history; assert.equal(h.length, 1); assert.equal(h[0].by, 'Quick tidy'); assert.ok(h[0].home);
      await act('rename', { name: 'Dusty' }); await wait(80); assert.equal(f.brain.state.name, 'Dusty');
      await act('saveSchedule', { schedule: { program: 'quick', robot: hit.blid, days: [1], time: '09:00' } }); assert.ok(hub.snapshot().next);
      hub._saveRobots(); assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'robots.json'))).at(0).password, f.password); assert.equal(store.get('schedules', []).length, 1);
      await act('forget', { robot: hit.blid }); assert.equal(hub.snapshot().robots.length, 0); assert.equal(hub.snapshot().schedules.length, 0);
    }, { port: f.port });
  } finally { f.stop(); }
});
test('a timetable starts its program', () => app(async ({ hub }) => { await hub.do('pretend', {}, { local: true }); await soon(() => hub.bot().now.battery !== null); const n = new Date(); await hub.do('saveSchedule', { schedule: { program: 'quick', robot: 'PRETEND675', days: [n.getDay()], time: `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}` } }); hub._tick(); assert.equal(hub.runner.now.by, 'timetable'); hub.runner.stop(); await wait(30); hub._tick(); assert.equal(hub.runner, null); }));
test('learns rooms from iRobot\'s app', () => app(async ({ hub }) => { await hub.do('pretend', {}, { local: true }); const b = hub.bot(); b._hear(JSON.stringify({ state: { reported: { lastCommand: { command: 'start', pmap_id: 'M', user_pmapv_id: 'V1', regions: [{ region_id: '7', type: 'rid' }] } } } })); await hub.do('nameRoom', { id: 'M:7', name: 'Kitchen' }); assert.deepEqual(hub.snapshot().robots[0].rooms, [{ id: 'M:7', name: 'Kitchen' }]); }));
test('things with passwords only work on this computer', () => app(async ({ hub }) => { for (const d of ['cloud', 'wifiJoin', 'phone', 'qr']) await assert.rejects(hub.do(d, {}, { local: false }), /only works on the computer/); await assert.rejects(hub.do('toString', {}, { local: true }), /doesn't know/); }));

// ── control from anywhere, with the real Python relay ──
test('control from anywhere: locked end to end', { timeout: 60000 }, async (t) => {
  const py = await new Promise((r) => { const c = spawn(process.platform === 'win32' ? 'python' : 'python3', ['--version']); c.on('error', () => r(null)); c.on('exit', (x) => r(x === 0 ? (process.platform === 'win32' ? 'python' : 'python3') : null)); });
  if (!py) return t.skip('no Python here');
  const data = tmp(), port = 20000 + crypto.randomInt(20000);
  const relay = spawn(py, [path.join(__dirname, '..', 'server', 'roombi_relay.py'), '--port', String(port), '--data', data], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => relay.stdout.once('data', r));
  const url = `http://127.0.0.1:${port}`, post = async (p, b) => { const r = await fetch(`${url}/api/${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
  try {
    await app(async ({ hub, accounts, call }) => {
      const remote = new Remote(hub, accounts, { fast: 60, slow: 120 });
      await call('/api/signup', signUp('secret words')); await hub.do('pretend', {}, { local: true }); await soon(() => hub.bot().now.battery !== null);
      await hub.do('anywhere', { on: true, relay: url }, { local: true });
      assert.ok(await soon(() => hub.extra.anywhere.ok), hub.extra.anywhere.why);
      const c = (await post('challenge', { name: 'dhruv' })).body; assert.equal(c.salt, salt);
      assert.equal((await post('signin', { nonce: c.nonce, proof: prove('nope', c) })).status, 401);
      const c2 = (await post('challenge', { name: 'dhruv' })).body, inn = await post('signin', { nonce: c2.nonce, proof: prove('secret words', c2), device: 'Phone' }); assert.equal(inn.status, 200);
      const { token } = inn.body, box = keys('secret words', salt, 10).box;
      const seen = await soon(async () => { const l = (await post('look', { token, since: -1 })).body; return l.state && l; }); const s = unlock(box, 'state', seen.state); assert.equal(s.s.robots[0].name, 'Biscuit');
      const ask = async (d, w, o = {}) => { const id = crypto.randomBytes(8).toString('hex'); const m = lock(o.box || box, 'ask', { id, at: Date.now() + (o.skew || 0), do: d, with: w }); assert.equal((await post('ask', { token, id, m })).status, 200); const rep = await soon(async () => (await post('look', { token, since: 1e9, waiting: [id] })).body.replies[0], o.ms || 4000); return rep && { ...unlock(box, 'reply', rep.m), raw: m, rid: id }; };
      const r = await ask('clean', {}); assert.equal(r.ok, true); assert.ok(await soon(() => hub.bot().now.doing === 'cleaning'));
      assert.match((await ask('cloud', { email: 'a', password: 'b' })).error, /only works on the computer/);
      assert.equal(await ask('stop', {}, { box: crypto.randomBytes(32), ms: 700 }), undefined, 'wrong key: ignored');
      assert.equal(await ask('stop', {}, { skew: -600000, ms: 700 }), undefined, 'old message: ignored');
      await post('ask', { token, id: r.rid, m: r.raw }); await hub.do('pause'); await wait(500); assert.equal(hub.bot().now.doing, 'paused', 'a replayed "clean" does nothing');
      const db = fs.readFileSync(path.join(data, 'relay.db')).toString('latin1'); assert.ok(!db.includes('Biscuit') && !db.includes(box.toString('hex')) && !db.includes(token), 'the relay can\'t read any of it');
      assert.equal((await post('hub/join', { name: 'dhruv', salt, check: 'cd'.repeat(32), key: 'ef'.repeat(32) })).status, 409, 'nobody can take over the name');
      assert.equal((await post('hub/visit', { name: 'dhruv', key: 'ef'.repeat(32) })).status, 401);
      const id = await soon(() => (hub.extra.anywhere.phones || [])[0]); await hub.do('forgetPhone', { id: id.id }); assert.ok(await soon(async () => (await post('look', { token })).status === 401));
      const page = await fetch(url); assert.equal(page.status === 200 || page.status === 404, true); assert.equal((await fetch(`${url}/..%2fserver%2froombi_relay.py`)).status, 404);
      await hub.do('anywhere', { on: false }, { local: true }); assert.equal((await post('challenge', { name: 'dhruv' })).body.salt === salt, false); remote.stop();
    });
  } finally { relay.kill(); }
});
