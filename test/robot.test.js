'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeRobot } = require('./fake-robot');
const { Reader, publishPacket } = require('../src/mqtt');
const { find, parse, networks } = require('../src/find');
const { askRobot, waitForPassword, askCloud, readAnswer } = require('../src/pair');
const { joinWifi, messages } = require('../src/wifi');
const { Robot, merge, describe } = require('../src/robot');
const { explain, codes } = require('../src/errors');
const { model, features } = require('../src/models');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function withRobot(opts, fn) { const f = await new FakeRobot(opts).start(); try { await fn(f); } finally { f.stop(); } }
const connect = async (f, extra = {}) => { const r = new Robot({ id: f.blid, password: f.password, ip: '127.0.0.1', port: f.port, ...extra }, { search: async () => [] }); r.start(); return r; };

test('packets survive being cut into any pieces', () => {
  const big = publishPacket('a/b', 'x'.repeat(5000)), all = Buffer.concat([big, Buffer.from([0xd0, 0]), publishPacket('c', '{}')]);
  for (const n of [1, 7, 1000, all.length]) { const r = new Reader(); const got = []; for (let i = 0; i < all.length; i += n) got.push(...r.push(all.subarray(i, i + n))); assert.deepEqual(got.map((p) => p.type), [3, 13, 3]); assert.equal(got[0].body.length, 5 + 5000); }
});

test('finds a robot by asking its address', () => withRobot({}, async (f) => {
  const [r] = await find({ ip: '127.0.0.1', listen: 0, port: f.udpPort, timeout: 1500 });
  assert.equal(r.blid, f.blid); assert.equal(r.name, 'Rosie'); assert.equal(r.sku, 'R675020');
}));

test('understands old and new kinds of answers, and ignores everything else', () => {
  assert.equal(parse('{"hostname":"iRobot-ABC123","robotname":"X","ip":"1.2.3.4"}').blid, 'ABC123');
  assert.equal(parse('{"robotid":"QQ","hostname":"iRobot-ABC","ip":"1.2.3.4"}').blid, 'QQ');
  for (const bad of ['irobotmcs', '{}', '{"hostname":"printer-1"}', '[]', 'null', '{"hostname":5}']) assert.equal(parse(bad), null);
});

test('works out broadcast addresses, real networks first', () => {
  const n = networks({ 'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', netmask: '255.255.240.0' }], 'Wi-Fi': [{ family: 'IPv4', address: '192.168.4.20', netmask: '255.255.252.0' }], lo: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }] });
  assert.deepEqual(n.map((x) => x.broadcast), ['192.168.7.255', '172.20.15.255']);
});

test('gets the password only while the buttons are held', () => withRobot({}, async (f) => {
  assert.equal(await askRobot('127.0.0.1', { port: f.port }), null);
  const tries = [];
  setTimeout(() => { f.pairing = true; }, 350);
  assert.equal(await waitForPassword('127.0.0.1', { port: f.port, every: 100, timeout: 8000, onTry: (n) => tries.push(n) }), f.password);
  assert.ok(tries.length >= 1);
}));

test('reads password answers of every shape', () => {
  assert.deepEqual(readAnswer(Buffer.from('f005efcc3b2903', 'hex')), { refused: true });
  assert.equal(readAnswer(Buffer.from('f0', 'hex')), null);
  assert.equal(readAnswer(Buffer.from('f023ef', 'hex')), null);
  const pw = ':1:1486937829:gktkDoYpWaDxCfGh', body = Buffer.concat([Buffer.from('efcc3b2900', 'hex'), Buffer.from(pw + '\0')]);
  assert.deepEqual(readAnswer(Buffer.concat([Buffer.from([0xf0, body.length]), body])), { password: pw });
});

test('connects the way a 675 likes, and learns all about it', () => withRobot({}, async (f) => {
  const r = await connect(f);
  try {
    assert.ok(await r.until((n) => n.battery === 100, 5000));
    await wait(100);
    assert.deepEqual(f.hello, { proto: 'MQTT', level: 4, flags: 0xc0, id: f.blid, user: f.blid }); // no "clean session"
    assert.equal(r.features.model.name, 'Roomba 675'); assert.equal(r.features.position, false); assert.equal(r.now.doing, 'ready');
    assert.deepEqual(r.week, [null, '09:30', null, '09:30', null, '09:30', null]);
    assert.ok(!JSON.stringify(r.view()).includes(f.password), 'the password stays out of what the app shows');
  } finally { r.stop(); }
}));

