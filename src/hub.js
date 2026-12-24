'use strict';
// The middle of everything. It owns the robots, programs, timetable and history, and
// everything anyone can ask for goes through do(). The window on this computer, your
// phone and the command line all use the same list of actions.

const os = require('os');
const { EventEmitter } = require('events');
const { Robot } = require('./robot');
const { PretendRobot, PretendLink } = require('./pretend');
const P = require('./programs');
const S = require('./schedule');
const C = require('./care');
const F = require('./find');
const Pair = require('./pair');
const Wifi = require('./wifi');
const { model } = require('./models');
const { place } = require('./place');
const VERSION = require('../package.json').version;

const oops = (m, status = 400) => Object.assign(new Error(m), { status });
const PRETEND = 'PRETEND675';

class Hub extends EventEmitter {
  constructor(store, { accounts, minute = 60000, notify = () => {}, service = null, find = F.find, pair = Pair, wifi = Wifi, port, where = place } = {}) {
    super();
    Object.assign(this, { store, accounts, minute, notify, service, _find: find, _pair: pair, _wifi: wifi, robotPort: port, place: where });
    this.robots = new Map(); this.jobs = new Map(); this.runner = null; this.lastRun = null;
    this.setup = { finding: false, found: null, pairing: null, wifi: null };
    this.extra = {}; // the server and the anywhere link add their bits here
    this.settings = { notify: true, phone: false, anywhere: false, relay: '', ...store.get('settings', {}) };
    if (!store.get('programs', null)) store.set('programs', P.STARTERS());
    for (const cfg of store.get('robots', [])) this._add(cfg);
    this.picked = store.get('picked', null);
    this.ticker = setInterval(() => this._tick(), 20000); this.ticker.unref();
  }

  // ── robots ──
  _add(cfg) {
    let link;
    if (cfg.pretend) { this.toy = this.toy || new PretendRobot({ state: cfg.lastState || {}, speed: Number(process.env.ROOMBI_PRETEND_SPEED) || 1 }); link = () => new PretendLink(this.toy); }
    const bot = new Robot({ port: this.robotPort, ...cfg }, { link });
    bot.on('settings', () => this._saveRobots());
    bot.on('rooms', (c) => this._learnRooms(bot, c));
    bot.on('change', (what) => { this._watch(bot); this._changed(what); });
    this.robots.set(cfg.id, bot);
    bot.start();
    return bot;
  }
  _saveRobots() { this.store.set('robots', [...this.robots.values()].map((b) => ({ ...b.cfg, port: undefined, lastState: b.state }))); this.savedAt = Date.now(); }
  bot(id) {
    const b = id ? this.robots.get(id) : this.robots.get(this.picked) || this.robots.values().next().value;
    if (!b) throw oops('There\'s no Roomba set up yet.');
    return b;
  }
  /** iRobot's app tells the robot which rooms to clean by number. When we see one, remember it, so it can be used here. */
  _learnRooms(bot, c) {
    const rooms = bot.cfg.rooms || []; let added = false;
    for (const r of c.regions || []) {
      if (!r || !r.region_id || !c.pmap_id) continue;
      const id = `${c.pmap_id}:${r.region_id}`, map = { pmap_id: c.pmap_id, user_pmapv_id: c.user_pmapv_id };
      const old = rooms.find((x) => x.id === id);
      if (old) { if (old.map.user_pmapv_id !== map.user_pmapv_id && map.user_pmapv_id) { old.map = map; added = true; } } else { rooms.push({ id, region: String(r.region_id), type: r.type || 'rid', name: r.region_name || `Room ${r.region_id}`, map }); added = true; }
    }
    if (added) { bot.cfg.rooms = rooms.slice(-40); this._saveRobots(); }
  }

