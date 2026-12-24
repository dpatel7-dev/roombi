'use strict';
// Looking for a robot on networks that make it hard, and saying why when there isn't one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeRobot } = require('./fake-robot');
const { find, doors, networks, why } = require('../src/find');
const { sort } = require('../src/place');

// a pretend network with 6 addresses on it, where shouting doesn't work
const near = [{ name: 'Test Wi-Fi', ip: '127.0.0.1', mask: '255.255.255.248', broadcast: '127.0.0.99', first: 0x7f000000, count: 8, kind: 'home', self: true }];
async function withRobot(opts, fn) { const f = await new FakeRobot(opts).start(); try { await fn(f); } finally { f.stop(); } }

test('goes door to door when nobody answers the shout', () => withRobot({ quiet: true }, async (f) => {
  const steps = []; let report;
  const got = await find({ deep: 'auto', listen: 0, timeout: 300, port: f.udpPort, door: f.port, nets: near, onStep: (s) => { steps.push(s); if (s === 'doors') f.quiet = false; }, onReport: (r) => { report = r; } });
  assert.equal(got.length, 1); assert.equal(got[0].name, 'Rosie'); assert.deepEqual(steps, ['shout', 'doors']); assert.equal(report, undefined);
  f.quiet = true; const t = Date.now(); assert.equal((await find({ timeout: 200, listen: 0, port: f.udpPort, nets: near })).length, 0); assert.ok(Date.now() - t < 1500, 'the quick look stays quick');
}));
test('spots a Roomba that won\'t say its name, by its front door', () => withRobot({ quiet: true }, async (f) => {
  let report; const got = await find({ deep: 'auto', listen: 0, timeout: 100, port: f.udpPort, door: f.port, nets: near, onReport: (r) => { report = r; } });
  assert.equal(got.length, 0); assert.ok(report.suspects.some((s) => s.ip === '127.0.0.1')); assert.equal(why(report), 'suspect'); assert.equal(report.networks[0].asked, 6);
}));
test('reads its name off the certificate if it has to', () => withRobot({ quiet: true, cn: 'Roomba-3167C41091720660' }, async (f) => {
  const got = await find({ deep: 'auto', listen: 0, timeout: 100, port: f.udpPort, door: f.port, nets: near }); assert.ok(got.some((r) => r.blid === '3167C41091720660' && r.ip === '127.0.0.1'));
}));
test('nobody home: finishes, and says so', async () => { let report; const t = Date.now(); assert.deepEqual(await find({ deep: 'auto', listen: 0, timeout: 100, port: 9, door: 9, nets: near, onReport: (r) => { report = r; } }), []); assert.ok(report); assert.ok(Date.now() - t < 15000); });

test('says the likeliest reason', () => {
  const home = { networks: [{ kind: 'home' }], others: 9, suspects: [] };
  assert.equal(why(home), 'notthere'); assert.equal(why({ ...home, others: 1 }), 'alone'); assert.equal(why({ ...home, others: 0 }), 'alone'); assert.equal(why({ ...home, suspects: [{}] }), 'suspect');
  assert.equal(why({ networks: [], others: 0, suspects: [] }), 'offline'); assert.equal(why(null), 'offline'); assert.equal(why({ networks: [{ kind: 'vpn' }, { kind: 'virtual' }], others: 0, suspects: [] }), 'vpn');
  for (const kind of ['wsl', 'cloud', 'chromebook', 'container']) assert.equal(why(home, { kind }), kind); assert.equal(why(home, { kind: 'vm' }), 'vm'); assert.equal(why({ ...home, suspects: [{}] }, { kind: 'vm' }), 'suspect');
});
test('knows what kind of computer it\'s on', () => {
  const k = (x) => sort({ platform: 'linux', ...x }).kind;
  assert.equal(k({ version: '5.15.167.4-microsoft-standard-WSL2' }), 'wsl'); assert.equal(k({ version: 'Linux version 4.4.0-19041-Microsoft' }), 'wsl'); assert.equal(k({ hw: 'Google Compute Engine | Google' }), 'cloud'); assert.equal(sort({ platform: 'win32', hw: ' Google |  Google Compute Engine' }).name, 'Google Cloud');
  assert.equal(k({ hw: 'Eve | Google | Google' }), 'home', 'a real Chromebook isn\'t the cloud'); assert.equal(k({ cros: true, hw: '' }), 'chromebook'); assert.equal(k({ hw: 'VirtualBox | innotek GmbH' }), 'vm'); assert.equal(k({ hw: 'Virtual Machine | Microsoft Corporation' }), 'vm'); assert.equal(k({ hw: 'Surface Laptop 5 | Microsoft Corporation' }), 'home'); assert.equal(k({ hw: 'XPS 13 | Dell Inc.' }), 'home'); assert.equal(k({ box: true }), 'container');
});
test('sorts out the networks: home first, VPNs and virtual ones known for what they are', () => {
  const i = (address, netmask = '255.255.255.0') => [{ family: 'IPv4', address, netmask }];
  const n = networks({ 'vEthernet (Default Switch)': i('172.29.0.1', '255.255.240.0'), Tailscale: i('100.80.1.2', '255.255.255.255'), 'Wi-Fi': i('192.168.1.20'), 'Ethernet 2': i('169.254.9.9', '255.255.0.0'), 'NordLynx': i('10.5.0.2', '255.255.0.0') });
  assert.deepEqual(n.map((x) => [x.name, x.kind]), [['Wi-Fi', 'home'], ['vEthernet (Default Switch)', 'virtual'], ['NordLynx', 'vpn'], ['Tailscale', 'vpn']]);
  assert.equal(doors(n[0]).length, 253); assert.ok(!doors(n[0]).includes('192.168.1.20')); assert.equal(doors(networks({ eth0: i('10.1.7.9', '255.255.0.0') })[0]).length, 253, 'only the closest ones on a huge network');
});
test('every file loads', () => { const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src'); for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.js'))) require(path.join(src, f)); });
