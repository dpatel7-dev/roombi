'use strict';
// Programs: a list of steps for the Roomba, and what to do when things happen.
//
//   { id, name, color, repeat: 1, steps: [...], rules: { stuck, bin, low }, room }
//
// `room` is one of the rooms you drew, and `mark` a place marked in it, so the picture can show them.
//
// Steps
//   clean   { until: 'done' | 'minutes' | 'battery', minutes, battery, rooms }
//   spot    {}                     one small area, round and round
//   home    {}                     back to the dock, and wait till it's there
//   charge  { to: 90 }             wait until the battery is this full
//   wait    { minutes }            do nothing for a while
//   until   { time: '15:30' }      do nothing until this time
//   ask     { text, list, mark }   wait for a person to press Continue (list: things to do first)
//   beep    { times }              play its sound (only off the dock)
//   set     { key, value }         change a setting (models that have it)
//   empty   {}                     empty into a Clean Base (models that have one)
//
// Rules
//   stuck:  'help'  beep and tell me    'retry' have one more go first   'tell' only tell me
//   bin:    'home'  go home and tell me 'ask'   stop there and ask me    'ignore' keep going
//   low:    'finish' charge, then do the rest    'end' that's enough for today

const crypto = require('crypto');
const { EventEmitter } = require('events');

const COLORS = ['teal', 'sun', 'coral', 'iris', 'leaf', 'berry'];
const RULES = { stuck: ['help', 'retry', 'tell'], bin: ['home', 'ask', 'ignore'], low: ['finish', 'end'] };
const num = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

const isId = (v) => /^[a-z0-9-]{1,40}$/.test(v || ''), mark = (s) => (isId(s.mark) ? { mark: s.mark } : {});

const STEPS = {
  clean: (s) => {
    const until = ['done', 'minutes', 'battery'].includes(s.until) ? s.until : 'done';
    const out = { type: 'clean', until };
    if (until === 'minutes') out.minutes = num(s.minutes, 1, 180, 20);
    if (until === 'battery') out.battery = num(s.battery, 15, 95, 40);
    if (Array.isArray(s.rooms) && s.rooms.length) out.rooms = s.rooms.map((r) => text(r, 60)).slice(0, 20);
    return out;
  },
  spot: (s) => ({ type: 'spot', ...mark(s) }),
  home: () => ({ type: 'home' }),
  charge: (s) => ({ type: 'charge', to: num(s.to, 20, 100, 90) }),
  wait: (s) => ({ type: 'wait', minutes: num(s.minutes, 1, 720, 10) }),
  until: (s) => ({ type: 'until', time: /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) ? s.time : '15:00' }),
  ask: (s) => { const list = (Array.isArray(s.list) ? s.list : []).map((x) => text(x, 160)).filter(Boolean).slice(0, 10); return { type: 'ask', text: text(s.text, 160) || 'Ready to carry on?', ...(list.length ? { list } : {}), ...mark(s) }; },
  beep: (s) => ({ type: 'beep', times: num(s.times, 1, 5, 1) }),
  set: (s) => {
    const ok = { passes: ['auto', 'one', 'two'], power: ['auto', 'high', 'low'], edge: ['on', 'off'] };
    const key = Object.hasOwn(ok, s.key) ? s.key : 'passes';
    return { type: 'set', key, value: ok[key].includes(s.value) ? s.value : ok[key][0] };
  },
  empty: () => ({ type: 'empty' }),
};

/** Check and tidy up a program that came from a page. */
function tidy(p) {
  const steps = (Array.isArray(p.steps) ? p.steps : []).slice(0, 40).filter((s) => s && Object.hasOwn(STEPS, s.type)).map((s) => STEPS[s.type](s));
  if (!steps.length) throw new Error('A program needs at least one step.');
  const rules = {};
  for (const [k, ok] of Object.entries(RULES)) rules[k] = ok.includes(p.rules && p.rules[k]) ? p.rules[k] : ok[0];
  return { id: /^[a-z0-9-]{3,40}$/.test(p.id || '') ? p.id : crypto.randomBytes(6).toString('hex'), name: text(p.name, 40) || 'My program', color: COLORS.includes(p.color) ? p.color : 'teal', repeat: num(p.repeat, 1, 5, 1), steps, rules, about: text(p.about, 160), ...(isId(p.room) ? { room: p.room } : {}) };
}