  // ── history: notice when a clean starts and ends, whoever started it ──
  _watch(bot) {
    const n = bot.now, t = Date.now();
    let j = this.jobs.get(bot.id);
    const working = n.doing === 'cleaning' || n.doing === 'spot';
    if (!j && working) { j = { start: t - n.minutes * 60000, ms: n.minutes * 60000, at: t, stuck: 0, kind: n.doing, by: this.runner && this.runner.now.robot === bot.id ? this.runner.now.name : n.startedBy, battery: n.battery }; this.jobs.set(bot.id, j); }
    if (!j) return;
    if (j.was) j.ms += t - j.at;
    j.at = t; j.was = working; j.minutes = Math.max(j.minutes || 0, n.minutes);
    if (n.doing === 'stuck' && !j.isStuck) { j.stuck++; j.isStuck = true; j.error = n.error && n.error.title; if (!this._running(bot)) this.tell(`${bot.name} needs a hand`, `${n.error ? n.error.title : 'It\'s stuck'}. Open roombi to see how to fix it.`, true); }
    if (n.moving) j.isStuck = false;
    if (['ready', 'charging', 'stopped'].includes(n.doing)) {
      this.jobs.delete(bot.id);
      const minutes = Math.round(Math.max(j.ms / 60000, j.minutes || 0));
      const list = this.store.get('history', []);
      list.push({ robot: bot.id, start: j.start, end: t, minutes, kind: j.kind, by: j.by, stuck: j.stuck, error: j.error || null, home: n.docked, used: j.battery != null && n.battery != null ? Math.max(0, j.battery - n.battery) : null });
      this.store.set('history', list.slice(-400));
      this.store.set('totals', { ...this.store.get('totals', {}), [bot.id]: ((this.store.get('totals', {}))[bot.id] || 0) + 1 });
    }
  }
  _running(bot) { return this.runner && this.runner.now.state === 'running' && this.runner.now.robot === bot.id; }

  care(bot) {
    const all = this.store.get('care', {}), jobs = this.store.get('totals', {})[bot.id] || 0;
    const last = this.store.get('history', []).filter((h) => h.robot === bot.id).pop();
    return C.look(all[bot.id] || { since: bot.cfg.added || Date.now() }, { jobs, lastJob: last ? last.end : 0 });
  }

  // ── telling you things ──
  tell(title, text, urgent = false) {
    const list = this.store.get('notices', []);
    list.push({ at: Date.now(), title, text, urgent });
    this.store.set('notices', list.slice(-40));
    this.emit('notice', { title, text, urgent });
    if (this.settings.notify) this.notify(title, text);
    this._changed('notice');
  }

  _changed(what) {
    if (what !== 'detail' && this.savedAt && Date.now() - this.savedAt > 300000) this._saveRobots();
    if (this.soon) return;
    this.soon = setTimeout(() => { this.soon = null; this.emit('change'); }, 60);
  }

  _tick() {
    const done = this.store.get('ran', {});
    for (const s of S.due(this.store.get('schedules', []), done)) {
      this.store.set('ran', { ...done, [s.id]: s.mark });
      const p = this.store.get('programs', []).find((x) => x.id === s.program), bot = this.robots.get(s.robot);
      if (!p || !bot) continue;
      if (this.runner || bot.now.moving) { this.tell(`Skipped ${p.name}`, `${bot.name} was already busy at ${s.time}.`); continue; }
      this._run(bot, p, 'timetable');
    }
    if (this.runner) this._changed('detail');
  }

  _run(bot, program, by) {
    if (this.runner) throw oops(`${this.runner.now.name} is still running. Stop it first.`);
    const r = new P.Runner(bot, program, { by, minute: this.minute });
    this.runner = r; this.lastRun = null;
    r.on('change', () => this._changed('detail'));
    r.on('tell', (a, b, c) => this.tell(a, b, c));
    r.run().then((end) => { if (this.runner === r) this.runner = null; this.lastRun = end; this._changed('program'); });
    this._changed('program');
    return r;
  }

