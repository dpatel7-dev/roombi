'use strict';
// One Roomba: stays connected to it, keeps track of what it says, and turns that
// into plain words ("Cleaning, 12 minutes in"). Emits 'change' whenever anything's new.

const { EventEmitter } = require('events');
const { Mqtt } = require('./mqtt');
const { find } = require('./find');
const { explain } = require('./errors');
const { features } = require('./models');

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
/** Lay new facts over the old ones. */
function merge(into, more) {
  for (const [k, v] of Object.entries(more)) {
    if (k === '__proto__' || k === 'constructor') continue;
    if (isObj(v) && isObj(into[k])) merge(into[k], v); else into[k] = v;
  }
  return into;
}

const NOT_READY = { 2: 'It\'s not on flat ground. Move it to flat floor.', 15: 'The battery is too low. Let it charge for a while first.', 31: 'The water tank is empty. Fill it first.', 39: 'It\'s still thinking. Try again in a minute.', 48: 'Something is blocking it. Move it to open floor.' };

/** From the robot's raw state to what a person would say it's doing. */
function describe(st, online) {
  const ms = st.cleanMissionStatus || {};
  const phase = ms.phase || '', cycle = ms.cycle || 'none';
  const battery = typeof st.batPct === 'number' ? st.batPct : null;
  const error = explain(ms.error);
  const job = cycle !== 'none';
  let doing;
  if (!online) doing = 'offline';
  else if (error && phase !== 'run') doing = 'stuck';
  else if (phase === 'stuck') doing = 'stuck';
  else if (phase === 'run' || phase === 'new' || phase === 'resume') doing = cycle === 'spot' ? 'spot' : 'cleaning';
  else if (/^hm/.test(phase)) doing = 'homing';
  else if (phase === 'evac') doing = 'emptying';
  else if (phase === 'charge' || phase === 'recharge') doing = job ? 'refuelling' : battery === 100 ? 'ready' : 'charging';
  else if (phase === 'pause' || (phase === 'stop' && job)) doing = 'paused';
  else if (phase === 'chargingerror') doing = 'unplugged';
  else doing = 'stopped';
  return {
    doing, phase, cycle, battery, error: doing === 'stuck' ? (error || explain(17)) : null,
    docked: ['ready', 'charging', 'refuelling', 'emptying'].includes(doing),
    moving: ['cleaning', 'spot', 'homing'].includes(doing),
    minutes: Number(ms.mssnM) || 0, area: Number(ms.sqft) || 0,
    startedBy: ms.initiator || 'none', notReady: Number(ms.notReady) || 0,
    notReadyWhy: ms.notReady ? NOT_READY[ms.notReady] || `It says it isn't ready yet (number ${ms.notReady}).` : null,
    bin: st.bin ? { full: !!st.bin.full, present: st.bin.present !== false } : { full: false, present: true },
    pose: st.pose && st.pose.point ? { x: st.pose.point.x, y: st.pose.point.y, a: st.pose.theta || 0 } : null,
    wifi: st.signal ? st.signal.rssi : null,
  };
}

const WAITS = [1500, 3000, 6000, 12000, 25000];

class Robot extends EventEmitter {
  /** cfg: { id, password, ip, name, sku, profile, port }   link(cfg): makes the connection (tests and the pretend robot swap it) */
  constructor(cfg, { link, search } = {}) {
    super();
    this.cfg = { ...cfg };
    this.state = cfg.lastState ? structuredClone(cfg.lastState) : {};
    this.online = false; this.problem = null; this.tries = 0; this.on_ = false; this.lastHeard = 0;
    this.link = link || ((c) => new Mqtt({ host: c.ip, port: c.port || 8883, username: c.id, password: c.password, profile: c.profile || 0 }));
    this.search = search || ((id) => find({ only: id, timeout: 4000 }));
  }
  get id() { return this.cfg.id; }
  get sku() { return this.state.sku || this.cfg.sku || ''; }
  get name() { return this.state.name || this.cfg.name || 'Roomba'; }
  get features() { return features(this.state, this.sku); }
  get now() { return describe(this.state, this.online); }

  start() { if (this.on_) return; this.on_ = true; this._connect(); }
  stop() { this.on_ = false; clearTimeout(this.timer); if (this.wire) this.wire.end(); this.wire = null; this.online = false; }
  /** Try again right now (after "it's in use by another app", say). */
  poke() { if (this.on_ && !this.online && !this.busy) { clearTimeout(this.timer); this.tries = 0; this._connect(); } }