/** The ones it comes with. They're yours to change. */
const STARTERS = () => [
  { id: 'everything', name: 'Everything', color: 'teal', about: 'Clean until it\'s happy, then go home.', steps: [{ type: 'clean', until: 'done' }, { type: 'home' }] },
  { id: 'quick', name: 'Quick tidy', color: 'sun', about: '15 minutes, for when guests are on their way.', steps: [{ type: 'clean', until: 'minutes', minutes: 15 }, { type: 'home' }], rules: { low: 'end' } },
  { id: 'deep', name: 'Deep clean', color: 'iris', about: 'Clean, charge up, then clean it all again.', steps: [{ type: 'clean', until: 'done' }, { type: 'home' }, { type: 'ask', text: 'Empty the bin, then press Continue. I\'ll charge up and go again.' }, { type: 'charge', to: 90 }, { type: 'clean', until: 'done' }, { type: 'home' }] },
  { id: 'one-room', name: 'One room', color: 'leaf', about: 'You carry it in and shut the door. It calls you when it\'s done.', steps: [{ type: 'ask', text: 'Carry the Roomba into the room and shut the door. Ready?' }, { type: 'clean', until: 'minutes', minutes: 25 }, { type: 'beep', times: 3 }, { type: 'ask', text: 'That room is done. Put the Roomba back on its dock.' }] },
  { id: 'pet-hair', name: 'Pet hair', color: 'berry', about: 'Two goes with a bin stop in the middle, because fur fills it fast.', steps: [{ type: 'clean', until: 'minutes', minutes: 30 }, { type: 'home' }, { type: 'ask', text: 'Empty the bin and pull any hair off the brushes. Ready for round two?' }, { type: 'charge', to: 60 }, { type: 'clean', until: 'minutes', minutes: 30 }, { type: 'home' }], rules: { stuck: 'help' } },
].map(tidy);

/** Roughly how long it takes, in minutes. */
function guessMinutes(p, usual = 45) {
  let m = 0;
  for (const s of p.steps) m += s.type === 'clean' ? (s.until === 'minutes' ? s.minutes : usual) : s.type === 'spot' ? 3 : s.type === 'home' ? 2 : s.type === 'charge' ? 60 : s.type === 'wait' ? s.minutes : 0;
  return m * p.repeat;
}

class Stopped extends Error {}

/** Runs one program on one robot. Emits 'change' and 'tell' (title, text, urgent). */
class Runner extends EventEmitter {
  constructor(robot, program, { by = 'you', minute = 60000, clock = () => new Date() } = {}) {
    super();
    this.robot = robot; this.program = program; this.minute = minute; this.clock = clock;
    this.stopper = new AbortController();
    this.now = { program: program.id, name: program.name, color: program.color, by, robot: robot.id, steps: program.steps, step: 0, round: 1, rounds: program.repeat, started: Date.now(), cleaned: 0, state: 'running', ask: null, note: '', trouble: null, room: program.room || null, mark: null };
    this.seenAt = by === 'you' ? Date.now() : 0;
    this.setMaxListeners(50);
  }
  _set(x) { Object.assign(this.now, x); this.emit('change'); }
  _tell(title, body, urgent = false) { this.emit('tell', title, body, urgent); }
  get signal() { return this.stopper.signal; }
  _check() { if (this.signal.aborted) throw new Stopped(); }
  _sleep(ms) { return new Promise((r) => { if (this.signal.aborted) return r(); const t = setTimeout(end, ms); const s = this.signal; function end() { clearTimeout(t); s.removeEventListener('abort', end); r(); } s.addEventListener('abort', end, { once: true }); }); }
  async _until(test, ms) { const ok = await this.robot.until(test, ms, this.signal); this._check(); return ok; }

  answer() { if (this.answered) this.answered(); }
  stop(why = 'You stopped it.') { this.why = why; this.stopper.abort(); }

  async run() {
    try {
      for (let r = 1; r <= this.program.repeat; r++) {
        for (let i = 0; i < this.program.steps.length; i++) {
          this._set({ round: r, step: i, stepStarted: Date.now(), stepCleaned: 0, note: '', ask: null, list: null, mark: this.program.steps[i].mark || null, trouble: null });
          await this[`do_${this.program.steps[i].type}`](this.program.steps[i], this.program.steps[i + 1]);
          this._check();
        }
      }
      this._set({ state: 'done', ask: null, note: '', ended: Date.now() });
      this._tell(`${this.program.name} is finished`, `${this.robot.name} cleaned for ${Math.max(1, Math.round(this.now.cleaned))} min.`);
    } catch (e) {
      const stopped = e instanceof Stopped;
      this._set({ state: stopped ? 'stopped' : 'failed', ask: null, note: stopped ? this.why : e.message, ended: Date.now() });
      if (!stopped) this._tell(`${this.program.name} stopped`, e.message, true);
    }
    return this.now;
  }