  /** What a page needs to draw itself. Nothing secret in here. */
  snapshot() {
    const robots = [...this.robots.values()].map((b) => ({ ...b.view(), rooms: (b.cfg.rooms || []).map(({ id, name }) => ({ id, name })), care: this.care(b), pets: !!(this.store.get('care', {})[b.id] || {}).pets }));
    const schedules = this.store.get('schedules', []), nx = S.next(schedules);
    return {
      version: VERSION, computer: os.hostname(), robots, picked: (this.robots.get(this.picked) || this.robots.values().next().value || {}).id || null,
      programs: this.store.get('programs', []).map((p) => ({ ...p, minutes: P.guessMinutes(p) })),
      run: this.runner ? this.runner.now : null, lastRun: this.lastRun,
      schedules, next: nx ? { at: nx.at.getTime(), id: nx.schedule.id } : null,
      history: this.store.get('history', []).slice(-120), notices: this.store.get('notices', []).slice(-12),
      setup: { finding: this.setup.finding, step: this.setup.step, report: this.setup.report, place: this.place(), found: this.setup.found, pairing: this.setup.pairing, wifi: this.setup.wifi },
      settings: { ...this.settings }, account: this.accounts && this.accounts.exists ? { name: this.accounts.me.name, devices: this.accounts.list() } : null,
      ...this.extra,
    };
  }

  /**
   * Do something. `who` is { local: true } for this computer itself. Things that carry
   * a password, or change this computer, only work from here.
   */
  async do(what, a = {}, who = {}) {
    if (!Object.hasOwn(ACTIONS, what)) throw oops('roombi doesn\'t know how to do that.', 404);
    const act = ACTIONS[what];
    if (act.local && !who.local) throw oops('For safety, that only works on the computer roombi is installed on.', 403);
    const r = await act.run.call(this, a && typeof a === 'object' ? a : {}, who);
    this._changed('did');
    return r === undefined ? null : r;
  }

  /** Pressing a button by hand means you've taken over, so a running program steps aside. */
  _takeOver(bot, why) { if (this._running(bot)) this.runner.stop(why); }

  close() { clearInterval(this.ticker); clearTimeout(this.soon); if (this.runner) this.runner.stop('roombi was closed.'); if (this.pairStop) this.pairStop.abort(); try { this._saveRobots(); } catch { /* disk gone */ } for (const b of this.robots.values()) b.stop(); if (this.toy) this.toy.end(); }
}

const a = (run, local = false) => ({ run, local });
const isIp = (s) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s || '') && s.split('.').every((n) => +n < 256);

