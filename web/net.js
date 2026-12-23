// How this page talks to roombi. At home it talks straight to the computer; away from
// home it goes through the relay, with every message locked on this device first.

const enc = new TextEncoder(), dec = new TextDecoder();
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
const b64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const random = (n) => crypto.getRandomValues(new Uint8Array(n));

// ── SHA-256 by hand: browsers hide their own one on plain http:// pages, which is what
// your home network uses. ──
const K = new Uint32Array(64), H0 = new Uint32Array(8);
{ let n = 0; const frac = (x) => (x - Math.floor(x)) * 4294967296; for (let p = 2; n < 64; p++) { let prime = true; for (let i = 2; i * i <= p; i++) if (p % i === 0) { prime = false; break; } if (prime) { if (n < 8) H0[n] = frac(Math.sqrt(p)); K[n++] = frac(Math.cbrt(p)); } } }
const W = new Uint32Array(64);
function block(h, m, o) {
  for (let i = 0; i < 16; i++) W[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
  for (let i = 16; i < 64; i++) { const x = W[i - 15], y = W[i - 2]; W[i] = W[i - 16] + W[i - 7] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)); }
  let [a, b, c, d, e, f, g, k] = h;
  for (let i = 0; i < 64; i++) {
    const t = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
    const u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
    k = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0;
  }
  h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
}
const out = (h) => { const r = new Uint8Array(32); h.forEach((v, i) => { r[i * 4] = v >>> 24; r[i * 4 + 1] = v >>> 16; r[i * 4 + 2] = v >>> 8; r[i * 4 + 3] = v; }); return r; };
function digest(start, before, m) { const h = Uint32Array.from(start), n = m.length, p = new Uint8Array(((n + 72) >> 6) << 6); p.set(m); p[n] = 128; new DataView(p.buffer).setUint32(p.length - 4, (before + n) * 8); for (let o = 0; o < p.length; o += 64) block(h, p, o); return h; }
export const sha = (m) => out(digest(H0, 0, m));
function macKey(key) { if (key.length > 64) key = sha(key); const i = new Uint8Array(64).fill(0x36), o = new Uint8Array(64).fill(0x5c); key.forEach((b, n) => { i[n] ^= b; o[n] ^= b; }); const hi = Uint32Array.from(H0), ho = Uint32Array.from(H0); block(hi, i, 0); block(ho, o, 0); return [hi, ho]; }
const macWith = ([hi, ho], m) => out(digest(ho, 64, out(digest(hi, 64, m))));
export const mac = (key, m) => macWith(macKey(key), m);
function slowKeys(pass, salt, rounds) {
  const k = macKey(pass), r = new Uint8Array(64);
  for (let part = 1; part <= 2; part++) { const s = new Uint8Array(salt.length + 4); s.set(salt); s[s.length - 1] = part; let u = macWith(k, s); const t = u.slice(); for (let i = 1; i < rounds; i++) { u = macWith(k, u); for (let j = 0; j < 32; j++) t[j] ^= u[j]; } r.set(t, (part - 1) * 32); }
  return r;
}
export const ROUNDS = 120000;
/** The two keys made from your password: one proves it's you, one locks messages. */
export async function keys(password, salt, rounds = ROUNDS) {
  const pass = enc.encode(password.normalize('NFKC')), s = unhex(salt);
  let k;
  if (crypto.subtle) { const base = await crypto.subtle.importKey('raw', pass, 'PBKDF2', false, ['deriveBits']); k = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: rounds }, base, 512)); } else { await new Promise((r) => setTimeout(r, 30)); k = slowKeys(pass, s, rounds); }
  return { auth: k.slice(0, 32), box: k.slice(32) };
}
const prove = (auth, nonce) => { const m = mac(sha(auth), unhex(nonce)); return hex(auth.map((x, i) => x ^ m[i])); };
export const freshAccount = async (name, password) => { const salt = hex(random(16)), k = await keys(password, salt); return { name, salt, auth: hex(k.auth), box: hex(k.box) }; };