  async _ask(q, list = null) {
    this._set({ ask: q, list });
    if (Date.now() - this.seenAt > this.minute / 10) this._tell(`${this.robot.name} needs you`, q, true); // you pressed a button a moment ago: you're looking at it already
    await new Promise((r) => { this.answered = r; this.signal.addEventListener('abort', r, { once: true }); });
    this.answered = null; this.seenAt = Date.now();
    this._set({ ask: null, list: null });
    this._check();
  }

  /** Someone has to fix it. Beep now and then until it's moving again (or home, or 45 minutes pass). */
  async _stuck() {
    const bot = this.robot, rule = this.program.rules.stuck;
    const err = bot.now.error;
    this._set({ trouble: err });
    if (rule === 'retry' && !this.retried) {
      this.retried = true;
      this._set({ note: 'It got stuck. Having one more go...' });
      await this._sleep(this.minute / 8); this._check();
      try { bot.resume(); } catch { /* offline: the rest of this handles it */ }
      if (await this._until((n) => n.moving, Math.max(this.minute / 4, 400))) { this._set({ trouble: null, note: '' }); return; }
    }
    this._tell(`${bot.name} needs a hand`, `${err ? err.title : 'It\'s stuck'}. Open roombi to see how to fix it.`, true);
    this._set({ note: rule === 'tell' ? 'Waiting for you to help it.' : 'It\'s beeping so you can find it.' });
    for (let i = 0; i < 90; i++) {
      if (rule !== 'tell' && i % 2 === 0 && i < 12) { try { bot.beep(); } catch { /* it may be offline or on its dock */ } }
      if (await this._until((n) => n.moving || n.docked, this.minute / 2)) { this._set({ trouble: null, note: '' }); return; }
    }
    throw new Error(`Nobody could help ${bot.name}, so it gave up.`);
  }

  async _start(step) {
    const bot = this.robot;
    let extra;
    if (step.rooms) {
      const known = (bot.cfg.rooms || []).filter((r) => step.rooms.includes(r.id));
      if (!known.length) throw new Error('Those rooms aren\'t on this Roomba\'s map any more.');
      const map = known[0].map;
      extra = { ordered: 1, pmap_id: map.pmap_id, user_pmapv_id: map.user_pmapv_id, regions: step.rooms.map((id) => known.find((r) => r.id === id)).filter(Boolean).map((r) => ({ region_id: r.region, type: r.type || 'rid' })) };
    }
    if (bot.now.battery !== null && bot.now.battery < 15 && bot.now.docked) { this._set({ note: 'The battery is nearly empty. Charging a little first.' }); await this._charge(30); this._set({ note: '' }); }
    for (let t = 0; t < 2; t++) {
      if (!bot.online) { this._set({ note: `Waiting for ${bot.name} to come back online.` }); if (!await this._until(() => bot.online, this.minute * 5)) throw new Error(`${bot.name} is offline.`); this._set({ note: '' }); }
      await bot.clean(extra);
      if (await this._until((n) => n.doing === 'cleaning' || n.doing === 'stuck', Math.max(this.minute / 3, 400))) return;
    }
    throw new Error(bot.now.notReadyWhy || `${bot.name} didn't start. Is it switched on?`);
  }

  async do_clean(step, next) {
    const bot = this.robot, tick = this.minute / 60;
    let left = step.until === 'minutes' ? step.minutes : Infinity;
    await this._start(step);
    let last = Date.now(), minutesAtFull = 0;
    for (;;) {
      await this._sleep(tick); this._check();
      const n = bot.now, t = Date.now(), min = (t - last) / this.minute;
      last = t;
      if (n.doing === 'cleaning' || n.doing === 'spot') {
        left -= min; this.now.cleaned += min; this.now.stepCleaned += min;
        if (Math.floor(this.now.stepCleaned) !== minutesAtFull) { minutesAtFull = Math.floor(this.now.stepCleaned); this.emit('change'); }
        if (left <= 0) break;
        if (step.until === 'battery' && n.battery !== null && n.battery <= step.battery) break;
        if (n.bin.full && bot.features.binFull && this.program.rules.bin !== 'ignore') { await this._binFull(); last = Date.now(); }
      } else if (n.doing === 'stuck') { await this._stuck(); last = Date.now(); }
      else if (n.doing === 'offline') { await this._sleep(tick * 5); last = Date.now(); }
      else if (n.doing === 'homing' || n.doing === 'refuelling' || n.doing === 'paused' || n.doing === 'emptying') { /* its own business, or someone pressed pause */ }
      else {
        // it decided it was done by itself (or the battery ran out)
        if (step.until === 'minutes' && left > 1 && this.program.rules.low === 'finish' && n.docked) {
          this._set({ note: `Battery break. ${Math.ceil(left)} min of cleaning left.` });
          await this._charge(85);
          this._set({ note: '' });
          await this._start(step); last = Date.now();
          continue;
        }
        return;
      }
    }
    if (!next || next.type !== 'home') { bot.stopCleaning(); await this._until((n) => !n.moving, this.minute / 4); }
  }

