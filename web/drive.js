// How a Roomba gets around a room. A model without a map drives straight, bumps, turns and
// goes again, with a spiral or a bit of wall-following now and then. This does the same in
// your room. No drawing in here, so it can be tested without a screen. One unit is 10 cm.

import { KIND, half, onWall, DOCK } from './plan.js';

const PI = Math.PI, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const turn = (from, to) => { let d = (to - from) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return d; };
export const RADIUS = 1.72, OUT = 1.62; // the robot, and where it sits in front of the dock's tower
const SPEED = 2.7;

/** The floor of one room, and what's in the way on it. */
export class Ground {
  constructor(room) {
    this.w = room.w / 10; this.d = room.d / 10; this.blocks = []; this.flat = []; this.fences = [];
    const c = room.cut; if (c) { const l = c.at[1] === 'l', b = c.at[0] === 'b', W = this.w / 2, D = this.d / 2, cw = c.w / 10, cd = c.d / 10; this.cut = { x0: l ? -W - 9 : W - cw, x1: l ? -W + cw : W + 9, z0: b ? -D - 9 : D - cd, z1: b ? -D + cd : D + 9 }; }
    for (const t of room.things) {
      const k = KIND[t.kind], [hw, hd] = half(t).map((v) => v / 10), x = t.x / 10, z = t.z / 10;
      if (k.pass === 'flat') { this.flat.push({ x, z, hw, hd }); continue; }
      if (k.pass === 'legs' || t.under) for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.blocks.push({ x: x + i * Math.max(0, hw - 0.4), z: z + j * Math.max(0, hd - 0.4), r: 0.22 });
      else this.blocks.push({ x, z, hw, hd });
    }
    for (const m of room.marks) if (m.kind === 'keep') this.fences.push({ x: m.x / 10, z: m.z / 10, r: (m.r || 40) / 10 }); this.blocks.push(...this.fences);
    const o = room.dock && onWall(room, room.dock.x, room.dock.z, DOCK); this.dock = o ? { x: o.x / 10 + Math.sin(o.a) * 0.75, z: o.z / 10 + Math.cos(o.a) * 0.75, a: o.a } : null;
    this.home = this.dock && this.off(OUT); this._map();
  }
  /** A point this far out from the dock. */
  off(n, side = 0) { const k = this.dock, s = Math.sin(k.a), c = Math.cos(k.a); return { x: k.x + s * n + c * side, z: k.z + c * n - s * side }; }

  /** Would something this wide touch anything here? */
  hits(x, z, r) {
    if (Math.abs(x) > this.w / 2 - r || Math.abs(z) > this.d / 2 - r) return true;
    const c = this.cut; if (c && x > c.x0 - r && x < c.x1 + r && z > c.z0 - r && z < c.z1 + r) return true;
    for (const b of this.blocks) { if (b.r === undefined) { if (Math.abs(x - b.x) < b.hw + r && Math.abs(z - b.z) < b.hd + r) return true; } else { const p = x - b.x, q = z - b.z, k = b.r + r; if (p * p + q * q < k * k) return true; } }
    const k = this.dock; if (k) { const p = x - k.x, q = z - k.z, s = Math.sin(k.a), e = Math.cos(k.a); if (Math.abs(p * e - q * s) < 0.9 + r && p * s + q * e < 0.3 + r) return true; }
    return false;
  }
  onRug(x, z) { return this.flat.some((f) => Math.abs(x - f.x) < f.hw && Math.abs(z - f.z) < f.hd); }

