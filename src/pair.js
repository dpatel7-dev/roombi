'use strict';
// Every Roomba has its own secret password. It only tells you when someone is
// standing next to it holding its buttons, which is how it knows you're allowed.
//
// Two ways to get it:
//   askRobot()   hold the two small buttons, and the robot tells us (600, 800, 900, e series)
//   askCloud()   sign in to iRobot once, and iRobot tells us (i, j, s series, or if the buttons won't work)

const { dialAny } = require('./mqtt');

const MAGIC = Buffer.from('efcc3b2900', 'hex');
const ASK = Buffer.concat([Buffer.from([0xf0, 0x05]), MAGIC]);

/** Read the robot's answer. → { password } | { refused: true } | null (not all here yet) */
function readAnswer(data) {
  if (data.length < 2) return null;
  if (data[0] !== 0xf0) return { refused: true };
  const n = data[1];
  if (data.length < 2 + n) return null;
  const body = data.subarray(2, 2 + n);
  if (body.length <= MAGIC.length) return { refused: true };
  const password = body.subarray(MAGIC.length).toString('utf8').replace(/\0+$/, '');
  return password ? { password } : { refused: true };
}

/** Ask once. → the password, or null if the robot isn't listening for it (buttons not held). */
async function askRobot(ip, { port = 8883, timeout = 5000 } = {}) {
  const { socket } = await dialAny(ip, port, 1, timeout);
  return new Promise((resolve) => {
    let data = Buffer.alloc(0);
    const done = (v) => { clearTimeout(t); socket.removeAllListeners(); socket.on('error', () => {}); socket.destroy(); resolve(v); };
    const t = setTimeout(() => done(null), timeout);
    socket.on('data', (d) => {
      data = Buffer.concat([data, d]);
      const a = readAnswer(data);
      if (a) done(a.password || null);
    });
    socket.on('error', () => done(null));
    socket.on('close', () => done(null));
    socket.write(ASK);
  });
}

/** Keep asking until the buttons are pressed. onTry(n, problem) tells you how it's going. */
async function waitForPassword(ip, { timeout = 150000, every = 1500, signal, onTry = () => {}, port } = {}) {
  const end = Date.now() + timeout;
  for (let n = 1; Date.now() < end; n++) {
    if (signal && signal.aborted) return null;
    let problem = null;
    try {
      const pw = await askRobot(ip, { port });
      if (pw) return pw;
    } catch (e) { problem = e.code || e.message; }
    onTry(n, problem);
    await new Promise((r) => { const t = setTimeout(r, every); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
  }
  return null;
}

/**
 * Sign in to iRobot and list your robots with their passwords. The email and
 * password go straight to iRobot, are used once, and are never saved.
 */
async function askCloud(email, password, { country = 'US', fetch: f = globalThis.fetch } = {}) {
  const get = async (url, opts) => {
    let r;
    try { r = await f(url, { ...opts, signal: AbortSignal.timeout(20000) }); } catch { throw new Error('Couldn\'t reach iRobot. Check your internet and try again.'); }
    try { return await r.json(); } catch { throw new Error(`iRobot answered with something odd (${r.status}). Try again in a few minutes.`); }
  };
  const d = await get(`https://disc-prod.iot.irobotapi.com/v1/discover/endpoints?country_code=${encodeURIComponent(country)}`);
  const key = d.gigya && d.gigya.api_key;
  if (!key) throw new Error('iRobot has changed how signing in works. Use the buttons on the robot instead.');
  const gigya = `https://accounts.${d.gigya.datacenter_domain || 'us1.gigya.com'}`;
  const newest = Object.keys(d.deployments || {}).sort().reverse().map((k) => d.deployments[k]).find((x) => x && x.httpBase);
  const base = (newest && newest.httpBase) || d.httpBase || 'https://unauth2.prod.iot.irobotapi.com';
  const g = await get(`${gigya}/accounts.login`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ apiKey: key, targetEnv: 'mobile', loginID: email, password, format: 'json' }).toString(),
  });
  if (g.errorCode || !g.UID) throw new Error(/password|login/i.test(g.errorMessage || g.errorDetails || '') || g.errorCode === 403042 ? 'iRobot says that email or password is wrong.' : `iRobot said no: ${g.errorDetails || g.errorMessage || 'no reason given'}`);
  const r = await get(`${base}/v2/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ app_id: 'ANDROID-C7FB240E-DF34-42D7-AE4E-A8C17079A294', assume_robot_ownership: 0, gigya: { signature: g.UIDSignature, timestamp: g.signatureTimestamp, uid: g.UID } }),
  });
  if (!r.robots) throw new Error('iRobot signed you in but didn\'t list any robots.');
  return Object.entries(r.robots).map(([blid, x]) => ({ blid, name: x.name || 'Roomba', password: x.password, sku: x.sku || '', software: x.softwareVer || '' }));
}

module.exports = { askRobot, waitForPassword, askCloud, readAnswer, MAGIC, ASK };