  async _binFull() {
    const bot = this.robot;
    if (this.program.rules.bin === 'home') { await bot.home(); await this._until((n) => n.docked, this.minute * 20); } else bot.pause();
    await this._ask('The bin is full. Empty it, click it back in, then press Continue.');
    await bot.clean();
    await this._until((n) => n.doing === 'cleaning', this.minute / 2);
  }

  async do_spot() {
    const bot = this.robot;
    this._set({ note: 'Cleaning one small area.' });
    if (bot.cfg.spot === false || !await bot.spot()) { this._check(); await this._ask('This Roomba only does spots from its own button. Put it on the mess and press the target button. Continue when it\'s finished.'); return; }
    this._check();
    const t = Date.now();
    await this._until((n) => !n.moving, this.minute * 12);
    this.now.cleaned += (Date.now() - t) / this.minute;
    if (bot.now.doing === 'stuck') await this._stuck();
  }

  async do_home() {
    const bot = this.robot;
    for (let t = 0; t < 3; t++) {
      if (bot.now.docked) return;
      this._set({ note: 'On its way home.' });
      await bot.home();
      if (await this._until((n) => n.docked || n.doing === 'stuck', this.minute * 20) && bot.now.doing === 'stuck') { await this._stuck(); continue; }
      if (bot.now.docked) return;
    }
    if (!bot.now.docked) { this._set({ note: 'It couldn\'t find its dock.' }); await this._ask(`${bot.name} can't find its dock. Put it on by hand, then press Continue.`); }
  }

  async _charge(to) {
    const bot = this.robot;
    if (!bot.now.docked) await this._until((n) => n.docked, this.minute * 20);
    if (!bot.now.docked) throw new Error(`${bot.name} isn't on its dock, so it can't charge.`);
    if (!await this._until((n) => n.battery !== null && n.battery >= to, this.minute * 60 * 8)) throw new Error(`${bot.name} didn't charge to ${to}% in 8 hours. Check the dock is plugged in.`);
  }
  async do_charge(s) { this._set({ note: `Charging to ${s.to}%.` }); await this._charge(s.to); }
  async do_wait(s) { this._set({ note: `Waiting ${s.minutes} min.` }); await this._sleep(s.minutes * this.minute); }
  async do_until(s) {
    const [h, m] = s.time.split(':').map(Number);
    const t = this.clock(); const at = new Date(t); at.setHours(h, m, 0, 0);
    if (at <= t) at.setDate(at.getDate() + 1);
    this._set({ note: `Waiting until ${s.time}.` });
    while (this.clock() < at) { await this._sleep(Math.min(20000, at - this.clock())); this._check(); }
  }
  async do_ask(s) { await this._ask(s.text, s.list); }
  async do_beep(s) { for (let i = 0; i < s.times; i++) { try { this.robot.beep(); } catch (e) { this._set({ note: e.message }); return; } await this._sleep(this.minute / 15); this._check(); } }
  async do_set(s) {
    if (!this.robot.features[s.key]) { this._set({ note: 'This model doesn\'t have that setting, so I skipped it.' }); return; }
    this.robot.choose(s.key, s.value); await this._sleep(this.minute / 60);
  }
  async do_empty() {
    if (!this.robot.features.empty) { this._set({ note: 'This model can\'t empty itself, so I skipped it.' }); return; }
    this.robot.empty(); await this._sleep(this.minute / 4); await this._until((n) => n.doing !== 'emptying', this.minute * 2);
  }
}

module.exports = { tidy, STARTERS, Runner, guessMinutes, COLORS, RULES };
