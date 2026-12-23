'use strict';
// Putting a Roomba on your Wi-Fi without iRobot's app. The robot makes a little
// Wi-Fi of its own ("Roomba-..." or "iRobot-..."); once this computer has joined
// it, we tell the robot your home Wi-Fi's name and password, and it moves over.
//
// The steps come from github.com/kumy/Roomba-Wifi-Initial-Provisioning.

const crypto = require('crypto');
const { dialAny, Mqtt } = require('./mqtt');
const { find } = require('./find');
const { MAGIC, readAnswer } = require('./pair');

const ROBOT = '192.168.10.1'; // where a Roomba lives on its own little Wi-Fi

function newPassword(now = Date.now()) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return `:1:${Math.floor(now / 1000)}:${Array.from(crypto.randomBytes(16), (b) => abc[b % abc.length]).join('')}`;
}

/** The messages, in order: [topic, state] */
function messages({ ssid, pass, timezone, country, now = Date.now(), offset = -new Date(now).getTimezoneOffset() }) {
  return [
    ['delta', { timezone }],
    ['wifictl', { ntphosts: '0.irobot.pool.ntp.org 1.irobot.pool.ntp.org 2.irobot.pool.ntp.org 3.irobot.pool.ntp.org' }],
    ['delta', { country }],
    ['delta', { cloudEnv: 'prod' }],
    ['wifictl', { wlcfg: { pass, sec: 7, ssid: Buffer.from(ssid, 'utf8').toString('hex').toUpperCase() } }],
    ['wifictl', { utctime: Math.floor(now / 1000) }],
    ['wifictl', { localtimeoffset: offset }],
    ['wifictl', { chkssid: true }],
    ['wifictl', { wactivate: true }],
    ['wifictl', { get: 'netinfo' }],
    ['wifictl', { uap: false }],
  ];
}

/** Are we on the robot's own Wi-Fi right now? → the robot, or null */
async function onRobotWifi({ host = ROBOT, port } = {}) {
  const [r] = await find({ ip: host, timeout: 2500, ...(port ? { port } : {}) });
  return r || null;
}

async function setPassword(host, password, { port = 8883 } = {}) {
  const { socket } = await dialAny(host, port, 1, 8000);
  const body = Buffer.concat([MAGIC, Buffer.from(password)]);
  return new Promise((resolve, reject) => {
    let data = Buffer.alloc(0);
    const end = (err) => { clearTimeout(t); socket.removeAllListeners(); socket.on('error', () => {}); socket.destroy(); err ? reject(err) : resolve(); };
    const t = setTimeout(() => end(new Error('The robot didn\'t accept a new password. Hold its two small buttons again until it plays a tune, then retry.')), 8000);
    socket.on('data', (d) => { data = Buffer.concat([data, d]); const a = readAnswer(data); if (a) end(a.password === password ? null : new Error('The robot answered with a different password. Hold its two small buttons again, then retry.')); });
    socket.on('error', end);
    socket.on('close', () => end(new Error('The robot hung up. Hold its two small buttons again, then retry.')));
    socket.write(Buffer.concat([Buffer.from([0xf0, body.length]), body]));
  });
}

/** Do the whole thing. → { blid, password } */
async function joinWifi({ ssid, pass, timezone, country = 'US', blid, host = ROBOT, port = 8883, gap = 900, onStep = () => {} }) {
  if (!ssid) throw new Error('Type your Wi-Fi\'s name.');
  if (!pass || pass.length < 8) throw new Error('Wi-Fi passwords have at least 8 characters.');
  onStep('secret');
  const password = newPassword();
  await setPassword(host, password, { port });
  onStep('talking');
  const c = new Mqtt({ host, port, username: blid, password, profile: 1 });
  await c.connect();
  for (const [topic, state] of messages({ ssid, pass, timezone, country })) {
    if (!c.open) break; // it switches networks as soon as it can: that's the goal
    c.publish(topic, JSON.stringify({ state }));
    await new Promise((r) => setTimeout(r, gap));
  }
  c.end();
  onStep('moving');
  return { blid, password };
}

module.exports = { joinWifi, onRobotWifi, messages, newPassword, setPassword, ROBOT };
