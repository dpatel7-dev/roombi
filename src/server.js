'use strict';
// The app's page, and everything it asks for. By default only this computer can reach
// it. Turn on "Use my phone" and other devices on your home Wi-Fi can too, once signed in.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { networks } = require('./find');
const { action, oops } = require('./hub');

const PORT = 7675;
const WEB = path.join(__dirname, '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff': 'font/woff', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const isHere = (a) => a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
const cookie = (req, name) => { const m = new RegExp(`(?:^|; )${name}=([^;]*)`).exec(req.headers.cookie || ''); return m ? m[1] : ''; };

/** Is the page being opened at an address that's really this computer? (Stops other websites from sneaking in.) */
function goodHost(host) {
  const h = String(host || '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  const me = os.hostname().toLowerCase().replace(/\.local$/, '');
  return h === 'localhost' || h === '::1' || /^(\d{1,3}\.){3}\d{1,3}$/.test(h) || h === me || h === `${me}.local` || h === `${me}.lan` || h === `${me}.home`;
}

function body(req, limit = 200000) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', (d) => { n += d.length; if (n > limit) { reject(oops('Too big.', 413)); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { reject(oops('That wasn\'t readable.')); } });
    req.on('error', reject);
  });
}

class Server {
  constructor(hub, accounts, { port = PORT } = {}) {
    Object.assign(this, { hub, accounts, port });
    this.streams = new Set(); this.files = new Map();
    // the command line and this computer's own window get in with a key only you can read
    this.key = hub.store.get('key', null) || hub.store.set('key', crypto.randomBytes(32).toString('hex'));
    hub.on('change', () => this._push());
    hub.on('notice', (n) => this._push('notice', n));
    action('phone', async ({ on }) => { hub.settings.phone = !!on; hub.store.set('settings', hub.settings); await this.listen(); }, true);
    action('qr', () => { if (!hub.settings.phone) throw oops('Turn on "Use my phone" first.'); const n = networks()[0]; if (!n) throw oops('This computer isn\'t on a network right now.'); return { url: `http://${n.ip}:${this.port}/#pass=${accounts.pass()}`, plain: `http://${n.ip}:${this.port}` }; }, true);
    action('forgetDevice', ({ id }) => { accounts.forget(String(id)); this._kick(); });
    this._addresses();
  }
  _addresses() { this.hub.extra.phoneAddress = this.hub.settings.phone ? networks().slice(0, 2).map((n) => `http://${n.ip}:${this.port}`) : []; }