  async _connect() {
    if (!this.on_ || this.busy) return;
    this.busy = true;
    const wire = this.link(this.cfg);
    wire.on('message', (topic, payload) => this._hear(payload));
    wire.on('close', () => { if (this.wire !== wire) return; this.wire = null; this.online = false; this.problem = 'EGONE'; this.emit('change', 'offline'); this._later(); });
    try {
      if (!this.cfg.ip && !this.cfg.pretend) throw Object.assign(new Error('Still looking for it on your Wi-Fi.'), { code: 'ELOOKING' });
      await wire.connect();
      if (!this.on_) { wire.end(); return; }
      this.wire = wire; this.online = true; this.problem = null; this.tries = 0;
      if (wire.profile !== undefined && wire.profile !== this.cfg.profile) { this.cfg.profile = wire.profile; this.emit('settings'); }
      this.emit('change', 'online');
    } catch (e) {
      this.online = false; this.tries++;
      this.problem = e.code || 'EUNKNOWN'; this.problemText = e.message;
      this.emit('change', 'problem');
      if (!this.cfg.ip || this.tries === 2 || this.tries % 6 === 0) await this._whereDidItGo();
      this._later();
    } finally { this.busy = false; }
  }
  _later() { clearTimeout(this.timer); if (this.on_) this.timer = setTimeout(() => this._connect(), WAITS[Math.min(this.tries, WAITS.length - 1)]); }
  /** Routers hand out new addresses now and then. Look for the same robot at a new one. */
  async _whereDidItGo() {
    const hit = (await this.search(this.id).catch(() => [])).find((r) => r.blid === this.id);
    if (hit && hit.ip && hit.ip !== this.cfg.ip) { this.cfg.ip = hit.ip; this.tries = 0; this.emit('settings'); }
  }

  _hear(payload) {
    let j; try { j = JSON.parse(payload.toString()); } catch { return; }
    const rep = j && j.state && j.state.reported;
    if (!isObj(rep)) return;
    this.lastHeard = Date.now();
    const before = JSON.stringify(this.now);
    merge(this.state, rep);
    if (rep.lastCommand && rep.lastCommand.regions) this.emit('rooms', rep.lastCommand);
    this.emit('heard', rep);
    this.emit('change', JSON.stringify(this.now) === before ? 'detail' : 'doing');
  }

  _need() { if (!this.wire || !this.online) throw new Error(`${this.name} isn't connected right now.`); }
  send(command, extra = {}) { this._need(); this.wire.publish('cmd', JSON.stringify({ command, time: Math.floor(Date.now() / 1000), initiator: 'localApp', ...extra })); }
  set(state) { this._need(); this.wire.publish('delta', JSON.stringify({ state })); merge(this.state, structuredClone(state)); this.emit('change', 'detail'); }

  /** Wait until test(now) is true. → true, or false after `ms`. */
  until(test, ms = 10000, signal) {
    return new Promise((resolve) => {
      if (test(this.now)) return resolve(true);
      const done = (v) => { clearTimeout(t); this.removeListener('change', look); if (signal) signal.removeEventListener('abort', gone); resolve(v); };
      const look = () => { if (test(this.now)) done(true); };
      const gone = () => done(false);
      const t = setTimeout(() => done(false), ms);
      this.on('change', look);
      if (signal) { if (signal.aborted) return done(false); signal.addEventListener('abort', gone, { once: true }); }
    });
  }

  // ── the buttons ──
  async clean(extra) {
    const n = this.now;
    if (n.doing === 'cleaning' && !extra) return;
    if ((n.doing === 'paused' || n.doing === 'stuck') && n.cycle !== 'none' && !extra) return this.send('resume');
    if (n.notReady && n.doing !== 'stuck') throw new Error(n.notReadyWhy);
    this.send('start', extra);
  }
  pause() { this.send('pause'); }
  resume() { this.send('resume'); }
  stopCleaning() { this.send('stop'); }
  /** Send it home. A moving robot has to stop first or it ignores "go home". */
  async home() {
    const n = this.now;
    if (n.docked || n.doing === 'homing') return;
    if (n.moving) { this.send('pause'); await this.until((x) => !x.moving, 10000); }
    this.send('dock');
  }
  beep() { if (this.now.docked) throw new Error('A Roomba can only beep when it\'s off its dock.'); this.send('find'); }
  /** Spot isn't an official Wi-Fi command. Some models obey it; find out, and remember. → did it work? */
  async spot() {
    this.send('spot');
    const ok = await this.until((n) => n.cycle === 'spot' || n.doing === 'spot' || n.doing === 'cleaning', 9000);
    if (this.cfg.spot !== ok) { this.cfg.spot = ok; this.emit('settings'); }
    return ok;
  }
  empty() { this.send('evac'); }
  restart() { this.send('reset'); }

