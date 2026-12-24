'use strict';
// A pretend Roomba 675. It keeps the same kind of notes a real one does and obeys the
// same commands, so you can try roombi with no robot in the house (and so the tests
// have something to talk to). `speed` makes its time go faster.

const { EventEmitter } = require('events');

const FIRST = {
  batPct: 100, batteryType: 'nimh', name: 'Biscuit', sku: 'R675020', softwareVer: '3.5.62+pretend',
  cap: { ota: 1, eco: 1, svcConf: 1 }, bin: { present: true, full: false }, dock: { known: true },
  cleanMissionStatus: { cycle: 'none', phase: 'charge', expireM: 0, rechrgM: 0, error: 0, notReady: 0, mssnM: 0, sqft: 0, initiator: 'none', nMssn: 214 },
  cleanSchedule: { cycle: ['none', 'start', 'none', 'start', 'none', 'start', 'none'], h: [9, 9, 9, 9, 9, 9, 9], m: [0, 30, 0, 30, 0, 30, 0] },
  schedHold: false, ecoCharge: false, signal: { rssi: -48, snr: 41 },
  bbrun: { hr: 158, min: 20, sqft: 410, nStuck: 31, nScrubs: 62, nPicks: 210, nPanics: 88, nCliffsF: 1904, nCliffsR: 610, nMBStll: 3, nWStll: 2, nCBump: 0 },
  bbmssn: { nMssn: 214, nMssnOk: 171, nMssnC: 38, nMssnF: 5, aMssnM: 47, aCycleM: 45 },
  bbchg3: { avgMin: 121, hOnDock: 4100, nAvail: 610, estCap: 2600, nLithChrg: 0, nNimhChrg: 190, nDocks: 160 },
  bbswitch: { nBumper: 40210, nClean: 92, nSpot: 14, nDock: 40, nDrops: 233 },
  netinfo: { dhcp: true, addr: 3232235826 },
};

class PretendRobot extends EventEmitter {
  constructor({ speed = 1, state = {}, tick = 1000, spot = true } = {}) {
    super();
    this.speed = speed; this.tick = tick; this.obeysSpot = spot;
    this.state = { ...structuredClone(FIRST), ...structuredClone(state) };
    this.sec = 0; this.homeIn = 0; this.log = [];
  }
  get ms() { return this.state.cleanMissionStatus; }
  begin() { if (!this.timer) { this.timer = setInterval(() => this._live(this.tick / 1000 * this.speed), this.tick); if (this.timer.unref) this.timer.unref(); } return this; }
  end() { clearInterval(this.timer); this.timer = null; }
  tell(rep) { for (const k of Object.keys(rep)) this.state[k] = rep[k]; this.emit('say', rep); }
  mission(m) { this.tell({ cleanMissionStatus: { ...this.ms, ...m } }); }

  _live(s) {
    const { phase, cycle } = this.ms;
    if (phase === 'run') {
      this.sec += s; this.drain = (this.drain || 0) + s;
      const lose = Math.floor(this.drain / 42); // about 70 minutes a charge
      if (lose) { this.drain -= lose * 42; this.tell({ batPct: Math.max(0, this.state.batPct - lose) }); }
      if (this.state.cap.pose) this._wander(s);
      const min = Math.floor(this.sec / 60);
      if (min !== this.ms.mssnM) this.mission({ mssnM: min, sqft: 0 });
      if (cycle === 'spot' && this.sec > 180) { this.mission({ phase: 'stop', cycle: 'none' }); this.sec = 0; }
      else if (cycle !== 'spot' && (this.state.batPct <= 12 || this.sec > 62 * 60)) this._goHome('hmPostMsn');
    } else if (/^hm/.test(phase)) {
      this.homeIn -= s;
      if (this.homeIn <= 0) { this.sec = 0; this.mission({ phase: 'charge', cycle: 'none' }); }
    } else if (phase === 'charge' && this.state.batPct < 100) {
      this.fill = (this.fill || 0) + s;
      const gain = Math.floor(this.fill / 100);
      if (gain) { this.fill -= gain * 100; this.tell({ batPct: Math.min(100, this.state.batPct + gain) }); }
    }
  }
  _goHome(phase) { this.homeIn = 25; this._count(); this.mission({ phase }); }
  /** With cap.pose it's a model that knows where it is: tidy rows, in an L-shaped room. */
  _wander(s) { this.far = (this.far || 0) + s * 27; const row = Math.floor(this.far / 380), at = this.far % 380, y = -120 + (row * 28) % 330, len = y > 90 ? 220 : 380, k = Math.min(at, len); this.tell({ pose: { theta: row % 2 ? 180 : 0, point: { x: Math.round(row % 2 ? len - k : k), y } } }); }
  /** Its lifetime counters go up after each clean, like a real one's. */
  _count() { const m = Math.max(1, this.sec / 60), r = this.state.bbrun, b = this.state.bbswitch; if (this.ms.cycle !== 'clean' || this.ms.phase === 'charge') return; this.tell({ bbrun: { ...r, nScrubs: r.nScrubs + Math.round(m / 5), nCliffsF: r.nCliffsF + Math.round(m / 9) }, bbswitch: { ...b, nBumper: b.nBumper + Math.round(m * 11) } }); }

