'use strict';
// The page and the computer have to do the same sums, or nobody can sign in.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const A = require('../src/accounts');
const B = require('../src/bunny');
if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: crypto.webcrypto }); // Node 18
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'web', f)).href);

test('the page\'s own SHA-256, HMAC and key stretching match Node\'s, at every length', async () => {
  const N = await load('net.js');
  for (const n of [0, 1, 31, 55, 56, 63, 64, 65, 119, 120, 128, 1000]) { const b = crypto.randomBytes(n), k = crypto.randomBytes(n % 90 + 1); assert.equal(N.hex(N.sha(b)), A.sha(b).toString('hex'), `sha ${n}`); assert.equal(N.hex(N.mac(k, b)), A.mac(k, b).toString('hex'), `mac ${n}`); }
  const salt = crypto.randomBytes(16).toString('hex'), want = A.keys('Pässword 🐇', salt, 700);
  const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  for (const subtle of [true, false]) {
    if (!subtle) Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: (a) => crypto.randomFillSync(a) } }); // a plain http:// page
    try { const got = await N.keys('Pässword 🐇', salt, 700); assert.equal(N.hex(got.auth), want.auth.toString('hex')); assert.equal(N.hex(got.box), want.box.toString('hex')); } finally { Object.defineProperty(globalThis, 'crypto', real); }
  }
  assert.equal(N.ROUNDS, A.ROUNDS);
});
test('both Fluffs are the same bunny', async () => { const W = await load('bunny.js'); assert.deepEqual(W.FLUFF, B.FLUFF); for (const p of Object.values(W.POSES)) assert.ok(p.length === 14 && p.every((r) => r.length === 16)); });