const aad = (kind) => enc.encode(`roombi1:${kind}`);
async function lock(key, kind, obj) { const iv = random(12), k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(kind) }, k, enc.encode(JSON.stringify(obj)))); const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12); return b64(all); }
async function unlock(key, kind, s) { const b = unb64(s), k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']); return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: aad(kind) }, k, b.subarray(12)))); }

/** What to call this phone or computer in the list of devices. */
export function deviceName() {
  const u = navigator.userAgent, b = /Edg\//.test(u) ? 'Edge' : /Firefox/.test(u) ? 'Firefox' : /Chrome|CriOS/.test(u) ? 'Chrome' : 'Safari';
  const d = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows PC' : /Mac/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux PC' : 'A device';
  return `${d}, ${b}`;
}

async function post(path, body = {}) {
  let r;
  try { r = await fetch(`api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw Object.assign(new Error('Can\'t reach roombi right now. Is your computer on?'), { offline: true }); }
  let j = {}; try { j = await r.json(); } catch { /* not ours */ }
  if (!r.ok) throw Object.assign(new Error(j.error || `Something went wrong (${r.status}).`), { status: r.status });
  return j;
}

/** onState(state), onNotice(notice), onLink('ok' | 'lost' | 'out', detail) */
export class Net {
  constructor({ onState, onNotice, onLink }) { Object.assign(this, { onState, onNotice, onLink }); }

  async hello() {
    const r = await fetch('api/hello').then((x) => x.json());
    this.away = r.mode === 'away';
    if (this.away) { try { this.saved = JSON.parse(localStorage.getItem('roombi-away')); } catch { this.saved = null; } if (this.saved && this.saved.token) r.state = 'in'; }
    return r;
  }
  signUp = async (name, password) => { await post('signup', { ...await freshAccount(name, password), device: deviceName() }); };
  async signIn(name, password, keep = true) {
    const c = await post('challenge', { name }), k = await keys(password, c.salt);
    const r = await post('signin', { nonce: c.nonce, proof: prove(k.auth, c.nonce), device: deviceName() });
    if (this.away) { this.saved = { name: r.name, token: r.token, box: hex(k.box) }; if (keep) try { localStorage.setItem('roombi-away', JSON.stringify(this.saved)); } catch { /* private window */ } }
  }
  usePass = (pass) => post('pass', { pass, device: deviceName() });
  changePassword = async (name, password) => post('password', await freshAccount(name, password));
  async signOut() { if (this.away) { await post('signout', { token: this.saved.token }).catch(() => {}); this.saved = null; localStorage.removeItem('roombi-away'); } else await post('signout'); this.stop(); }

  start() { this.stop(); this.on = true; if (this.away) { this.box = unhex(this.saved.box); this.sid = -1; this.waiting = new Map(); this._look(); this.seen = () => { if (!document.hidden) this._look(); }; document.addEventListener('visibilitychange', this.seen); } else this._listen(); }
  stop() { this.on = false; clearTimeout(this.timer); if (this.es) this.es.close(); if (this.seen) document.removeEventListener('visibilitychange', this.seen); }

  _listen() {
    const es = this.es = new EventSource('api/live');
    es.addEventListener('state', (e) => { this.onLink('ok'); this.onState(JSON.parse(e.data)); });
    es.addEventListener('notice', (e) => this.onNotice(JSON.parse(e.data)));
    es.onerror = async () => { if (!this.on) return; es.close(); this.onLink('lost'); try { const h = await this.hello(); if (h.state !== 'in') { this.on = false; this.onLink('out'); return; } } catch { /* roombi is restarting */ } clearTimeout(this.timer); this.timer = setTimeout(() => this.on && this._listen(), 1500); };
  }

  async _look() {
    clearTimeout(this.timer); if (!this.on || this.looking) return;
    this.looking = true;
    let wait = document.hidden ? 30000 : this.waiting.size ? 900 : 2200;
    try {
      const r = await post('look', { token: this.saved.token, since: this.sid, waiting: [...this.waiting.keys()] });
      if (r.state) { const s = await unlock(this.box, 'state', r.state); this.sid = r.sid; this.onState({ ...s.s, you: { local: false, away: true } }); }
      for (const x of r.replies) { const w = this.waiting.get(x.id); this.waiting.delete(x.id); if (w) { const m = await unlock(this.box, 'reply', x.m); if (m.error) w.no(new Error(m.error)); else w.yes(m.result); } }
      this.onLink(r.ago === null || r.ago > 75 ? 'asleep' : 'ok', r.ago);
    } catch (e) { if (e.status === 401) { this.saved = null; localStorage.removeItem('roombi-away'); this.on = false; this.onLink('out'); } else if (e.name === 'OperationError') { this.onLink('out'); this.on = false; localStorage.removeItem('roombi-away'); } else { this.onLink('lost'); wait = 5000; } }
    this.looking = false; if (this.on) this.timer = setTimeout(() => this._look(), wait);
  }

  /** Ask roombi to do something. → its answer */
  async do(what, w = {}) {
    if (!this.away) return (await post('do', { do: what, with: w })).result;
    const id = hex(random(8)), m = await lock(this.box, 'ask', { id, at: Date.now(), do: what, with: w });
    await post('ask', { token: this.saved.token, id, m });
    return new Promise((yes, no) => { const t = setTimeout(() => { if (this.waiting.delete(id)) no(new Error('Your computer didn\'t answer. Is it switched on and awake?')); }, 45000); this.waiting.set(id, { yes: (v) => { clearTimeout(t); yes(v); }, no: (e) => { clearTimeout(t); no(e); } }); clearTimeout(this.timer); this.timer = setTimeout(() => this._look(), 500); });
  }
}