  _map() { // squares of 10 cm: where can the middle of the robot be, and which of those can it get to?
    const W = this.nx = Math.max(1, Math.round(this.w)), D = this.nz = Math.max(1, Math.round(this.d)), n = W * D, free = this.free = new Uint8Array(n), part = new Int32Array(n), sizes = [0];
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) free[j * W + i] = this.hits(...this.mid(j * W + i), RADIUS) ? 0 : 1;
    for (let s = 0; s < n; s++) if (free[s] && !part[s]) { const id = sizes.length, q = [s]; part[s] = id; let c = 0; while (q.length) { const k = q.pop(); c++; for (const m of this._next(k)) if (!part[m]) { part[m] = id; q.push(m); } } sizes.push(c); }
    let main = sizes.indexOf(Math.max(...sizes)); if (this.dock) { const k = this.near(...Object.values(this.off(4))); if (k >= 0 && part[k]) main = part[k]; }
    this.main = main; this.part = part; this.roomy = sizes[main] || 0;
    // the floor it will never sweep: open floor that's out of reach of every place it can stand
    const swept = new Uint8Array(n), R = Math.ceil(RADIUS); for (let k = 0; k < n; k++) if (part[k] === main && main) { const i = k % W, j = (k - i) / W; for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) if (a * a + b * b <= 4.2 && i + a >= 0 && i + a < W && j + b >= 0 && j + b < D) swept[(j + b) * W + i + a] = 1; }
    this.floor = 0; this.missed = []; const lost = new Uint8Array(n); for (let k = 0; k < n; k++) { if (this.hits(...this.mid(k), 0.1)) continue; this.floor++; if (!swept[k]) lost[k] = 1; }
    for (let s = 0; s < n; s++) if (lost[s] === 1) { const q = [s], bunch = []; lost[s] = 2; while (q.length) { const k = q.pop(); bunch.push(k); const i = k % W; for (const m of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < n && lost[m] === 1) { lost[m] = 2; q.push(m); } } const fenced = bunch.length < 90 && bunch.some((k) => { const [x, z] = this.mid(k); return this.fences.some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 4); }); if (bunch.length >= 14 && !fenced) this.missed.push(...bunch); } // a small corner behind a place it should keep out of is meant to be missed
  }
  mid(k) { const i = k % this.nx, j = (k - i) / this.nx; return [(i + 0.5) * this.w / this.nx - this.w / 2, (j + 0.5) * this.d / this.nz - this.d / 2]; }
  at(x, z) { return clamp(Math.floor((z + this.d / 2) / this.d * this.nz), 0, this.nz - 1) * this.nx + clamp(Math.floor((x + this.w / 2) / this.w * this.nx), 0, this.nx - 1); }
  _next(k) {
    const W = this.nx, i = k % W, f = this.free, l = i > 0 && f[k - 1], r = i < W - 1 && f[k + 1], u = k >= W && f[k - W], d = k + W < f.length && f[k + W], out = [];
    if (l) out.push(k - 1); if (r) out.push(k + 1); if (u) out.push(k - W); if (d) out.push(k + W);
    if (l && u && f[k - W - 1]) out.push(k - W - 1); if (r && u && f[k - W + 1]) out.push(k - W + 1); if (l && d && f[k + W - 1]) out.push(k + W - 1); if (r && d && f[k + W + 1]) out.push(k + W + 1);
    return out;
  }
  /** The closest square the robot can stand on (in one part of the room, if it's cut off from the rest). */
  near(x, z, part = 0) {
    let best = -1, far = Infinity; const ok = (k) => this.free[k] && (!part || this.part[k] === part), s = this.at(x, z); if (ok(s)) return s;
    for (let k = 0; k < this.free.length; k++) if (ok(k)) { const [a, b] = this.mid(k), e = (a - x) ** 2 + (b - z) ** 2; if (e < far) { far = e; best = k; } }
    return best;
  }
  clear(ax, az, bx, bz) { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4); for (let i = 1; i < n; i++) if (this.hits(ax + (bx - ax) * i / n, az + (bz - az) * i / n, RADIUS - 0.06)) return false; return true; }
  /** The way from one place to another, round the furniture: a few points to drive to. */
  path(ax, az, bx, bz) {
    const s = this.near(ax, az), g = this.near(bx, bz); if (s < 0 || g < 0) return [[bx, bz]];
    const from = new Int32Array(this.free.length).fill(-1); let q = [g]; from[g] = g;
    while (q.length && from[s] < 0) { const next = []; for (const k of q) for (const m of this._next(k)) if (from[m] < 0) { from[m] = k; next.push(m); } q = next; }
    if (from[s] < 0) return [[bx, bz]];
    const pts = [[ax, az]]; for (let k = s; ; k = from[k]) { pts.push(this.mid(k)); if (k === g) break; } pts.push([bx, bz]);
    const out = []; let i = 0; while (i < pts.length - 1) { let j = pts.length - 1; while (j > i + 1 && !this.clear(...pts[i], ...pts[j])) j--; out.push(pts[j]); i = j; }
    return out;
  }
}