  /** A message on 'cmd' or 'delta', just like the real one gets. */
  hear(topic, payload) {
    let j; try { j = JSON.parse(payload); } catch { return; }
    this.log.push([topic, j]);
    if (topic === 'delta') { if (j.state) this.tell(j.state); return; }
    if (topic !== 'cmd') return;
    const by = j.initiator || 'localApp', { phase, cycle } = this.ms;
    this.tell({ lastCommand: { command: j.command, time: j.time, initiator: by } });
    switch (j.command) {
      case 'start': case 'clean': if (phase !== 'run') { this.sec = 0; this.mission({ phase: 'run', cycle: 'clean', error: 0, mssnM: 0, initiator: by, nMssn: this.ms.nMssn + 1 }); } break;
      case 'spot': if (this.obeysSpot) { this.sec = 0; this.mission({ phase: 'run', cycle: 'spot', error: 0, mssnM: 0, initiator: by }); } break;
      case 'resume': if (cycle !== 'none') this.mission({ phase: 'run', error: 0 }); break;
      case 'pause': if (phase === 'run' || /^hm/.test(phase)) this.mission({ phase: 'stop' }); break;
      case 'stop': if (phase !== 'charge') { this.sec = 0; this.mission({ phase: 'stop', cycle: 'none', error: 0 }); } break;
      case 'dock': if (phase !== 'charge' && phase !== 'run') this._goHome('hmUsrDock'); break; // a moving robot ignores it, like a real one
      case 'find': this.emit('beep'); break;
      case 'reset': this.emit('restart'); break;
      default:
    }
  }
  /** Make something go wrong, to see what roombi does about it. */
  trouble(kind) {
    if (kind === 'brushes') this.mission({ phase: 'stuck', error: 2, cycle: this.ms.cycle === 'none' ? 'clean' : this.ms.cycle });
    else if (kind === 'wheel') this.mission({ phase: 'stuck', error: 4, cycle: this.ms.cycle === 'none' ? 'clean' : this.ms.cycle });
    else if (kind === 'cliff') this.mission({ phase: 'stuck', error: 6, cycle: this.ms.cycle === 'none' ? 'clean' : this.ms.cycle });
    else if (kind === 'bin') this.tell({ bin: { present: true, full: !this.state.bin.full } });
    else if (kind === 'low') this.tell({ batPct: 14 });
  }
}

/** The pretend robot as a connection, so Robot can use it in place of the real thing. */
class PretendLink extends EventEmitter {
  constructor(robot) { super(); this.robot = robot; this.say = (rep) => this.emit('message', 'shadow', JSON.stringify({ state: { reported: rep } })); }
  async connect() { this.robot.on('say', this.say); this.robot.begin(); setImmediate(() => this.say(this.robot.state)); return this; }
  publish(topic, payload) { setTimeout(() => this.robot.hear(topic, payload), 30); }
  end() { this.robot.removeListener('say', this.say); }
}

module.exports = { PretendRobot, PretendLink, FIRST };