  /** This computer always gets in. Your home network only gets its own doors when "Use my phone" is on. */
  async listen() {
    if (!this.http) { this.http = await this._open('127.0.0.1', this.port); this.port = this.http.address().port; this.lan = new Map(); this.looker = setInterval(() => this._doors().catch(() => {}), 30000); this.looker.unref(); }
    await this._doors();
  }
  _open(host, port) {
    const s = http.createServer((req, res) => this._handle(req, res).catch((e) => this._json(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong inside roombi.' }, e)));
    return new Promise((resolve, reject) => { s.once('error', reject); s.listen(port, host, () => resolve(s)); });
  }
  async _doors() {
    const want = this.hub.settings.phone ? networks().map((n) => n.ip) : [];
    for (const [ip, s] of this.lan) if (!want.includes(ip)) { this.lan.delete(ip); s.close(); if (s.closeAllConnections) s.closeAllConnections(); }
    for (const ip of want) if (!this.lan.has(ip)) { try { this.lan.set(ip, await this._open(ip, this.port)); } catch { /* that network just went away: try again in a bit */ } }
    const before = String(this.hub.extra.phoneAddress);
    this._addresses();
    if (before !== String(this.hub.extra.phoneAddress)) this.hub._changed('server');
  }
  close() { clearInterval(this.looker); for (const s of this.streams) s.res.end(); for (const s of [this.http, ...(this.lan || new Map()).values()]) if (s) { s.close(); if (s.closeAllConnections) s.closeAllConnections(); } }

  _json(res, status, obj, err) {
    if (err && !err.status && process.env.ROOMBI_DEBUG) console.error(err);
    if (res.headersSent) return res.end();
    const s = JSON.stringify(obj);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(s);
  }

  /** Who's asking? → { local, device } or null */
  _who(req) {
    const local = isHere(req.socket.remoteAddress) && !req.headers['x-forwarded-for'];
    const k = String(req.headers['x-roombi-key'] || '');
    if (local && k.length === this.key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(this.key))) return { local, device: null };
    const d = this.accounts.who(cookie(req, 'roombi'));
    return d ? { local, device: d } : null;
  }
  _signedIn(res, d) { res.setHeader('set-cookie', `roombi=${d.token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=5184000`); }

  async _handle(req, res) {
    if (!goodHost(req.headers.host)) throw oops('Open roombi at its own address.', 421);
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    if (!p.startsWith('/api/')) return this._file(req, res, p);
    const local = isHere(req.socket.remoteAddress);
    if (req.method === 'GET' && p === '/api/hello') {
      const who = this._who(req);
      return this._json(res, 200, { mode: 'home', state: !this.accounts.exists ? (local ? 'new' : 'notyet') : who ? 'in' : 'signin', local, name: local && this.accounts.exists ? this.accounts.me.name : undefined, version: this.hub.snapshot().version });
    }
    if (req.method === 'GET' && p === '/api/live') {
      const who = this._who(req); if (!who) throw oops('Sign in first.', 401);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      const s = { res, who }; this.streams.add(s);
      const beat = setInterval(() => res.write(': hi\n\n'), 20000);
      res.on('close', () => { clearInterval(beat); this.streams.delete(s); });
      this._send(s);
      return undefined;
    }
    if (req.method !== 'POST') throw oops('Not here.', 404);
    // only our own pages may ask: another website can't set this content type without permission
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw oops('Not here.', 415);
    const from = req.headers.origin;
    if (from && from !== 'null' && new URL(from).host !== req.headers.host) throw oops('Not from there.', 403);
    const b = await body(req), ip = req.socket.remoteAddress;
    if (p === '/api/signup') { if (!local) throw oops('Make the account on the computer first.', 403); this.accounts.make(b); const d = this.accounts.addDevice(b.device || 'This computer', { here: true }); this._signedIn(res, d); this.hub._changed('account'); return this._json(res, 200, { ok: true }); }
    if (p === '/api/challenge') return this._json(res, 200, this.accounts.challenge(b.name, ip));
    if (p === '/api/signin') { const d = this.accounts.signIn(b, ip); this._signedIn(res, d); this.hub.tell('New sign-in', `${d.name} signed in to roombi.`); return this._json(res, 200, { ok: true }); }
    if (p === '/api/pass') { const d = this.accounts.usePass(String(b.pass || ''), b.device); this._signedIn(res, d); this.hub.tell('New sign-in', `${d.name} scanned your code.`); return this._json(res, 200, { ok: true }); }
    const who = this._who(req);
    if (!who) throw oops('Sign in first.', 401);
    if (p === '/api/signout') { if (who.device) this.accounts.forget(who.device.id); res.setHeader('set-cookie', 'roombi=; Path=/; Max-Age=0'); this._kick(); return this._json(res, 200, { ok: true }); }
    if (p === '/api/password') { if (!who.local) throw oops('Change the password on the computer.', 403); this.accounts.change(b, who.device && who.device.id); this._kick(); this.hub.emit('password'); return this._json(res, 200, { ok: true }); }
    if (p === '/api/snapshot') return this._json(res, 200, this.hub.snapshot());
    if (p === '/api/do') return this._json(res, 200, { ok: true, result: await this.hub.do(String(b.do || ''), b.with, who).catch((e) => { throw e.status ? e : oops(e.message); }) });
    throw oops('Not here.', 404);
  }

  _send(s, snap = this.hub.snapshot()) { s.res.write(`event: state\ndata: ${JSON.stringify({ ...snap, you: { local: s.who.local, device: s.who.device && s.who.device.id } })}\n\n`); }
  _push(kind, data) {
    if (!this.streams.size) return;
    if (kind) { for (const s of this.streams) s.res.write(`event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`); return; }
    const snap = this.hub.snapshot();
    for (const s of this.streams) this._send(s, snap);
  }
  /** Close the live view of anyone who isn't signed in any more. */
  _kick() { const ok = new Set(this.accounts.list().map((d) => d.id)); for (const s of this.streams) if (s.who.device && !ok.has(s.who.device.id)) { s.res.end(); this.streams.delete(s); } this.hub._changed('account'); }

  _file(req, res, p) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw oops('Not here.', 404);
    let rel; try { rel = decodeURIComponent(p === '/' ? '/index.html' : p); } catch { throw oops('Not here.', 404); }
    const f = path.normalize(path.join(WEB, rel)), type = TYPES[path.extname(f)];
    if (!f.startsWith(WEB + path.sep) || !type) throw oops('Not here.', 404);
    let st; try { st = fs.statSync(f); if (!st.isFile()) throw 0; } catch { throw oops('Not here.', 404); }
    const tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const head = { 'content-type': type, etag: tag, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    let c = this.files.get(f);
    if (!c || c.tag !== tag) { const raw = fs.readFileSync(f); c = { tag, raw, gz: /woff|png/.test(f) ? null : zlib.gzipSync(raw) }; this.files.set(f, c); }
    const gz = c.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (gz) head['content-encoding'] = 'gzip';
    head.vary = 'accept-encoding';
    res.writeHead(200, head);
    return res.end(req.method === 'HEAD' ? undefined : gz ? c.gz : c.raw);
  }
}

module.exports = { Server, PORT, goodHost };