/** Where the robot is, or probably is. */
export class Drive {
  constructor(ground, random = Math.random) { this.rnd = random; this.a = 0; this.v = 0; this.bump = 0; this.t = 0; this.leave = 0; this.plan = null; this.enter(ground); }
  /** Into a room: onto the dock, or if there isn't one, the middle of the floor. */
  enter(ground) { this.g = ground; this.part = ground.main; if (ground.home) this.dock(); else this.put(0, 0); }
  dock() { const g = this.g; Object.assign(this, { x: g.home.x, z: g.home.z, a: g.dock.a, v: 0, plan: null, leave: 0, part: g.main }); }
  put(x, z) { const g = this.g, k = g.near ? g.near(x, z) : -1; if (k >= 0) { this.part = g.part[k]; if (g.hits(x, z, RADIUS)) [x, z] = g.mid(k); } Object.assign(this, { x, z, v: 0, plan: null, leave: 0 }); }
  get atHome() { const h = this.g.home; return !!h && Math.hypot(this.x - h.x, this.z - h.z) < 0.02; }

  _to(x, z, dt, speed, reach = 0.25) { // drive towards a spot, turning first
    const d = Math.hypot(x - this.x, z - this.z); if (d < reach) return true;
    const t = turn(this.a, Math.atan2(x - this.x, z - this.z)); this.a += clamp(t, -2.6 * dt, 2.6 * dt); this.v = Math.abs(t) > 0.5 ? 0 : speed; const k = Math.min(d, this.v * dt); this.x += Math.sin(this.a) * k; this.z += Math.cos(this.a) * k; return false;
  }
  /** Straight, bump, turn, go again. */
  wander(dt) {
    const g = this.g; this.t += dt; this.bump = Math.max(0, this.bump - dt * 4);
    if (this.leave > 0) { this.leave -= dt; this.v = 2; const n = 2.4 * dt; this.x += Math.sin(this.a) * n; this.z += Math.cos(this.a) * n; return; } // away from the dock
    if (g.hits(this.x, this.z, RADIUS - 0.05)) { const k = g.near(this.x, this.z, this.part); if (k >= 0) { const [x, z] = g.mid(k), d = Math.hypot(x - this.x, z - this.z), m = Math.min(1, 2 * dt / Math.max(d, 0.001)); this.x += (x - this.x) * m; this.z += (z - this.z) * m; return; } } // something was put on top of it: wriggle out
    const P = this.plan = this.plan || { kind: 'spiral', t: 0 }, r = this.rnd; P.t += dt;
    if (P.kind === 'turn') { const k = clamp(P.by, -2.4 * dt, 2.4 * dt); this.a += k; P.by -= k; this.v = 0; if (Math.abs(P.by) < 0.01) this.plan = { kind: r() < 0.06 ? 'spiral' : 'go', t: 0, bend: (r() - 0.5) * 0.1 }; return; }
    this.v = SPEED;
    if (P.kind === 'wall') { // keep the wall on its right-hand side
      const s = Math.sin(this.a), c = Math.cos(this.a);
      if (g.hits(this.x + s * 0.3, this.z + c * 0.3, RADIUS)) { this.a += 2.2 * dt; this.v = 0; if (P.t > P.for + 6) this.plan = null; return; }
      if (!g.hits(this.x + s * 0.2 - c * 0.35, this.z + c * 0.2 + s * 0.35, RADIUS)) this.a -= 1.5 * dt;
      if (P.t > P.for) { this.plan = { kind: 'turn', t: 0, by: 0.7 + r() * 1.7 }; return; }
    } else if (P.kind === 'spiral') { this.a += SPEED / (0.8 + P.t * 0.42) * dt; if (P.t > 9) this.plan = { kind: 'go', t: 0, bend: 0 }; } else this.a += P.bend * dt;
    const nx = this.x + Math.sin(this.a) * SPEED * dt, nz = this.z + Math.cos(this.a) * SPEED * dt;
    if (g.hits(nx, nz, RADIUS)) { this.bump = 1; this.v = 0; if (P.kind !== 'wall') this.plan = r() < 0.16 ? { kind: 'wall', t: 0, for: 4 + r() * 9 } : { kind: 'turn', t: 0, by: (r() < 0.7 ? 1 : -1) * (0.7 + r() * 1.9) }; else this.a += 2.2 * dt; } else { this.x = nx; this.z = nz; }
  }
  /** Round and round one small area. */
  spot(dt) { this.t += dt; const w = this.t * 1.1, r = 0.6 + 2 * Math.abs(((this.t / 22) % 2) - 1), c = this.plan = this.plan || { x: this.x, z: this.z }; this._to(c.x + Math.cos(w * 1.5 / r) * r, c.z + Math.sin(w * 1.5 / r) * r, dt, 2.4, 0.05); }
  /** Back to the dock. `slow` is the real thing driving; otherwise it's the picture catching up. */
  goHome(dt, slow) {
    const g = this.g, h = g.home; this.bump = Math.max(0, this.bump - dt * 4); if (!h) { this.v = 0; return; }
    const speed = slow ? 2.4 : 6; let P = this.plan;
    if (!P || P.kind !== 'home') { let n = 7; while (n > 3 && g.hits(...Object.values(g.off(n)), RADIUS)) n -= 0.5; const f = g.off(n); P = this.plan = { kind: 'home', i: 0, way: Math.hypot(this.x - h.x, this.z - h.z) > 0.4 ? g.path(this.x, this.z, f.x, f.z) : [] }; }
    if (P.i < P.way.length) { if (this._to(...P.way[P.i], dt, speed, 0.3)) P.i++; return; }
    if (!P.square) { const x = turn(this.a, g.dock.a + PI); if (P.way.length && Math.abs(x) > 0.03) { this.a += clamp(x, -2.4 * dt, 2.4 * dt); this.v = 0; return; } P.square = true; }
    const d = Math.hypot(this.x - h.x, this.z - h.z), k = Math.min(1, speed * 0.6 * dt / Math.max(d, 0.001)); this.x += (h.x - this.x) * k; this.z += (h.z - this.z) * k; this.v = d > 0.02 ? 1.2 : 0;
    if (d < 0.02) { this.x = h.x; this.z = h.z; if (!slow) { const t = turn(this.a, g.dock.a); if (Math.abs(Math.abs(t) - PI) < 0.05) this.a = g.dock.a; else this.a += t * Math.min(1, dt * 6); } } // it drives in nose first; show it turned so you can read the buttons
  }
  /** This one told us where it is: centimetres from its dock. */
  told(p, dt, moving) {
    const g = this.g, A = g.dock ? g.dock.a : 0, h = g.home || { x: 0, z: 0 }, s = Math.sin(A), c = Math.cos(A), x = h.x + s * p.x / 10 + c * p.y / 10, z = h.z + c * p.x / 10 - s * p.y / 10, k = Math.min(1, dt * 2.5);
    const jump = Math.hypot(x - this.x, z - this.z) > 25; if (jump) { this.x = x; this.z = z; } this.v = moving ? 2 : 0; this.x += (x - this.x) * k; this.z += (z - this.z) * k; this.a += turn(this.a, A + p.a * PI / 180) * k; return jump;
  }
}

/**
 * How much of the floor it has probably been over by now, from 0 to 1. A robot that wanders
 * covers new floor quickly at first, then keeps crossing places it has already been.
 * The 2 comes from sending the one above round lots of rooms (see test/rooms.test.js).
 */
export const covered = (minutes, squareMetres) => (squareMetres > 0 ? 1 - Math.exp(-2 * minutes / squareMetres) : 0);