  // ── its settings ──
  rename(name) { name = String(name || '').trim().slice(0, 30); if (!name) throw new Error('Type a name first.'); this.cfg.name = name; this.set({ name }); this.emit('settings'); }
  choose(key, value) {
    const S = {
      passes: { auto: { noAutoPasses: false, twoPass: false }, one: { noAutoPasses: true, twoPass: false }, two: { noAutoPasses: true, twoPass: true } },
      power: { auto: { carpetBoost: true, vacHigh: false }, high: { carpetBoost: false, vacHigh: true }, low: { carpetBoost: false, vacHigh: false } },
      edge: { on: { openOnly: false }, off: { openOnly: true } },
      binPause: { on: { binPause: true }, off: { binPause: false } },
      eco: { on: { ecoCharge: true }, off: { ecoCharge: false } },
      weekOff: { on: { schedHold: true }, off: { schedHold: false } },
    };
    if (!Object.hasOwn(S, key) || !Object.hasOwn(S[key], value)) throw new Error('That setting doesn\'t exist.');
    this.set(S[key][value]);
  }
  get choices() {
    const s = this.state;
    return {
      passes: s.noAutoPasses ? (s.twoPass ? 'two' : 'one') : 'auto', power: s.vacHigh ? 'high' : s.carpetBoost ? 'auto' : 'low',
      edge: s.openOnly ? 'off' : 'on', binPause: s.binPause ? 'on' : 'off', eco: s.ecoCharge ? 'on' : 'off', weekOff: s.schedHold ? 'on' : 'off',
    };
  }

  /** The timetable saved inside the robot: 7 days from Sunday, each null or 'HH:MM'. */
  get week() {
    const out = Array(7).fill(null);
    const p2 = (n) => String(n).padStart(2, '0');
    const a = this.state.cleanSchedule;
    if (a && Array.isArray(a.cycle)) a.cycle.forEach((c, i) => { if (i < 7 && c && c !== 'none') out[i] = `${p2(a.h[i])}:${p2(a.m[i])}`; });
    else for (const s of this.state.cleanSchedule2 || []) if (s && s.enabled && s.start) for (const d of s.start.day || []) if (d >= 0 && d < 7 && !out[d]) out[d] = `${p2(s.start.hour)}:${p2(s.start.min)}`;
    return out;
  }
  setWeek(days) {
    if (!Array.isArray(days) || days.length !== 7) throw new Error('A week has 7 days.');
    const t = days.map((d) => { if (!d) return null; const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(d); if (!m) throw new Error(`"${d}" isn't a time.`); return [+m[1], +m[2]]; });
    const old = this.state.cleanSchedule || { h: [], m: [] };
    if (Array.isArray(this.state.cleanSchedule2) && !this.state.cleanSchedule) {
      // keep anything fancier than "clean everything" that iRobot's app put there
      const fancy = this.state.cleanSchedule2.filter((s) => s.cmd && (s.cmd.regions || s.cmd.params));
      const byTime = new Map();
      t.forEach((x, d) => { if (x) { const k = x.join(':'); byTime.set(k, [...(byTime.get(k) || []), d]); } });
      this.set({ cleanSchedule2: [...fancy, ...[...byTime].map(([k, day]) => ({ enabled: true, type: 0, start: { day, hour: +k.split(':')[0], min: +k.split(':')[1] }, cmd: { command: 'start' } }))] });
    } else this.set({ cleanSchedule: { cycle: t.map((x) => (x ? 'start' : 'none')), h: t.map((x, i) => (x ? x[0] : (old.h || [])[i] || 9)), m: t.map((x, i) => (x ? x[1] : (old.m || [])[i] || 0)) } });
  }

  /** Everything the app shows about this robot. Never includes its password. */
  view() {
    const s = this.state, n = s.netinfo || {};
    const ip = typeof n.addr === 'number' ? [n.addr >>> 24, (n.addr >>> 16) & 255, (n.addr >>> 8) & 255, n.addr & 255].join('.') : n.addr;
    return {
      id: this.id, name: this.name, sku: this.sku, features: this.features, online: this.online, problem: this.online ? null : this.problem, now: this.now,
      choices: this.choices, week: this.week, spot: this.cfg.spot, pretend: !!this.cfg.pretend, rooms: this.cfg.rooms || [],
      about: { software: s.softwareVer || this.cfg.software || '', ip: this.cfg.ip || ip || '', mac: this.cfg.mac || (s.hwPartsRev || {}).wlan0HwAddr || '', battery: s.batteryType || '', signal: s.signal || null },
      life: { run: s.bbrun || null, jobs: s.bbmssn || null, charge: s.bbchg || null, charge3: s.bbchg3 || null, switches: s.bbswitch || null },
    };
  }
}

module.exports = { Robot, merge, describe };
