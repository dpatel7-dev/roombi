'use strict';
// Your roombi account. The password itself is never sent or saved: your device turns it
// into two keys, one that proves who you are and one that locks messages. This computer
// keeps only a check for the first, and the second so it can read what your phone sends.

const crypto = require('crypto');

const sha = (b) => crypto.createHash('sha256').update(b).digest();
const mac = (k, b) => crypto.createHmac('sha256', k).update(b).digest();
const xor = (a, b) => Buffer.from(a.map((x, i) => x ^ b[i]));
const hex = (s, n) => (typeof s === 'string' && s.length === n * 2 && /^[0-9a-f]+$/.test(s) ? Buffer.from(s, 'hex') : null);
const NAME = /^[a-z0-9][a-z0-9._-]{1,23}$/;
const ROUNDS = 120000;
const WEEKS = 60 * 86400000; // stay signed in for 60 days

/** The two keys, from the name and password (the web page does the same sum). */
function keys(password, salt, rounds = ROUNDS) {
  const k = crypto.pbkdf2Sync(Buffer.from(password.normalize('NFKC')), Buffer.from(salt, 'hex'), rounds, 64, 'sha256');
  return { auth: k.subarray(0, 32), box: k.subarray(32) };
}

class Accounts {
  constructor(store) {
    this.store = store;
    this.nonces = new Map(); this.fails = new Map(); this.passes = new Map();
  }
  get me() { return this.store.get('account', null); }
  get exists() { return !!this.me; }

  make({ name, salt, auth, box }) {
    if (this.exists) throw new Error('There\'s already an account on this computer.');
    name = String(name || '').trim().toLowerCase();
    if (!NAME.test(name)) throw new Error('A name is 2 to 24 letters, numbers, dots, _ or -, with no spaces.');
    const a = hex(auth, 32), b = hex(box, 32), s = hex(salt, 16);
    if (!a || !b || !s) throw new Error('That didn\'t come through right. Reload and try again.');
    this.store.set('account', { name, salt, check: sha(a).toString('hex'), box, made: Date.now(), devices: [] });
    return this.me;
  }
  /** New password (already signed in). Every other device has to sign in again. */
  change({ salt, auth, box }, keep) {
    const a = hex(auth, 32), b = hex(box, 32), s = hex(salt, 16);
    if (!a || !b || !s) throw new Error('That didn\'t come through right. Reload and try again.');
    this.store.set('account', { ...this.me, salt, check: sha(a).toString('hex'), box, devices: this.me.devices.filter((d) => d.id === keep) });
  }

  _slow(who) {
    const now = Date.now(), f = (this.fails.get(who) || []).filter((t) => now - t < 10 * 60000);
    this.fails.set(who, f);
    if (f.length >= 8) throw Object.assign(new Error('Too many tries. Wait 10 minutes.'), { status: 429 });
  }

  /** Step 1 of signing in: what to mix the password with. (An unknown name gets a believable made-up answer.) */
  challenge(name, who) {
    this._slow(who);
    const me = this.me; name = String(name || '').trim().toLowerCase();
    const nonce = crypto.randomBytes(32).toString('hex');
    if (this.nonces.size > 500) this.nonces.clear();
    this.nonces.set(nonce, { until: Date.now() + 120000, name });
    const real = me && me.name === name;
    return { nonce, salt: real ? me.salt : sha(`${this.store.get('secret', null) || this._secret()}${name}`).toString('hex').slice(0, 32) };
  }
  _secret() { return this.store.set('secret', crypto.randomBytes(24).toString('hex')); }

  /** Step 2: the proof. → the device, with its new session key in .token */
  signIn({ nonce, proof, device }, who) {
    this._slow(who);
    const n = this.nonces.get(nonce); this.nonces.delete(nonce);
    const me = this.me, p = hex(proof, 32);
    let ok = false;
    if (n && n.until > Date.now() && p && me && me.name === n.name) {
      const check = Buffer.from(me.check, 'hex');
      ok = crypto.timingSafeEqual(sha(xor(p, mac(check, Buffer.from(nonce, 'hex')))), check);
    }
    if (!ok) { this.fails.get(who).push(Date.now()); throw Object.assign(new Error('That name and password don\'t match.'), { status: 401 }); }
    this.fails.delete(who);
    return this.addDevice(device);
  }
  addDevice(name, extra = {}) {
    const token = crypto.randomBytes(32).toString('hex');
    const d = { id: crypto.randomBytes(6).toString('hex'), name: String(name || 'A device').replace(/[^\p{L}\p{N} .,'()_-]/gu, '').slice(0, 40) || 'A device', token: sha(token).toString('hex'), since: Date.now(), seen: Date.now(), ...extra };
    const me = this.me;
    this.store.set('account', { ...me, devices: [...me.devices.filter((x) => Date.now() - x.seen < WEEKS), d].slice(-30) });
    return { ...d, token };
  }
  /** Whose session is this? */
  who(token) {
    if (!this.exists || !/^[0-9a-f]{64}$/.test(token || '')) return null;
    const h = sha(token).toString('hex');
    const d = this.me.devices.find((x) => x.token === h);
    if (!d || Date.now() - d.seen > WEEKS) return null;
    if (Date.now() - d.seen > 3600000) { d.seen = Date.now(); this.store.set('account', this.me); }
    return d;
  }
  forget(id) { this.store.set('account', { ...this.me, devices: this.me.devices.filter((d) => d.id !== id) }); }
  list() { return this.exists ? this.me.devices.map(({ id, name, since, seen, here }) => ({ id, name, since, seen, here: !!here })) : []; }

  /** A one-time pass for the QR code: scan it and you're in. Lasts 5 minutes, works once. */
  pass() { const p = crypto.randomBytes(16).toString('hex'); this.passes.clear(); this.passes.set(p, Date.now() + 300000); return p; }
  usePass(p, device) {
    const until = this.passes.get(p); this.passes.delete(p);
    if (!until || until < Date.now()) throw Object.assign(new Error('That code has run out. Show a new one on your computer and scan it again.'), { status: 401 });
    return this.addDevice(device);
  }
}

// ── locked messages (for control from anywhere): only your own devices can read them ──
function lock(key, kind, obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(`roombi1:${kind}`));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final(), c.getAuthTag()]);
  return Buffer.concat([iv, ct]).toString('base64');
}
function unlock(key, kind, s) {
  const b = Buffer.from(String(s), 'base64');
  if (b.length < 29) throw new Error('too short');
  const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 });
  d.setAAD(Buffer.from(`roombi1:${kind}`)); d.setAuthTag(b.subarray(-16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8'));
}

module.exports = { Accounts, keys, lock, unlock, sha, mac, xor, NAME, ROUNDS };
