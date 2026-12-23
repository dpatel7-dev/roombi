'use strict';
// The language Wi-Fi Roombas speak on your home network: MQTT 3.1.1 inside TLS,
// port 8883. This is a tiny client with only the parts a Roomba needs, so there's
// nothing to install.
//
// The settings copy dorita980 on purpose (client id = the robot's own id, "clean
// session" off, no subscribing): a Roomba 675 answers that in under a second, and
// ignores some fancier clients completely.

const tls = require('tls');
const { constants } = require('crypto');
const { EventEmitter } = require('events');

// Older robots have older locks. Try the one known to work first, then the others,
// and remember which one opened the door.
const LEGACY = constants.SSL_OP_LEGACY_SERVER_CONNECT || 0;
const PROFILES = [
  { ciphers: 'AES128-SHA256:@SECLEVEL=0', secureOptions: LEGACY },
  { ciphers: 'DEFAULT:!DH:@SECLEVEL=0', secureOptions: LEGACY },
  { ciphers: 'DEFAULT:AES128-SHA:AES256-SHA:@SECLEVEL=0', secureOptions: LEGACY, minVersion: 'TLSv1' },
];

/** A secure connection to a robot. (Robots make their own certificate, so there's nobody to vouch for it.) */
function dial(host, port, profile = 0, timeout = 8000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const s = tls.connect({ host, port, rejectUnauthorized: false, ...PROFILES[profile % PROFILES.length] });
    const fail = (e) => { if (done) return; done = true; clearTimeout(t); s.destroy(); reject(e); };
    const t = setTimeout(() => fail(Object.assign(new Error('The robot did not answer in time.'), { code: 'ETIMEDOUT' })), timeout);
    s.once('error', fail);
    s.once('close', () => fail(Object.assign(new Error('The robot hung up.'), { code: 'ECONNRESET' })));
    s.once('secureConnect', () => { if (done) return; done = true; clearTimeout(t); s.removeListener('error', fail); resolve(s); });
  });
}

/** Is this error about the lock (try another profile), not about reaching the robot at all? */
const lockTrouble = (e) => /^ERR_SSL|EPROTO|ERR_TLS/.test(String(e && e.code)) || /ssl|handshake|cipher/i.test(String(e && e.message));

/** dial(), going through the profiles until one works. → { socket, profile } */
async function dialAny(host, port, first = 0, timeout = 8000) {
  let last;
  for (let i = 0; i < PROFILES.length; i++) {
    const profile = (first + i) % PROFILES.length;
    try { return { socket: await dial(host, port, profile, timeout), profile }; } catch (e) {
      last = e;
      if (!lockTrouble(e) && e.code !== 'ECONNRESET') break;
    }
  }
  throw last;
}

// ── packets ──
const str = (s) => { const b = Buffer.from(String(s)); const n = Buffer.alloc(2); n.writeUInt16BE(b.length); return Buffer.concat([n, b]); };
function size(n) { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; out.push(b); } while (n); return Buffer.from(out); }
const packet = (head, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([head]), size(body.length), body]); };

const connectPacket = ({ clientId, username, password, keepalive, clean }) => packet(0x10, str('MQTT'),
  Buffer.from([4, (username != null ? 0x80 : 0) | (password != null ? 0x40 : 0) | (clean ? 2 : 0), keepalive >> 8, keepalive & 255]),
  str(clientId), ...(username != null ? [str(username)] : []), ...(password != null ? [str(password)] : []));
const publishPacket = (topic, payload) => packet(0x30, str(topic), Buffer.from(payload));

/** Cut a stream of bytes into packets: feed it data, get { type, flags, body } back. */
class Reader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(data) {
    this.buf = Buffer.concat([this.buf, data]);
    const out = [];
    for (;;) {
      if (this.buf.length < 2) break;
      let n = 0, mul = 1, i = 1, b;
      do { if (i >= this.buf.length) return out; if (i > 4) throw new Error('bad packet'); b = this.buf[i++]; n += (b & 127) * mul; mul *= 128; } while (b & 128);
      if (n > 4 * 1024 * 1024) throw new Error('packet too big');
      if (this.buf.length < i + n) break;
      out.push({ type: this.buf[0] >> 4, flags: this.buf[0] & 15, body: Buffer.from(this.buf.subarray(i, i + n)) });
      this.buf = this.buf.subarray(i + n);
    }
    return out;
  }
}

