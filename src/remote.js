'use strict';
// Control from anywhere. This computer visits a small website (the relay) every few
// seconds to pick up messages from your phone and leave news for it. The messages are
// locked with a key made from your password, so the website can carry them but not read
// them, and nobody has to open a door in your router.

const crypto = require('crypto');
const { lock, unlock } = require('./accounts');
const { action, oops } = require('./hub');

const DEFAULT_RELAY = 'https://djp7.pythonanywhere.com/roombi';

class Remote {
  constructor(hub, accounts, { fetch: f = globalThis.fetch, fast = 2000, slow = 15000 } = {}) {
    Object.assign(this, { hub, accounts, fetch: f, fast, slow });
    this.replies = []; this.forget = []; this.seen = new Map(); this.last = ''; this.state = { on: false, ok: false, why: '' };
    hub.extra.anywhere = this.state;
    hub.on('change', () => { this.dirty = true; if (this.watching) this._soon(400); });
    hub.on('password', () => { if (this.hub.settings.anywhere) this.turnOn(this.hub.settings.relay).catch((e) => this._say(false, e.message)); });
    action('anywhere', async ({ on, relay }) => { if (on) return this.turnOn(relay); return this.turnOff(); }, true);
    action('forgetPhone', ({ id }) => { this.forget.push(String(id)); this.state.phones = (this.state.phones || []).filter((p) => p.id !== id); this._soon(100); });
  }
  _say(ok, why = '') { if (this.state.ok !== ok || this.state.why !== why) { Object.assign(this.state, { ok, why }); this.hub._changed('anywhere'); } }

  async _post(path, body, timeout = 15000) {
    const relay = this.hub.settings.relay;
    let r;
    try { r = await this.fetch(`${relay}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) }); } catch { throw oops(`Couldn't reach ${relay}. Is the address right, and is your internet working?`, 502); }
    let j; try { j = await r.json(); } catch { throw oops(r.status === 404 ? `There's no roombi relay at ${relay} yet. See "Control from anywhere" in the guide.` : `${relay} answered with something odd (${r.status}).`, 502); }
    if (!r.ok) throw oops(j.error || `The relay said no (${r.status}).`, r.status);
    return j;
  }

  async turnOn(relay) {
    if (!this.accounts.exists) throw oops('Make an account first.');
    relay = String(relay || this.hub.settings.relay || DEFAULT_RELAY).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(relay)) relay = `https://${relay}`;
    if (!/^https:/.test(relay) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(relay)) throw oops('The address has to start with https://');
    const before = this.hub.settings.relay;
    this.hub.settings.relay = relay;
    const me = this.accounts.me, key = this.hub.store.get('relayKey', null) || this.hub.store.set('relayKey', crypto.randomBytes(32).toString('hex'));
    try { await this._post('hub/join', { name: me.name, salt: me.salt, check: me.check, key }); } catch (e) { this.hub.settings.relay = before; throw e; }
    this.hub.settings.anywhere = true; this.hub.store.set('settings', this.hub.settings);
    this.dirty = true; this.start();
    return { relay };
  }
  async turnOff() {
    this.stop(); const was = this.hub.settings.anywhere;
    this.hub.settings.anywhere = false; this.hub.store.set('settings', this.hub.settings);
    if (was) await this._post('hub/leave', { name: this.accounts.me.name, key: this.hub.store.get('relayKey', '') }).catch(() => {});
  }

  start() { if (!this.hub.settings.anywhere || !this.accounts.exists) return; this.state.on = true; this.dirty = true; this._soon(50); }
  stop() { this.state.on = false; clearTimeout(this.timer); this.watching = false; this._say(false); }
  _soon(ms) { if (!this.state.on || this.busy) return; const at = Date.now() + ms; if (this.timer && this.at <= at && this.at > Date.now()) return; clearTimeout(this.timer); this.at = at; this.timer = setTimeout(() => this._visit(), ms); if (this.timer.unref) this.timer.unref(); }

  async _visit() {
    if (!this.state.on || this.busy) return;
    this.busy = true; this.timer = null;
    let wait = this.slow;
    try {
      const box = Buffer.from(this.accounts.me.box, 'hex'), msg = { name: this.accounts.me.name, key: this.hub.store.get('relayKey', '') };
      if (this.dirty) { const s = this.hub.snapshot(); const plain = JSON.stringify(s); if (plain !== this.last) { msg.state = lock(box, 'state', { at: Date.now(), s }); this.last = plain; } this.dirty = false; }
      const replies = this.replies.splice(0); if (replies.length) msg.replies = replies;
      const forget = this.forget.splice(0); if (forget.length) msg.forget = forget;
      let got;
      try { got = await this._post('hub/visit', msg); } catch (e) { this.last = ''; this.dirty = true; this.replies.unshift(...replies); this.forget.unshift(...forget); throw e; }
      this.watching = !!got.watching;
      if (JSON.stringify(got.phones || []) !== JSON.stringify(this.state.phones || [])) { this.state.phones = got.phones || []; }
      this._say(true);
      for (const c of got.asks || []) await this._ask(box, c);
      wait = this.replies.length ? 30 : this.watching ? this.fast : this.slow;
    } catch (e) { this._say(false, e.message); wait = Math.min(120000, this.slow * 3); }
    this.busy = false;
    if (this.state.on) this._soon(wait);
  }

  async _ask(box, { id, m }) {
    let a;
    try { a = unlock(box, 'ask', m); } catch { return; } // not from someone who knows the password
    const now = Date.now();
    for (const [k, t] of this.seen) if (now - t > 600000) this.seen.delete(k);
    if (a.id !== id || this.seen.has(id) || Math.abs(now - a.at) > 180000) return; // a copy of an old message
    this.seen.set(id, now);
    let out;
    try { out = { ok: true, result: await this.hub.do(String(a.do || ''), a.with, { local: false, away: true }) }; } catch (e) { out = { error: e.message }; }
    this.replies.push({ id, m: lock(box, 'reply', { id, ...out }) });
    this.dirty = true;
  }
}

module.exports = { Remote, DEFAULT_RELAY };