for (const [name, ciphers, bits] of [['newer', 'ECDHE-RSA-AES256-GCM-SHA384', 2048], ['very old', 'AES256-SHA:@SECLEVEL=0', 1024]]) {
  test(`tries other locks for ${name} firmware, and remembers which one worked`, () => withRobot({ ciphers, bits }, async (f) => {
    const r = await connect(f);
    try { assert.ok(await r.until((n) => n.battery !== null, 9000)); assert.notEqual(r.cfg.profile, 0); } finally { r.stop(); }
  }));
}

test('start, pause, carry on, go home, beep', () => withRobot({ speed: 40 }, async (f) => {
  const r = await connect(f);
  try {
    await r.until((n) => n.battery !== null, 5000); await wait(80);
    assert.throws(() => r.beep(), /off its dock/);
    await r.clean(); assert.ok(await r.until((n) => n.doing === 'cleaning', 3000));
    r.pause(); assert.ok(await r.until((n) => n.doing === 'paused', 3000));
    await r.clean(); assert.ok(await r.until((n) => n.doing === 'cleaning', 3000));
    r.beep();
    await r.home(); assert.ok(await r.until((n) => n.docked, 6000));
    const said = f.brain.log.filter(([t]) => t === 'cmd').map(([, m]) => m.command);
    assert.deepEqual(said, ['start', 'pause', 'resume', 'find', 'pause', 'dock']); // it has to stop before it listens to "dock"
    assert.ok(f.brain.log.every(([t, m]) => t !== 'cmd' || (m.initiator === 'localApp' && Number.isInteger(m.time))));
  } finally { r.stop(); }
}));

test('says which part is in trouble and how to fix it', () => withRobot({}, async (f) => {
  const r = await connect(f);
  try { await r.until((n) => n.battery !== null, 5000); await r.clean(); await r.until((n) => n.moving, 3000); f.brain.trouble('brushes'); assert.ok(await r.until((n) => n.doing === 'stuck', 3000)); assert.equal(r.now.error.part, 'brushes'); assert.ok(r.now.error.steps.length >= 3); } finally { r.stop(); }
}));

test('a wrong password is told apart from a robot that is busy', () => withRobot({}, async (f) => {
  const bad = await connect(f, { password: 'nope' }); await wait(700); assert.equal(bad.problem, 'EAUTH'); bad.stop();
  const one = await connect(f); await one.until((n) => n.battery !== null, 4000);
  const two = await connect(f); await wait(700); assert.equal(two.online, false); assert.equal(two.problem, 'EBUSY'); two.stop(); one.stop();
}));

test('comes back by itself, even at a new address', () => withRobot({}, async (f) => {
  const r = new Robot({ id: f.blid, password: f.password, ip: '127.0.0.1', port: 1 }, { search: async () => { r.cfg.port = f.port; return [{ blid: f.blid, ip: 'localhost' }]; } });
  r.start();
  try {
    assert.ok(await r.until(() => r.online, 9000)); assert.equal(r.cfg.ip, 'localhost');
    f.socket.destroy(); assert.ok(await r.until(() => !r.online, 2000)); assert.ok(await r.until(() => r.online, 6000));
  } finally { r.stop(); }
}));

test('saves a week inside the robot, both kinds', () => withRobot({}, async (f) => {
  const r = await connect(f);
  try {
    await r.until((n) => n.battery !== null, 5000); await wait(80);
    r.setWeek(['08:05', null, null, null, null, null, '17:45']); await wait(100);
    assert.deepEqual(f.brain.state.cleanSchedule.cycle, ['start', 'none', 'none', 'none', 'none', 'none', 'start']);
    assert.deepEqual([f.brain.state.cleanSchedule.h[0], f.brain.state.cleanSchedule.m[0], f.brain.state.cleanSchedule.h[6], f.brain.state.cleanSchedule.m[6]], [8, 5, 17, 45]);
    assert.throws(() => r.setWeek(['25:00', null, null, null, null, null, null])); assert.throws(() => r.setWeek([]));
    delete r.state.cleanSchedule; r.state.cleanSchedule2 = [{ enabled: true, type: 0, start: { day: [2], hour: 9, min: 0 }, cmd: { command: 'start', regions: [{ region_id: '5' }] } }];
    r.setWeek([null, '10:00', null, '10:00', null, null, null]); await wait(80);
    const l = f.brain.state.cleanSchedule2; assert.equal(l.length, 2); assert.ok(l[0].cmd.regions); assert.deepEqual(l[1].start, { day: [1, 3], hour: 10, min: 0 });
  } finally { r.stop(); }
}));