function readPublish({ flags, body }) {
  const n = body.readUInt16BE(0);
  const topic = body.toString('utf8', 2, 2 + n);
  const qos = (flags >> 1) & 3;
  const id = qos ? body.readUInt16BE(2 + n) : 0;
  return { topic, qos, id, payload: body.subarray(2 + n + (qos ? 2 : 0)) };
}

const REFUSED = { 1: 'wrong protocol version', 2: 'the robot didn\'t like our name', 3: 'the robot is busy', 4: 'wrong robot password', 5: 'not allowed (wrong robot password)' };

/**
 *   const c = new Mqtt({ host, username, password, profile })
 *   await c.connect()      // rejects with .code = 'EAUTH' if the robot's password is wrong
 *   c.publish('cmd', '{"command":"start"}')
 *   c.on('message', (topic, payload) => {})   c.on('close', () => {})
 */
class Mqtt extends EventEmitter {
  constructor({ host, port = 8883, username, password, clientId = username, keepalive = 60, clean = false, profile = 0, timeout = 12000 }) {
    super();
    Object.assign(this, { host, port, username, password, clientId, keepalive, clean, profile, timeout });
    this.open = false;
  }

  async connect() {
    const { socket, profile } = await dialAny(this.host, this.port, this.profile, this.timeout);
    this.socket = socket; this.profile = profile;
    socket.setKeepAlive(true, 20000);
    const reader = new Reader();
    return new Promise((resolve, reject) => {
      let settled = false;
      const settle = (fn, v) => { if (!settled) { settled = true; clearTimeout(t); fn(v); } };
      const t = setTimeout(() => { settle(reject, Object.assign(new Error('The robot opened the door but didn\'t say hello. Is another app connected to it?'), { code: 'EBUSY' })); socket.destroy(); }, this.timeout);
      socket.on('error', (e) => settle(reject, e));
      socket.on('close', () => {
        const was = this.open;
        this.open = false; clearInterval(this.pinger);
        settle(reject, Object.assign(new Error('The robot hung up. Another app (iRobot\'s, or Home Assistant) may be connected to it.'), { code: 'EBUSY' }));
        if (was) this.emit('close');
      });
      socket.on('data', (d) => {
        let list;
        try { list = reader.push(d); } catch { socket.destroy(); return; }
        for (const p of list) {
          if (p.type === 2) {
            const code = p.body[1];
            if (code) { settle(reject, Object.assign(new Error(REFUSED[code] || `refused (${code})`), { code: code >= 4 ? 'EAUTH' : 'EREFUSED' })); socket.destroy(); return; }
            this.open = true; this.heard = Date.now();
            this.pinger = setInterval(() => this._ping(), Math.max(1000, this.keepalive * 500));
            settle(resolve, this);
          } else if (p.type === 3) {
            this.heard = Date.now();
            let m; try { m = readPublish(p); } catch { continue; }
            if (m.qos === 1) this._write(Buffer.from([0x40, 2, m.id >> 8, m.id & 255]));
            this.emit('message', m.topic, m.payload);
          } else this.heard = Date.now();
        }
      });
      this._write(connectPacket(this)); // in one piece: some robots don't wait for the rest
    });
  }

  _ping() {
    if (Date.now() - this.heard > this.keepalive * 1700) { this.socket.destroy(); return; }
    this._write(Buffer.from([0xc0, 0]));
  }
  _write(b) { if (this.socket && !this.socket.destroyed) this.socket.write(b); }
  publish(topic, payload) {
    if (!this.open) throw Object.assign(new Error('Not connected to the robot.'), { code: 'EOFFLINE' });
    this._write(publishPacket(topic, payload));
  }
  end() {
    clearInterval(this.pinger); this.open = false;
    if (this.socket && !this.socket.destroyed) { this._write(Buffer.from([0xe0, 0])); this.socket.end(); const s = this.socket; setTimeout(() => s.destroy(), 500).unref(); }
  }
}

module.exports = { Mqtt, Reader, dial, dialAny, readPublish, connectPacket, publishPacket, packet, str, size, PROFILES };