const ACTIONS = {
  // drive it
  clean: a(async function ({ robot }) { const b = this.bot(robot); await b.clean(); }),
  pause: a(function ({ robot }) { this.bot(robot).pause(); }),
  resume: a(function ({ robot }) { this.bot(robot).resume(); }),
  stop: a(function ({ robot }) { const b = this.bot(robot); this._takeOver(b, 'You pressed Stop.'); b.stopCleaning(); }),
  home: a(async function ({ robot }) { const b = this.bot(robot); this._takeOver(b, 'You sent it home.'); await b.home(); }),
  beep: a(function ({ robot }) { this.bot(robot).beep(); }),
  spot: a(async function ({ robot }) { const b = this.bot(robot); this._takeOver(b, 'You started a spot clean.'); if (!await b.spot()) throw oops(`This Roomba only does spots from its own button. Put it on the mess and press the target button.`); }),
  empty: a(function ({ robot }) { this.bot(robot).empty(); }),
  restart: a(function ({ robot }) { this.bot(robot).restart(); }),
  poke: a(function ({ robot }) { this.bot(robot).poke(); }),
  pick: a(function ({ robot }) { this.picked = this.bot(robot).id; this.store.set('picked', this.picked); }),
  rename: a(function ({ robot, name }) { this.bot(robot).rename(name); }),
  choose: a(function ({ robot, key, value }) { this.bot(robot).choose(key, value); }),
  week: a(function ({ robot, days }) { this.bot(robot).setWeek(days); }),
  nameRoom: a(function ({ robot, id, name }) { const b = this.bot(robot); const r = (b.cfg.rooms || []).find((x) => x.id === id); if (r) { r.name = String(name || r.name).slice(0, 30); this._saveRobots(); } }),
  forget: a(function ({ robot }) {
    const b = this.robots.get(robot); if (!b) return;
    this._takeOver(b, 'The Roomba was removed.'); b.stop(); this.robots.delete(b.id); this.jobs.delete(b.id); if (b.cfg.pretend && this.toy) { this.toy.end(); this.toy = null; }
    this.store.set('schedules', this.store.get('schedules', []).filter((s) => s.robot !== b.id)); this._saveRobots();
  }),
  trouble: a(function ({ kind }) { if (!this.toy) throw oops('That only works on the pretend Roomba.'); this.toy.trouble(kind); }),

  // set it up
  find: a(async function ({ deep, ip }) {
    if (ip && !isIp(ip)) throw oops('An address looks like 192.168.1.42.');
    if (this.setup.finding) return;
    this.setup.finding = true; this.setup.found = []; this._changed('setup');
    const tag = (r) => ({ ...r, cap: undefined, model: model(r.sku), have: this.robots.has(r.blid) });
    this.setup.step = 'shout'; this.setup.report = null; let report = null;
    try {
      const list = await this._find({ deep: ip ? false : deep === false ? false : 'auto', ip: ip || null, onStep: (step) => { this.setup.step = step; this._changed('setup'); }, onReport: (r) => { report = r; }, onFound: (r) => { this.setup.found.push(tag(r)); this._changed('setup'); } });
      this.setup.found = list.map(tag);
      if (!list.length) this.setup.report = ip ? { ip } : { ...(report || { networks: [], others: 0, suspects: [] }), why: F.why(report, this.place()) };
    } finally { this.setup.finding = false; }
    return this.setup.found;
  }),
  pair: a(async function ({ blid, ip }) {
    const hit = (this.setup.found || []).find((r) => r.blid === blid) || (isIp(ip) && /^[A-Za-z0-9]{8,64}$/.test(blid || '') ? { blid, ip, name: 'Roomba', sku: '' } : null);
    if (!hit) throw oops('Look for your Roomba first.');
    if (this.pairStop) this.pairStop.abort();
    const stop = this.pairStop = new AbortController();
    this.setup.pairing = { blid: hit.blid, state: 'waiting', tries: 0, problem: null };
    this._changed('setup');
    this._pair.waitForPassword(hit.ip, { signal: stop.signal, port: this.robotPort, onTry: (tries, problem) => { if (!stop.signal.aborted) { Object.assign(this.setup.pairing, { tries, problem }); this._changed('setup'); } } }).then((password) => {
      if (stop.signal.aborted) return;
      if (!password) { this.setup.pairing.state = 'timeout'; this._changed('setup'); return; }
      this._join({ id: hit.blid, password, ip: hit.ip, name: hit.name, sku: hit.sku, software: hit.software, mac: hit.mac });
      this.setup.pairing.state = 'done'; this._changed('setup');
    });
  }),
  pairStop: a(function () { if (this.pairStop) this.pairStop.abort(); this.setup.pairing = null; }),
  cloud: a(async function ({ email, password, country }) {
    if (!email || !password) throw oops('Type the email and password you use in iRobot\'s app.');
    const list = await this._pair.askCloud(String(email).trim(), String(password), { country: /^[A-Z]{2}$/.test(country || '') ? country : 'US' });
    if (!list.length) throw oops('That iRobot account has no robots in it.');
    const near = await this._find({}), odd = ((this.setup.report || {}).suspects || []);
    let added = 0;
    for (const r of list) { const n = near.find((x) => x.blid === r.blid); if (r.password) { this._join({ id: r.blid, password: r.password, name: r.name, sku: r.sku, software: r.software, ip: n ? n.ip : list.length === 1 && odd.length === 1 ? odd[0].ip : '', mac: n && n.mac }); added++; } }
    if (!added) throw oops('iRobot listed your robots but not their passwords.');
    return { added, near: near.length };
  }, true),
  wifiLook: a(async function () { const r = await this._wifi.onRobotWifi(); return r ? { blid: r.blid, name: r.name, sku: r.sku } : null; }, true),
  wifiJoin: a(async function ({ ssid, pass, blid }) {
    this.setup.wifi = { step: 'secret' }; this._changed('setup');
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
      const got = await this._wifi.joinWifi({ ssid: String(ssid || ''), pass: String(pass || ''), blid, timezone: tz, onStep: (step) => { this.setup.wifi = { step }; this._changed('setup'); } });
      this._join({ id: got.blid, password: got.password, ip: '', name: 'Roomba', sku: '' });
      this.setup.wifi = { step: 'done' };
    } catch (e) { this.setup.wifi = { step: 'failed', why: e.message }; throw oops(e.message); }
  }, true),
  pretend: a(function () { if (!this.robots.has(PRETEND)) this._join({ id: PRETEND, pretend: true, name: 'Biscuit', sku: 'R675020', ip: '' }); this.picked = PRETEND; this.store.set('picked', PRETEND); }),

  // programs
  saveProgram: a(function ({ program }) { const p = P.tidy(program || {}); const list = this.store.get('programs', []); const i = list.findIndex((x) => x.id === p.id); if (i >= 0) list[i] = p; else { if (list.length >= 60) throw oops('That\'s a lot of programs. Delete one first.'); list.push(p); } this.store.set('programs', list); return p; }),
  deleteProgram: a(function ({ id }) { this.store.set('programs', this.store.get('programs', []).filter((p) => p.id !== id)); this.store.set('schedules', this.store.get('schedules', []).filter((s) => s.program !== id)); }),
  runProgram: a(function ({ id, robot }) { const p = this.store.get('programs', []).find((x) => x.id === id); if (!p) throw oops('That program is gone.'); this._run(this.bot(robot), p, 'you'); }),
  runOnce: a(function ({ program, robot }) { this._run(this.bot(robot), P.tidy({ ...program, id: null }), 'you'); }),
  answer: a(function () { if (this.runner) this.runner.answer(); }),
  stopProgram: a(async function ({ then }) { const r = this.runner; if (!r) return; r.stop('You stopped it.'); const b = r.robot; if (!b.online || b.now.docked) return; if (then === 'home') await b.home(); else if (then === 'stop') b.stopCleaning(); }),

  // timetable
  saveSchedule: a(function ({ schedule }) { const s = S.tidy(schedule || {}); this.bot(s.robot); if (!this.store.get('programs', []).some((p) => p.id === s.program)) throw oops('Pick a program.'); const list = this.store.get('schedules', []); const i = list.findIndex((x) => x.id === s.id); if (i >= 0) list[i] = s; else list.push(s); this.store.set('schedules', list.slice(0, 100)); return s; }),
  deleteSchedule: a(function ({ id }) { this.store.set('schedules', this.store.get('schedules', []).filter((s) => s.id !== id)); }),

  // looking after it
  careDone: a(function ({ robot, id, fresh }) {
    const b = this.bot(robot); if (!C.PARTS.some((p) => p.id === id)) throw oops('Which part?');
    const all = this.store.get('care', {}), n = all[b.id] || { since: b.cfg.added || Date.now() };
    n[id] = { ...n[id], at: Date.now(), jobs: this.store.get('totals', {})[b.id] || 0, ...(fresh ? { newAt: Date.now() } : {}) };
    this.store.set('care', { ...all, [b.id]: n });
  }),
  pets: a(function ({ robot, on }) { const b = this.bot(robot), all = this.store.get('care', {}); this.store.set('care', { ...all, [b.id]: { since: b.cfg.added || Date.now(), ...all[b.id], pets: !!on } }); }),

  // roombi itself
  setting: a(function ({ key, value }) { if (key !== 'notify') throw oops('That setting doesn\'t exist.'); this.settings[key] = !!value; this.store.set('settings', this.settings); }),
  clearNotices: a(function () { this.store.set('notices', []); }),
};

Hub.prototype._join = function join(cfg) {
  const old = this.robots.get(cfg.id);
  if (old) { old.stop(); cfg = { ...old.cfg, ...cfg, name: old.cfg.name }; }
  this._add({ added: Date.now(), ...cfg });
  this.picked = cfg.id; this.store.set('picked', cfg.id);
  this._saveRobots();
};

module.exports = { Hub, ACTIONS, action: (name, run, local) => { ACTIONS[name] = a(run, local); }, oops, VERSION };
