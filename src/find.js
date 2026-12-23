'use strict';
// Finding Roombas on your home network. You shout "irobotmcs" and every Wi-Fi
// Roomba nearby shouts back who it is.

const dgram = require('dgram');
const os = require('os');

const PORT = 5678;
const HELLO = Buffer.from('irobotmcs');

const toInt = (ip) => ip.split('.').reduce((a, b) => (a << 8 >>> 0) + (+b), 0) >>> 0;
const toIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');

/** Your computer's own home networks: [{ ip, mask, broadcast }] */
function networks(list = os.networkInterfaces()) {
  const out = [];
  for (const [name, addrs] of Object.entries(list)) {
    for (const a of addrs || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal) continue;
      const ip = toInt(a.address), mask = toInt(a.netmask);
      out.push({ name, ip: a.address, mask: a.netmask, broadcast: toIp((ip | ~mask) >>> 0), first: (ip & mask) >>> 0, count: (~mask >>> 0) + 1 });
    }
  }
  // real home addresses first; VPN and virtual machine adapters after
  const home = (n) => (/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(n.ip) ? 0 : 1) + (/vethernet|virtual|docker|vmnet|tailscale|wsl|tun|utun|zt/i.test(n.name) ? 2 : 0);
  return out.sort((a, b) => home(a) - home(b));
}

/** Make sense of a robot's answer (or null if it isn't one). */
function parse(msg) {
  let j;
  try { j = JSON.parse(msg.toString()); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const m = /^(Roomba|iRobot)-([A-Za-z0-9]+)/.exec(j.hostname || '');
  const blid = j.robotid || (m && m[2]);
  if (!blid || !(m || j.robotid)) return null;
  return { blid: String(blid), name: String(j.robotname || 'Roomba').slice(0, 40), ip: j.ip, mac: j.mac, sku: String(j.sku || ''), software: String(j.sw || ''), proto: j.proto || 'mqtt', cap: j.cap || {}, ver: String(j.ver || '') };
}

/**
 * find({ timeout, ip, deep, onFound }) → [robots]
 *   ip     ask only this address
 *   deep   also knock on every door on the network one by one (for routers that block shouting)
 */
function find({ timeout = 4000, ip = null, deep = false, onFound = () => {}, port = PORT, only = null } = {}) {
  return new Promise((resolve) => {
    const seen = new Map();
    const timers = [];
    let sock, finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      try { sock.close(); } catch { /* already closed */ }
      resolve([...seen.values()]);
    };
    const shout = () => {
      const send = (to) => { try { sock.send(HELLO, 0, HELLO.length, port, to, () => {}); } catch { /* that network is down */ } };
      if (ip) return send(ip);
      send('255.255.255.255');
      for (const n of networks()) send(n.broadcast);
    };
    const knock = () => {
      let delay = 0;
      for (const n of networks().slice(0, 3)) {
        if (n.count > 1024) continue;
        for (let i = 1; i < n.count - 1; i++) { const to = toIp((n.first + i) >>> 0); timers.push(setTimeout(() => { try { sock.send(HELLO, 0, HELLO.length, port, to, () => {}); } catch { /* skip */ } }, delay += 3)); }
      }
    };
    const start = () => {
      try { sock.setBroadcast(true); } catch { /* fine */ }
      shout();
      timers.push(setTimeout(shout, 700), setTimeout(shout, 1900));
      if (deep && !ip) knock();
      timers.push(setTimeout(finish, deep ? Math.max(timeout, 7000) : timeout));
    };
    const onMessage = (msg, from) => {
      const r = parse(msg);
      if (!r || seen.has(r.blid)) return;
      r.ip = from.address || r.ip;
      seen.set(r.blid, r);
      onFound(r);
      if (ip || (only && r.blid === only)) finish();
    };
    // robots answer to the port you shouted from; some only answer to 5678 itself
    const open = (bindPort) => {
      sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('message', onMessage);
      sock.once('error', () => { try { sock.close(); } catch { /* closed */ } if (bindPort) open(0); else finish(); });
      sock.bind(bindPort, start);
    };
    open(PORT);
  });
}

module.exports = { find, parse, networks, PORT, HELLO };
