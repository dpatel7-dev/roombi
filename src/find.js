'use strict';
// Finding Roombas on your home network.
//
//   1. Shout "irobotmcs". Every Wi-Fi Roomba nearby shouts back who it is.
//   2. Nobody? Some routers don't pass shouts along. Go to every address on the network
//      and ask it in person.
//   3. Still nobody? Look for something with a Roomba's front door (port 8883) that isn't
//      answering, and count who else is there. That tells us what's wrong.

const dgram = require('dgram');
const dns = require('dns');
const fs = require('fs');
const net = require('net');
const os = require('os');
const { execFile } = require('child_process');

const PORT = 5678, DOOR = 8883;
const HELLO = Buffer.from('irobotmcs');
const NAME = /^(roomba|irobot)-([a-z0-9]{8,40})/i;
const IROBOT = /^(50:14:79|4c:b9:ea|80:a5:89|dc:f5:05|20:4e:f6)/; // the first half of a Roomba's hardware address

const toInt = (ip) => ip.split('.').reduce((a, b) => (a << 8 >>> 0) + (+b), 0) >>> 0;
const toIp = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Your computer's own home networks: [{ name, ip, mask, broadcast, first, count, kind }] */
function networks(list = os.networkInterfaces()) {
  const out = [];
  for (const [name, addrs] of Object.entries(list)) {
    for (const a of addrs || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      const ip = toInt(a.address), mask = toInt(a.netmask);
      const kind = /vethernet|virtual|docker|vmnet|vboxnet|br-|veth|wsl/i.test(name) ? 'virtual' : /tailscale|zerotier|wireguard|nord|proton|mullvad|openvpn|\bvpn|^(tun|tap|utun|wg|ppp|zt)\d*/i.test(name) || a.netmask === '255.255.255.255' ? 'vpn' : 'home';
      out.push({ name, ip: a.address, mask: a.netmask, broadcast: toIp((ip | ~mask) >>> 0), first: (ip & mask) >>> 0, count: (~mask >>> 0) + 1, kind });
    }
  }
  // real home addresses first; VPN and virtual machine adapters after
  const rank = (n) => (/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(n.ip) ? 0 : 1) + (n.kind === 'home' ? 0 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Every address worth asking on a network. A huge one: only the 254 around this computer. */
function doors(n) {
  let first = n.first, count = n.count;
  if (count > 1024) { first = (toInt(n.ip) & 0xffffff00) >>> 0; count = 256; }
  const out = [];
  for (let i = 1; i < count - 1; i++) { const ip = toIp((first + i) >>> 0); if (ip !== n.ip || n.self) out.push(ip); }
  return out;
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

/** Who else is on the network, from this computer's own notes: Map ip → hardware address */
function neighbours() {
  const tidy = (m) => m.toLowerCase().replace(/-/g, ':').split(':').map((x) => x.padStart(2, '0')).join(':');
  const good = (m) => m !== '00:00:00:00:00:00' && m !== 'ff:ff:ff:ff:ff:ff' && !/^(01:00:5e|33:33)/.test(m);
  return new Promise((resolve) => {
    const out = new Map();
    const add = (text, re) => { for (const m of text.matchAll(re)) { const mac = tidy(m[2]); if (good(mac)) out.set(m[1], mac); } resolve(out); };
    if (process.platform === 'linux') { try { return add(fs.readFileSync('/proc/net/arp', 'utf8'), /^(\d+\.\d+\.\d+\.\d+)\s+\S+\s+0x[2-9a-f]\s+([0-9a-f:]{17})/gmi); } catch { return resolve(out); } }
    return execFile('arp', process.platform === 'win32' ? ['-a'] : ['-an'], { windowsHide: true, timeout: 5000 }, (e, text) => add(String(text || ''), /\(?(\d+\.\d+\.\d+\.\d+)\)?\s+(?:at\s+)?((?:[0-9a-f]{1,2}[:-]){5}[0-9a-f]{1,2})/gi));
  });
}

/** Is there a door at this address, and is it open? */
const knock = (ip, port, ms) => new Promise((resolve) => { const s = net.connect({ host: ip, port }); const end = (v) => { s.destroy(); resolve(v); }; s.setTimeout(ms, () => end(false)); s.once('connect', () => end(true)); s.once('error', () => end(false)); });

/** Something has a Roomba's door but doesn't say its name. Try the name on its certificate, and what the router calls it. */
async function guessName(ip, port) {
  const names = [];
  try { const { dialAny } = require('./mqtt'); const { socket } = await dialAny(ip, port, 1, 4000); names.push(((socket.getPeerCertificate() || {}).subject || {}).CN); socket.on('error', () => {}); socket.destroy(); } catch { /* not that either */ }
  try { names.push(...await Promise.race([dns.promises.reverse(ip), wait(2500).then(() => [])])); } catch { /* the router doesn't know */ }
  for (const n of names) { const m = NAME.exec(String(n || '')); if (m) return m[2]; }
  return null;
}

/**
 * find({ timeout, ip, deep, only, onFound, onStep, onReport }) → [robots]
 *   ip      ask only this address
 *   deep    'auto': go door to door if nobody answers the shout.  true: always.  false: never
 *   onStep('shout' | 'doors' | 'look')
 *   onReport({ networks: [{ name, ip, kind, asked }], others, suspects: [{ ip, mac }] }) after going door to door
 */
async function find({ timeout = 4000, ip = null, deep = false, only = null, onFound = () => {}, onStep = () => {}, onReport = () => {}, port = PORT, listen = PORT, door = DOOR, nets = networks() } = {}) {
  const seen = new Map(), socks = [];
  let done; const enough = new Promise((r) => { done = r; });
  const hear = (msg, from) => {
    const r = parse(msg);
    if (!r || seen.has(r.blid)) return;
    r.ip = from.address || r.ip;
    seen.set(r.blid, r); onFound(r);
    if (ip || (only && r.blid === only)) done();
  };
  // One ear on 5678, because some robots only answer there; one on any free port; and one tied
  // to each network, so a VPN or a virtual machine's network can't swallow the question.
  const ear = (address, p) => new Promise((resolve) => {
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('message', hear);
    s.on('error', () => { try { s.close(); } catch { /* closed */ } resolve(null); });
    s.bind(p, address, () => { try { s.setBroadcast(true); } catch { /* fine */ } s.net = address; socks.push(s); resolve(s); });
  });
  await Promise.all([ear(undefined, listen), ear(undefined, 0), ...(ip ? [] : nets.slice(0, 6).map((n) => ear(n.ip, 0)))]);
  const say = (to, from) => { for (const s of socks) { if (from && s.net && s.net !== from) continue; try { s.send(HELLO, 0, HELLO.length, port, to, () => {}); } catch { /* that network is down */ } } };
  const shout = () => { if (ip) return say(ip); say('255.255.255.255'); for (const n of nets) say(n.broadcast, n.ip); return undefined; };

  try {
    onStep('shout');
    shout(); const again = [setTimeout(shout, 700), setTimeout(shout, 1900)];
    await Promise.race([enough, wait(timeout)]); again.forEach(clearTimeout);
    if (ip || !deep || (deep === 'auto' && seen.size)) return [...seen.values()];

    onStep('doors');
    const rounds = nets.filter((n) => n.kind !== 'vpn').slice(0, 3).map((n) => ({ n, list: doors(n) }));
    if (!rounds.length) rounds.push(...nets.slice(0, 1).map((n) => ({ n, list: doors(n) })));
    for (let turn = 0; turn < 2 && !(only && seen.has(only)); turn++) {
      for (const { n, list } of rounds) for (let i = 0; i < list.length; i++) { say(list[i], n.ip); if (i % 8 === 7) await wait(20); }
      await Promise.race([enough, wait(1800)]);
    }
    if (seen.size) return [...seen.values()];

    onStep('look');
    const all = rounds.flatMap((r) => r.list), suspects = new Map();
    let next = 0;
    await Promise.all(Array.from({ length: 64 }, async () => { while (next < all.length) { const a = all[next++]; if (await knock(a, door, 900)) suspects.set(a, null); } }));
    const others = await neighbours(), here = new Set(all);
    for (const [a, mac] of others) if (here.has(a) && (suspects.has(a) || IROBOT.test(mac))) suspects.set(a, mac);
    for (const a of [...suspects.keys()].slice(0, 8)) {
      say(a);
      const blid = await guessName(a, door);
      if (blid && !seen.has(blid)) { const r = { blid, name: 'Roomba', ip: a, mac: suspects.get(a) || '', sku: '', software: '', proto: 'mqtt', cap: {}, ver: '' }; seen.set(blid, r); onFound(r); suspects.delete(a); }
    }
    onReport({ networks: nets.map((n) => ({ name: n.name, ip: n.ip, kind: n.kind, asked: (rounds.find((r) => r.n === n) || { list: [] }).list.length })), others: [...others.keys()].filter((a) => here.has(a)).length, suspects: [...suspects].map(([a, mac]) => ({ ip: a, mac })) });
    return [...seen.values()];
  } finally { for (const s of socks) try { s.close(); } catch { /* closed */ } }
}

/**
 * Nobody answered: what's the most likely reason?
 *   wsl, chromebook, cloud, container, vm   this isn't a computer on your Wi-Fi
 *   offline      no network at all          vpn    only a VPN
 *   suspect      something looks like one   alone  can't see anyone: a guest network
 *   notthere     everyone's here, but no Roomba: it isn't on this Wi-Fi
 */
function why(report, place = { kind: 'home' }) {
  if (['wsl', 'chromebook', 'cloud', 'container'].includes(place.kind)) return place.kind;
  if (!report || !report.networks.length) return 'offline';
  if (report.suspects.length) return 'suspect';
  if (place.kind === 'vm') return 'vm';
  if (report.networks.every((n) => n.kind !== 'home')) return 'vpn';
  return report.others <= 1 ? 'alone' : 'notthere';
}

module.exports = { find, parse, networks, neighbours, doors, why, PORT, HELLO };
