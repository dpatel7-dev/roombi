'use strict';
// A Roomba made of software that speaks the real thing's language on the network:
// answers the "who's there?" shout, hands out its password while its buttons are held,
// takes one encrypted connection at a time, and does as it's told.

const crypto = require('crypto');
const dgram = require('dgram');
const tls = require('tls');
const { PretendRobot } = require('../src/pretend');
const { Reader, publishPacket, packet, readPublish } = require('../src/mqtt');

// ── a homemade certificate, like the one inside a real robot ──
const der = (tag, ...parts) => { const b = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p)))); const n = b.length; const len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]; return Buffer.concat([Buffer.from([tag, ...len]), b]); };
function certificate(bits = 2048, cn = 'Roomba') {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  const alg = der(0x30, der(6, Buffer.from('2a864886f70d01010b', 'hex')), der(5));
  const name = der(0x30, der(0x31, der(0x30, der(6, [0x55, 4, 3]), der(12, cn))));
  const tbs = der(0x30, der(0xa0, der(2, [2])), der(2, [1]), alg, name, der(0x30, der(0x17, '200101000000Z'), der(0x17, '400101000000Z')), name, publicKey.export({ type: 'spki', format: 'der' }));
  const cert = der(0x30, tbs, alg, der(3, [0], crypto.sign('sha256', tbs, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}

class FakeRobot {
  constructor({ blid = '3167C41091720660', password = ':1:1500000000:abcDEF1234567890', sku = 'R675020', speed = 1, ciphers = 'AES128-SHA256:@SECLEVEL=0', tick = 100, state, bits, cn, quiet = false } = {}) {
    Object.assign(this, { blid, password, sku, ciphers, bits, cn, quiet });
    this.brain = new PretendRobot({ speed, tick, state }); this.pairing = false; this.socket = null; this.refused = 0; this.wifi = [];
  }
  async start() {
    this.server = tls.createServer({ ...certificate(this.bits, this.cn), ciphers: this.ciphers, minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2' }, (s) => this._meet(s));
    this.server.on('tlsClientError', () => {});
    await new Promise((r) => this.server.listen(0, r)); // 'localhost' can mean either kind of address
    this.port = this.server.address().port;
    this.udp = dgram.createSocket('udp4');
    this.udp.on('message', (m, from) => { if (m.toString() === 'irobotmcs' && !this.quiet) this.udp.send(JSON.stringify({ ver: '3', hostname: `Roomba-${this.blid}`, robotname: 'Rosie', ip: '127.0.0.1', mac: '70:66:55:00:00:01', sw: '3.5.62', sku: this.sku, nc: 0, proto: 'mqtt', cap: { ota: 1, eco: 1, svcConf: 1 } }), from.port, from.address); });
    await new Promise((r) => this.udp.bind(0, '127.0.0.1', r));
    this.udpPort = this.udp.address().port;
    this.brain.on('say', (rep) => this._say(rep));
    this.brain.begin();
    return this;
  }
  stop() { this.brain.end(); this.udp.close(); if (this.socket) this.socket.destroy(); this.server.close(); }
  _say(rep) { if (this.socket) this.socket.write(publishPacket(`$aws/things/${this.blid}/shadow/update`, JSON.stringify({ state: { reported: rep } }))); }
  _meet(s) {
    s.on('error', () => {});
    const reader = new Reader();
    let raw = Buffer.alloc(0), talking = false;
    s.on('data', (d) => {
      if (!talking) {
        raw = Buffer.concat([raw, d]);
        if (raw[0] === 0xf0) {
          if (raw.length < 2 + raw[1]) return;
          if (!this.pairing) { s.write(Buffer.from('f005efcc3b2903', 'hex')); return; }
          if (raw[1] > 5) this.password = raw.subarray(7, 2 + raw[1]).toString(); // being given a new one (Wi-Fi setup)
          const pw = Buffer.from(this.password);
          s.write(Buffer.from([0xf0, 5 + pw.length])); // in two pieces, like some real ones do
          setTimeout(() => s.write(Buffer.concat([Buffer.from('efcc3b2900', 'hex'), pw])), 20);
          raw = Buffer.alloc(0);
          return;
        }
        // a Roomba 675 won't wait for the rest of a hello that arrives in bits
        let need = 0, mul = 1, i = 1, b; do { b = d[i++]; need += (b & 127) * mul; mul *= 128; } while (b & 128);
        if (d.length < i + need) { this.refused++; return; }
        talking = true;
      }
      for (const p of reader.push(d)) {
        if (p.type === 1) {
          const b = p.body; let o = 10; const next = () => { const n = b.readUInt16BE(o); const v = b.toString('utf8', o + 2, o + 2 + n); o += 2 + n; return v; };
          const id = next(), user = next(), pass = next();
          this.hello = { proto: b.toString('utf8', 2, 6), level: b[6], flags: b[7], id, user };
          if (this.socket && !this.socket.destroyed) { this.refused++; s.destroy(); return; }   // one app at a time
          if (user !== this.blid || pass !== this.password) { s.end(Buffer.from([0x20, 2, 0, 4])); return; }
          this.socket = s; s.on('close', () => { if (this.socket === s) this.socket = null; });
          s.write(Buffer.from([0x20, 2, 0, 0]));
          const all = this.brain.state, keys = Object.keys(all);
          for (let k = 0; k < keys.length; k += 5) this._say(Object.fromEntries(keys.slice(k, k + 5).map((x) => [x, all[x]]))); // it introduces itself bit by bit
        } else if (p.type === 3) { const m = readPublish(p); if (m.topic === 'wifictl') this.wifi.push(JSON.parse(m.payload)); this.brain.hear(m.topic, m.payload.toString()); } else if (p.type === 12) s.write(Buffer.from([0xd0, 0]));
      }
    });
  }
}

module.exports = { FakeRobot, certificate, packet };