test('puts a robot on the Wi-Fi without iRobot\'s app', () => withRobot({}, async (f) => {
  await assert.rejects(joinWifi({ ssid: 'Home', pass: 'longenough', blid: f.blid, timezone: 'America/New_York', host: '127.0.0.1', port: f.port, gap: 5 }), /buttons/);
  f.pairing = true;
  const steps = [];
  const got = await joinWifi({ ssid: 'Caf\u00e9 5', pass: 'hunter2222', blid: f.blid, timezone: 'America/New_York', host: '127.0.0.1', port: f.port, gap: 5, onStep: (s) => steps.push(s) });
  await wait(100);
  assert.equal(got.password, f.password); assert.match(got.password, /^:1:\d{10}:[A-Za-z0-9]{16}$/);
  const w = f.wifi.find((x) => x.state.wlcfg).state.wlcfg;
  assert.equal(Buffer.from(w.ssid, 'hex').toString('utf8'), 'Caf\u00e9 5'); assert.equal(w.pass, 'hunter2222');
  assert.deepEqual(f.wifi.at(-1), { state: { uap: false } }); assert.deepEqual(steps, ['secret', 'talking', 'moving']);
  assert.equal(messages({ ssid: 'a', pass: 'b', timezone: 'c', country: 'US', offset: -300 }).find(([, s]) => s.localtimeoffset)[1].localtimeoffset, -300);
}));

test('signs in to iRobot for models that keep their password there', async () => {
  const calls = [];
  const fake = async (url, o) => { calls.push([url, o && o.body]); const j = url.includes('discover') ? { gigya: { api_key: 'K', datacenter_domain: 'us1.gigya.com' }, deployments: { v007: { httpBase: 'https://old' }, v011: { httpBase: 'https://new' } } } : url.includes('accounts.login') ? { errorCode: 0, UID: 'u', UIDSignature: 's', signatureTimestamp: 't', sessionInfo: {} } : { robots: { B1: { name: 'Up', sku: 'i755020', password: ':1:2:x', softwareVer: 'lewis' } } }; return { status: 200, json: async () => j }; };
  assert.deepEqual(await askCloud('a@b.c', 'p&=w', { fetch: fake }), [{ blid: 'B1', name: 'Up', password: ':1:2:x', sku: 'i755020', software: 'lewis' }]);
  assert.equal(new URLSearchParams(calls[1][1]).get('password'), 'p&=w'); assert.equal(calls[2][0], 'https://new/v2/login');
  await assert.rejects(askCloud('a', 'b', { fetch: async (u) => ({ status: 200, json: async () => (u.includes('discover') ? { gigya: { api_key: 'K' } } : { errorCode: 403042, errorMessage: 'Invalid LoginID' }) }) }), /wrong/);
});

test('plain words for every state', () => {
  const d = (m, x = {}, on = true) => describe({ batPct: 50, cleanMissionStatus: { cycle: 'none', phase: 'charge', error: 0, ...m }, ...x }, on).doing;
  assert.equal(d({}), 'charging'); assert.equal(d({}, { batPct: 100 }), 'ready'); assert.equal(d({ cycle: 'clean' }), 'refuelling'); assert.equal(d({ phase: 'run', cycle: 'clean' }), 'cleaning'); assert.equal(d({ phase: 'run', cycle: 'spot' }), 'spot');
  for (const p of ['hmUsrDock', 'hmMidMsn', 'hmPostMsn']) assert.equal(d({ phase: p, cycle: 'clean' }), 'homing');
  assert.equal(d({ phase: 'stop', cycle: 'clean' }), 'paused'); assert.equal(d({ phase: 'stop' }), 'stopped'); assert.equal(d({ phase: 'stuck', error: 5 }), 'stuck'); assert.equal(d({ phase: 'evac' }), 'emptying'); assert.equal(d({}, {}, false), 'offline'); assert.equal(describe({}, true).doing, 'stopped');
});

test('every error has a title, a part and steps', () => { for (const c of codes) { const e = explain(c); assert.ok(e.title && e.part && e.steps.length >= 2, `error ${c}`); } assert.equal(explain(0), null); assert.match(explain(999).title, /999/); });
test('knows its models', () => { assert.equal(model('R675020').buttons, 'two'); assert.equal(model('i755020').name, 'Roomba i7'); assert.equal(model('R980020').series, '900 series'); assert.equal(model('').name, 'Roomba'); assert.equal(features({ cap: { pose: 1, multiPass: 2, carpetBoost: 1, edge: 1, binFullDetect: 1 }, openOnly: false, binPause: true, sku: 'R980020', cleanSchedule: {} }).passes, true); });
test('laying facts over facts is safe', () => { const m = merge({ a: { b: 1, c: 2 }, l: [1, 2] }, JSON.parse('{"a":{"b":3},"l":[9],"__proto__":{"bad":1}}')); assert.deepEqual(m, { a: { b: 3, c: 2 }, l: [9] }); assert.equal({}.bad, undefined); });
