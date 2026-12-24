// The picture: your room (or a made-up one until you draw yours), with the Roomba in it
// doing whatever the real one is doing. Models with a map show where they really are. The
// others (like the 675) can't tell anyone where they are, so the path here is a guess, but
// everything else is live: moving or not, brushes, battery, bin, lights, trouble. It's also
// where you draw a room: pick things up and put them where they really stand.

import * as THREE from './vendor/three.js';
import { buildRobot, buildDock, mat, mesh, box } from './roomba3d.js';
import { DEMO, KIND, half, onWall, DOCK, DOOR } from './plan.js';
import { Ground, Drive, turn, OUT } from './drive.js';
import { buildShell, buildThing, buildMark, buildMissed, buildSeen, floorPicture, release, rnd } from './house.js';
import { paint } from './bunny.js';

const PI = Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const LOOK = {
  light: { sky: 0xdfe5f2, sun: 0xfff3dd, sunI: 2.35, hemi: 0xffffff, ground: 0xb9a48c, hemiI: 0.8, lamp: 0, dim: 1 },
  dark: { sky: 0x171a28, sun: 0x9fb0ff, sunI: 0.75, hemi: 0x7f8bd0, ground: 0x4a3d52, hemiI: 1.5, lamp: 60, dim: 0.36 },
};
// where the camera goes: angle round, angle down from straight up, how far (0: far enough to see the whole room)
const VIEWS = { room: [0.62, 0.98, 15], whole: [0.5, 0.78, 0], top: [0, 0.05, 0], edit: [0, 0.05, 0], under: [0.5, 0.95, 7.8], inside: [0.5, 0.9, 9] };
// how to hold the robot to show a part: flipped over or not, turned, and the camera
const SHOW = {
  body: { view: [0.6, 0.95, 7] }, bumper: { view: [0.25, 1.2, 6.2] }, eye: { view: [0.2, 1.0, 5] }, clean: { view: [0.12, 0.5, 4.2] }, buttons: { view: [0.12, 0.5, 4.4] },
  bin: { view: [2.45, 0.95, 8], bin: 0.75, at: -1.1 }, filter: { view: [1.25, 0.66, 6.6], bin: 1.1, at: -1.8 }, fan: { view: [0.3, 0.7, 6], bin: 0.6, open: 1, at: -1.1 }, battery: { view: [0.3, 0.7, 5.6], open: 1 }, brain: { view: [0.2, 0.7, 5.2], open: 1 },
  brushes: { flip: 1, view: [0.35, 0.92, 5.6] }, wheels: { flip: 1, view: [0.5, 1.0, 5.8] }, wheelL: { flip: 1, view: [-0.7, 1.0, 5.2] }, wheelR: { flip: 1, view: [0.7, 1.0, 5.2] }, cliff: { flip: 1, view: [0.2, 0.95, 5.4] }, caster: { flip: 1, view: [0.2, 0.95, 4.8] }, sideBrush: { flip: 1, view: [0.7, 0.9, 5] }, contacts: { flip: 1, view: [0.1, 0.9, 5] },
  dock: { dock: 1, view: [0.7, 1.05, 9] },
};

/** For models with a map, and no room drawn: open space with the dock in the middle. */
const OPEN = { dock: { x: 0, z: 0, a: 0 }, home: { x: 0, z: OUT }, w: 34, d: 24, hits: () => false, onRug: () => false };

export class Stage {
  constructor(canvas, { calm = false, onPick = () => {} } = {}) {
    this.canvas = canvas; this.calm = calm; this.onPick = onPick;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
    this.now = { doing: 'offline', battery: null, bin: {}, moving: false, docked: true }; this.features = {};
    this.cam = { th: 0.62, ph: 0.98, r: 15, at: V(0, 0.5, 0), off: [0, 0, 1] };
    this.mode = 'room'; this.part = null; this.glow = null; this.press = [];
    this.pose = { lift: 0, flip: 0, open: 0, bin: 0 };
    this._lights(); this._room(); this._robot(); this._dust(); this._bunnies(); this._hands();
    this.house(DEMO); this.theme('light'); this.resize(); this.cam.at.set(this.drive.x, 0.5, this.drive.z);
    this.last = performance.now(); this.frames = 0;
    this.loop = (t) => { this.raf = requestAnimationFrame(this.loop); this._frame(t); };
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.raf = requestAnimationFrame(this.loop);
  }

  // ── building it ──
  _lights() {
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb9a48c, 1); this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    this.fill = new THREE.DirectionalLight(0xbfd0ff, 0.5); this.fill.position.set(10, 8, 14);
    this.lamp = new THREE.PointLight(0xffc27a, 0, 0, 1.6);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.lamp);
    // something soft for the shiny parts to reflect
    const room = new THREE.Scene(); room.background = new THREE.Color(0x8c93ad);
    for (const [x, y, z, w, h, i] of [[0, 9, 0, 9, 9, 5], [-9, 3, 3, 0.2, 7, 2.5], [9, 3, -3, 0.2, 7, 1.6], [0, 3, 9, 7, 0.2, 1.8]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h > 1 ? 0.2 : h, w > 1 ? h : 7), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i) })); m.position.set(x, y, z); room.add(m); }
    const p = new THREE.PMREMGenerator(this.renderer); this.scene.environment = p.fromScene(room, 0.06).texture; this.scene.environmentIntensity = 0.45; p.dispose();
  }

  _room() {
    this.home = new THREE.Group(); this.stuff = new THREE.Group(); this.scene.add(this.home); this.home.add(this.stuff);
    // the outside: a big plain floor, so there's no edge of the world
    this.beyond = new THREE.Mesh(new THREE.CircleGeometry(260, 48), new THREE.MeshBasicMaterial({ color: 0xdfe5f2, toneMapped: false })); this.beyond.rotation.x = -PI / 2; this.beyond.position.y = -0.06; this.home.add(this.beyond);
    // for robots with a map: plain squared paper, and the floor they've drawn on it by themselves
    this.paper = new THREE.Group(); this.paper.visible = false; this.home.add(this.paper);
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), mat(0xffffff, { roughness: 0.95 })); this.sheet.rotation.x = -PI / 2; this.sheet.position.y = -0.05; this.sheet.receiveShadow = true; this.paper.add(this.sheet);
    this.grid = new THREE.GridHelper(300, 60, 0x9aa3c7, 0xc3c9df); this.grid.position.y = -0.03; this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.paper.add(this.grid);
    this.dock = buildDock(); this.home.add(this.dock.root);
    // the clean stripe it leaves behind, painted on a sheet just above the floor
    this.trailSize = 1024; this.trailCv = document.createElement('canvas'); this.trailCv.width = this.trailCv.height = this.trailSize; this.trailG = this.trailCv.getContext('2d'); this.trailTex = new THREE.CanvasTexture(this.trailCv); this.trailTex.colorSpace = THREE.SRGBColorSpace; this.trailSpan = 36;
    this.trail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.trailTex, transparent: true, depthWrite: false, opacity: 0.34, toneMapped: false })); this.trail.rotation.x = -PI / 2; this.trail.position.y = 0.11; this.trail.renderOrder = 1; this.home.add(this.trail);
    this.kit = new Map(); this.pads = new THREE.Group(); this.stuff.add(this.pads);
  }

  /** Put this room on screen. Anything that hasn't changed stays as it is, so it's quick enough to drag things about. */
  house(room, { quick = false } = {}) {
    const same = this.spec && this.spec.id === room.id, sig = JSON.stringify([room.w, room.d, room.cut, room.floor, room.paint, room.doors]);
    this.spec = room; this.drawn = room !== DEMO;
    if (sig !== this.shellSig) { this.shellSig = sig; if (this.shell) { this.stuff.remove(this.shell.root); release(this.shell.root); } this.shell = buildShell(room); this.stuff.add(this.shell.root); this._light(); }
    const keep = new Set();
    for (const t of room.things) this._own(`t${t.id}`, JSON.stringify([t.kind, t.w, t.d, t.tone, t.under]), () => buildThing(t), { type: 'thing', id: t.id, flat: KIND[t.kind].pass === 'flat' }, keep, (g) => { g.position.set(t.x / 10, KIND[t.kind].pass === 'flat' ? 0.012 * (room.things.indexOf(t) + 1) : 0, t.z / 10); g.rotation.y = t.turn * PI / 2; });
    for (const m of room.marks) this._own(`m${m.id}`, JSON.stringify([m.kind, m.r]), () => buildMark(m), { type: 'mark', id: m.id }, keep, (g) => g.position.set(m.x / 10, 0, m.z / 10));
    for (const [k, o] of this.kit) if (!keep.has(k)) { this.stuff.remove(o.g); release(o.g); this.kit.delete(k); }
    const lamp = room.things.find((t) => t.kind === 'lamp'); this.lampAt = lamp ? V(lamp.x / 10, 8.6, lamp.z / 10) : V(0, 13, 0); this.shades = [...this.kit.values()].map((o) => o.g.userData.shade).filter(Boolean);
    const o = room.dock && onWall(room, room.dock.x, room.dock.z, DOCK); this.dockSpot = o ? { x: o.x / 10 + Math.sin(o.a) * 0.75, z: o.z / 10 + Math.cos(o.a) * 0.75, a: o.a } : null;
    if (!quick) {
      this.ground = new Ground(room); if (!this.drive) this.drive = new Drive(this.ground); else if (!this.paper.visible) { if (same) { this.drive.g = this.ground; this.drive.part = this.ground.main; if (this.ground.home && (this.now.docked || this.editing)) this.drive.dock(); else this.drive.put(this.drive.x, this.drive.z); } else { this.drive.enter(this.ground); this.fresh = true; } }
      if (this.missed) { this.stuff.remove(this.missed); release(this.missed); this.missed = null; } if (this.editing && this.ground.missed.length) { this.missed = buildMissed(this.ground); this.stuff.add(this.missed); }
      this._scatter(); if (!same) this._wipe(); this._size();
    }
    for (const x of this.kit.values()) { x.box = new THREE.Box3().setFromObject(x.g); }
    this._where(); this._frameSel(); this._night(); this.wake();
  }
  _own(key, sig, build, ref, keep, put) { keep.add(key); let o = this.kit.get(key); if (!o || o.sig !== sig) { if (o) { this.stuff.remove(o.g); release(o.g); } o = { sig, g: build(), ref, fade: 1 }; o.g.userData.ref = ref; this.kit.set(key, o); this.stuff.add(o.g); } put(o.g); }
  /** Show the right things for this robot in this room. */
  _where() {
    const map = !!(this.features.position && this.now.pose), paper = map && !(this.drawn && this.spec.dock) && !this.editing;
    if (paper !== this.paper.visible) { this.paper.visible = paper; this.stuff.visible = !paper; this.drive.enter(paper ? OPEN : this.ground); this.fresh = true; this._size(); this._wipe(); }
    this.mapped = map; this.gone = !paper && (this.away || (!this.dockSpot && (this.now.docked || this.now.doing === 'offline' || this.now.doing === 'unplugged')));
    const k = paper ? OPEN.dock : this.dockSpot; this.dock.root.visible = !!k; if (k) { this.dock.root.position.set(k.x, 0, k.z); this.dock.root.rotation.y = k.a; }
    this.face = k ? k.a : 0;
    for (const x of [this.specks, ...this.fluffs.map((f) => f.s)]) x.visible = !this.editing; this.trail.visible = !this.editing; this.pads.visible = !!this.editing;
  }
  /** Fit the light and the picture to the size of the room. */
  _size() {
    const w = this.paper.visible ? Math.max(30, this.wide || 0) : this.spec.w / 10, d = this.paper.visible ? Math.max(30, this.wide || 0) : this.spec.d / 10, far = Math.hypot(w, d) / 2 + 3, c = this.sun.shadow.camera;
    this.sun.position.set(-12, 22, 10).multiplyScalar(far / 14); c.left = -far; c.right = far; c.top = far; c.bottom = -far; c.near = 0.5; c.far = far * 5; c.updateProjectionMatrix();
    this.trailSpan = this.paper.visible ? Math.max(160, w * 1.3) : Math.max(w, d) + 2; this.trail.scale.set(this.trailSpan, this.trailSpan, 1);
  }
  /** The floor a robot with a map has been over: 'x,y x,y ...' in squares of 20 cm from its dock. */
  seen(text) {
    const keys = text ? text.split(' ') : []; if (this.tiles) { this.paper.remove(this.tiles); release(this.tiles); }
    this.seenKeys = keys; this.tiles = buildSeen(keys, this.night); this.tiles.position.set(0, 0, OUT); this.paper.add(this.tiles);
    const p = keys.map((k) => k.split(',').map(Number)); this.reach = p.length ? { x0: Math.min(...p.map((q) => q[1])) * 2 - 1, x1: Math.max(...p.map((q) => q[1])) * 2 + 1, z0: Math.min(...p.map((q) => q[0])) * 2 + OUT - 1, z1: Math.max(...p.map((q) => q[0])) * 2 + OUT + 1 } : null;
    const r = this.reach; this.wide = r ? 2 * Math.max(-r.x0, r.x1, -r.z0, r.z1) : 0; this._size(); this.wake();
  }

  _robot() {
    this.bot = buildRobot(); this.holder = new THREE.Group(); this.holder.add(this.bot.root); this.scene.add(this.holder);
    this.own = new Map(); this.bot.root.traverse((o) => { if (o.isMesh && o.userData.part) this.own.set(o, o.material); });
    this.hot = mat(0xff6a5c, { emissive: 0xff3d2e, emissiveIntensity: 0.7, roughness: 0.4 }); this.tip = mat(0xffc94d, { emissive: 0xf2a81d, emissiveIntensity: 0.6, roughness: 0.4 });
    // rings that ripple out from a button you should press, or from the robot when it beeps
    this.ripples = [0, 1, 2, 3].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56), new THREE.MeshBasicMaterial({ color: 0xf2a81d, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); r.rotation.x = -PI / 2; r.visible = false; this.bot.root.add(r); return r; });
  }

  _dust() { this.dustMax = 1300; this.specks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.055, 0), mat(0x7d7488, { roughness: 1 }), this.dustMax); this.specks.castShadow = false; this.specks.frustumCulled = false; this.stuff.add(this.specks); this.dustAt = []; this.o = new THREE.Object3D(); }
  /** Dust everywhere, more of it round the dirty spots, and the bunnies somewhere with space to hop. */
  _scatter() {
    const g = this.ground, spots = this.spec.marks.filter((m) => m.kind === 'spot'), n = this.dustN = Math.min(this.dustMax, Math.round(g.floor * 0.42) + spots.length * 45), o = this.o; this.specks.count = n; this.dustAt = [];
    const hx = (rnd() - 0.5) * g.w * 0.4, hz = (rnd() - 0.2) * g.d * 0.4;
    for (let i = 0; i < n; i++) { let x, z, tries = 0; const spot = i < spots.length * 45 ? spots[i % spots.length] : null, heap = i % 4 === 0; do { x = spot ? spot.x / 10 + (rnd() + rnd() - 1) * 3 : heap ? hx + (rnd() + rnd() - 1) * 7 : (rnd() - 0.5) * (g.w - 0.6); z = spot ? spot.z / 10 + (rnd() + rnd() - 1) * 3 : heap ? hz + (rnd() + rnd() - 1) * 6 : (rnd() - 0.5) * (g.d - 0.6); } while (g.hits(x, z, 0.1) && ++tries < 12); const s = tries > 11 ? 0 : 0.5 + rnd() * 1.1; this.dustAt.push({ x, z, s, full: s, back: Infinity }); o.position.set(x, 0.12, z); o.rotation.set(rnd() * 6, rnd() * 6, 0); o.scale.setScalar(Math.max(0.0001, s)); o.updateMatrix(); this.specks.setMatrixAt(i, o.matrix); }
    this.specks.instanceMatrix.needsUpdate = true;
    const open = []; for (let k = 0; k < g.free.length; k += 7) if (g.free[k] && g.part[k] === g.main) { const [x, z] = g.mid(k); if (!g.home || Math.hypot(x - g.home.x, z - g.home.z) > 6) open.push([x, z]); }
    this.fluffs.forEach((b, i) => { const p = open.length ? open[Math.floor((i + 0.5) / 3 * open.length)] : [0, 0]; Object.assign(b, { x: p[0], z: p[1], home: p, gone: i === 2 && g.floor < 700 ? Infinity : 0, hop: 0 }); b.s.position.set(b.x, 0.06, b.z); b.s.visible = !b.gone; });
  }

  _bunnies() {
    this.fluffs = [0, 1, 2].map((i) => {
      const cv = document.createElement('canvas'), t = new THREE.CanvasTexture(paint(cv, 'happy')); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, alphaTest: 0.5 })), k = i ? 0.95 : 1.35; s.scale.set(k, k * 14 / 16, 1); s.center.set(0.5, 0); this.stuff.add(s);
      return { s, t, cv, x: 0, z: 0, home: [0, 0], pose: 'happy', hop: 0, vx: 0, vz: 0, gone: 0, k };
    });
  }
  _pose(b, pose) { if (b.pose !== pose) { b.pose = pose; paint(b.cv, pose); b.t.needsUpdate = true; } }

  // ── touching it ──
  _hands() {
    const c = this.canvas, down = new Map(); let moved = 0, pinch = 0;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); down.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; if (this.editing) { if (down.size === 1) this._grab(e); else this._drop(); } });
    c.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId); if (!p) { if (this.editing && e.pointerType === 'mouse') c.style.cursor = this._under(e) ? 'grab' : ''; return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 2) { const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this._zoom(pinch / d); pinch = d; return; }
      if (this.editing) { if (this.held && moved > 3) { const f = this._floor(e, this.held.y); if (f) this.editing.move(this.held.ref, f.x * 10 + this.held.dx, f.z * 10 + this.held.dz, false); } return; }
      this.cam.off[0] -= dx * 0.006; this.cam.off[1] = clamp(this.cam.off[1] - dy * 0.005, -1.2, 1.2); this.touched = performance.now();
    });
    const up = (e) => { if (down.has(e.pointerId)) { if (this.editing) this._drop(); else if (moved < 6 && e.type === 'pointerup') this._pick(e); } down.delete(e.pointerId); pinch = 0; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)); }, { passive: false });
  }
  _zoom(k) { this.cam.off[2] = clamp(this.cam.off[2] * k, 0.35, 2.4); this.touched = performance.now(); this.wake(); }
  _ray(e) { const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -(e.clientY - r.top) / r.height * 2 + 1 }, this.camera); return ray; }
  _floor(e, y = 0) { return this._ray(e).ray.intersectPlane(new THREE.Plane(V(0, 1, 0), -y), V(0, 0, 0)); }
  _pick(e) {
    if (this.aimed) { const f = this._floor(e); if (f) this.aimed(f.x * 10, f.z * 10); return; }
    const hit = this._ray(e).intersectObjects([...(this.gone ? [] : [this.holder]), this.dock.root], true).find((h) => h.object.userData.part && h.object.visible);
    if (hit) this.onPick(hit.object.userData.part);
  }

  // ── drawing a room ──
  /** Start (or stop) moving things about. move(ref, x, z, done) and pick(ref) say what your finger did. */
  edit(hands) {
    const on = !!hands; if (on !== !!this.editing) { this.editing = hands || null; this.held = null; this.sel = null; if (on) this.view('edit'); else { this.canvas.style.cursor = ''; this.view('room'); } if (this.spec) this.house(this.spec); } else if (on) this.editing = hands;
  }
  _under(e) { for (const h of this._ray(e).intersectObjects([this.pads, ...[...this.kit.values()].map((o) => o.g), this.dock.root], true)) { let o = h.object; while (o && !o.userData.ref) o = o.parent; if (o || h.object.userData.part === 'dock') return { ref: o ? o.userData.ref : { type: 'dock' }, y: h.point.y, p: h.point }; } return null; }
  _grab(e) {
    const h = this._under(e); if (!h) { this.editing.pick(null); return; }
    const r = this.spec, at = h.ref.type === 'thing' ? r.things.find((t) => t.id === h.ref.id) : h.ref.type === 'mark' ? r.marks.find((t) => t.id === h.ref.id) : h.ref.type === 'door' ? r.doors[h.ref.id] : h.ref.type === 'grip' ? { x: this.grip.position.x * 10, z: this.grip.position.z * 10 } : r.dock; if (!at) return;
    this.held = { ref: h.ref, y: h.y, dx: at.x - h.p.x * 10, dz: at.z - h.p.z * 10 }; if (h.ref.type !== 'grip') this.editing.pick(h.ref); this.canvas.style.cursor = 'grabbing';
  }
  _drop() { if (!this.held) return; const ref = this.held.ref; this.held = null; this.canvas.style.cursor = ''; this.editing.move(ref, null, null, true); }
  /** Draw a frame round the thing you've picked. */
  select(ref) { this.sel = ref; this._frameSel(); this.wake(); }
  _frameSel() {
    release(this.pads); this.pads.clear(); if (!this.editing || !this.spec) return;
    const r = this.spec, iris = new THREE.MeshBasicMaterial({ color: 0x4a59d6, toneMapped: false, depthTest: false, transparent: true }), S = this.sel, k = 0.24, flat = (w, d, x, z, m = iris) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d), m); b.position.set(x, 0.2, z); b.renderOrder = 8; return b; };
    r.doors.forEach((p, i) => { const o = onWall(r, p.x, p.z, DOOR); if (!o) return; const g = new THREE.Group(), on = S && S.type === 'door' && S.id === i; g.position.set(o.x / 10, 0, o.z / 10); g.rotation.y = o.a; g.userData.ref = { type: 'door', id: i }; const a = new THREE.Shape(); a.moveTo(0, -0.8); a.lineTo(1.2, 0.6); a.lineTo(-1.2, 0.6); const t = new THREE.Mesh(new THREE.ShapeGeometry(a), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); t.rotation.x = -PI / 2; t.position.set(0, 0.32, 1.4); g.add(flat(DOOR / 5 - 0.6, 2.4, 0, 1.4, new THREE.MeshBasicMaterial({ color: on ? 0x4a59d6 : 0x0f7d70, toneMapped: false })), t); this.pads.add(g); });
    const T = S && (S.type === 'thing' ? r.things.find((t) => t.id === S.id) : S.type === 'mark' ? r.marks.find((t) => t.id === S.id) : S.type === 'dock' && this.dockSpot ? { x: this.dockSpot.x * 10, z: this.dockSpot.z * 10 } : null); if (!T) return;
    const [hw, hd] = S.type === 'thing' ? half(T).map((v) => v / 10 + 0.35) : S.type === 'mark' ? Array(2).fill(T.kind === 'keep' ? T.r / 10 + 0.3 : 3.2) : [1.9, 1.9], g = new THREE.Group(); g.position.set(T.x / 10, 0, T.z / 10);
    g.add(flat(hw * 2 + k, k, 0, -hd), flat(hw * 2 + k, k, 0, hd), flat(k, hd * 2, -hw, 0), flat(k, hd * 2, hw, 0)); this.pads.add(g);
    if (S.type === 'thing' || (S.type === 'mark' && T.kind === 'keep')) { const b = this.grip = new THREE.Group(); b.position.set(T.x / 10 + hw, 0, T.z / 10 + hd); b.userData.ref = { type: 'grip', id: S.id, of: S.type }; const ball = (r0, m, y) => { const q = new THREE.Mesh(new THREE.CylinderGeometry(r0, r0, 0.1, 28), m); q.position.y = y; q.renderOrder = r0 > 1 ? 9 : 10; return q; }; b.add(ball(1.05, iris, 0.3), ball(0.62, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: false, transparent: true }), 0.36)); this.pads.add(b); b.position.y = 0; }
  }
  /** The next tap on the floor goes to this function. null: back to normal. */
  aim(fn) { this.aimed = fn; this.canvas.style.cursor = fn ? 'crosshair' : ''; }
  /** You've seen it: it's here. */
  place(x, z) { this.drive.put(x / 10, z / 10); this.lastDot = null; this.wake(); }

  /** Small pictures for the lists: one thing, or a whole room. → addresses for <img> */
  snaps(jobs, w, h) {
    const R = this.renderer, scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, w / h, 0.5, 400), size = R.getSize(new THREE.Vector2()), ratio = R.getPixelRatio(), out = [];
    const sun = new THREE.DirectionalLight(0xfff3dd, this.night ? 1.5 : 2.5); sun.position.set(-10, 24, 14); scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a48c, this.night ? 1 : 1.2), sun); scene.environment = this.scene.environment; scene.environmentIntensity = 0.4;
    R.setPixelRatio(1); R.setSize(w, h, false); R.setClearColor(0, 0);
    for (const job of jobs) {
      const g = new THREE.Group(); let th = 0.55, ph = 0.95;
      if (job.kind) g.add(buildThing({ ...KIND[job.kind], kind: job.kind, ...job })); else { const s = buildShell(job); s.floor.material.map = floorPicture(job.floor, false); g.add(s.root); for (const t of job.things) { const b = buildThing(t); b.position.set(t.x / 10, 0, t.z / 10); b.rotation.y = t.turn * PI / 2; g.add(b); } for (const m of job.marks) if (m.kind !== 'stuck') { const b = buildMark(m); b.position.set(m.x / 10, 0, m.z / 10); g.add(b); } const o = job.dock && onWall(job, job.dock.x, job.dock.z, DOCK); if (o) { const k = buildDock().root; k.position.set(o.x / 10 + Math.sin(o.a) * 0.75, 0, o.z / 10 + Math.cos(o.a) * 0.75); k.rotation.y = o.a; k.scale.setScalar(1.5); g.add(k); } th = 0.5; ph = 0.8; this._cutaway(s, th, ph); }
      scene.add(g); g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g), at = b.getCenter(V(0, 0, 0)), r = this._fit(b, at, th, ph, Math.tan(13 * PI / 180) * w / h, Math.tan(13 * PI / 180)) * 1.04; cam.position.set(at.x + Math.sin(th) * Math.sin(ph) * r, at.y + Math.cos(ph) * r, at.z + Math.cos(th) * Math.sin(ph) * r); cam.lookAt(at);
      R.render(scene, cam); out.push(this.canvas.toDataURL('image/png')); scene.remove(g); release(g);
    }
    R.setPixelRatio(ratio); R.setSize(size.x, size.y, false); R.render(this.scene, this.camera); return out;
  }
  /** How far away the camera has to be to see all of a box from this direction. */
  _fit(b, at, th, ph, tx, ty) {
    const s = Math.sin(ph), dir = V(Math.sin(th) * s, Math.cos(ph), Math.cos(th) * s), right = V(Math.cos(th), 0, -Math.sin(th)), up = dir.clone().cross(right), p = V(0, 0, 0); let r = 1;
    for (let i = 0; i < 8; i++) { p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(at); const f = p.dot(dir); r = Math.max(r, Math.abs(p.dot(right)) / tx + f, Math.abs(p.dot(up)) / ty + f); } return r;
  }
  /** Fold down the walls that are between you and the room. */
  _cutaway(shell, th, ph, cam) { for (const w of shell.walls) { const on = cam ? (cam.x - w.x) * w.n[0] + (cam.z - w.z) * w.n[1] > -0.2 : Math.sin(th) * w.n[0] + Math.cos(th) * w.n[1] > 0; w.tall.visible = on; w.stub.visible = !on; } }

  // ── what the app tells it ──
  theme(name) {
    const L = LOOK[name] || LOOK.light; this.night = name === 'dark';
    this.scene.background = new THREE.Color(L.sky); this.scene.fog = new THREE.Fog(L.sky, 38, 78); this.beyond.material.color.set(L.sky);
    this.sun.color.set(L.sun); this.sun.intensity = L.sunI; this.hemi.color.set(L.hemi); this.hemi.groundColor.set(L.ground); this.hemi.intensity = L.hemiI; this.fill.intensity = this.night ? 0.35 : 0.5; this.scene.environmentIntensity = this.night ? 0.3 : 0.45;
    this.sheet.material.color.set(this.night ? 0x20253a : 0xf4f5fb); if (this.seenKeys) this.seen(this.seenKeys.join(' ')); this._light(); this._night(); this.wake();
  }
  _light() { if (!this.shell) return; const m = this.shell.floor.material; m.map = floorPicture(this.spec.floor, this.night); m.needsUpdate = true; const p = this.shell.paint; p.userData.day = p.userData.day || p.color.clone(); p.color.copy(p.userData.day); if (this.night) p.color.lerp(new THREE.Color(0x2c3466), 0.78); this.shell.skirt.color.set(this.night ? 0x4a527f : 0xffffff); this.shell.cap.color.set(this.night ? 0x565f92 : 0xffffff); }
  _night() { if (!this.spec) return; const far = Math.hypot(this.spec.w, this.spec.d) / 540, lit = (this.shades || []).length > 0; this.lamp.position.copy(this.lampAt || V(0, 13, 0)); this.lamp.intensity = this.night ? (lit ? 70 : 45) * Math.max(1, far) : 0; for (const s of this.shades || []) s.material.emissiveIntensity = this.night ? 1.1 : 0; }

  /**
   * The robot's latest news. away: it's in another room than the one on screen.
   * shut: the doors are shut for a clean. mark: the place it's working on.
   */
  set(now, features = {}, who = '', { away = false, shut = false, mark = null } = {}) {
    const was = this.now; if (who !== this.who) { this.who = who; this.fresh = true; }
    Object.assign(this, { now, features, away, shut, mark }); this._where();
    const D = this.drive;
    if (this.fresh && now.doing !== 'offline' && !this.gone) { // just opened: put it somewhere believable straight away
      this.fresh = false; this._wipe();
      if (now.docked || now.doing === 'unplugged' || !['cleaning', 'spot', 'homing', 'paused', 'stuck', 'stopped'].includes(now.doing)) D.enter(D.g); else if (!this.mapped) this._catchUp(now.doing === 'stopped' ? 2 : now.minutes || 0.3);
      if (this.mode !== 'edit') this.cam.at.set(D.x, 0.5, D.z);
    }
    if (now.moving && !was.moving && was.docked) { D.plan = null; if (now.doing !== 'homing') { this._wipe(); if (D.atHome) D.leave = 1.1; } }
    if (now.doing === 'spot' && was.doing !== 'spot' && mark) { const m = this.spec.marks.find((x) => x.id === mark); if (m) D.put(m.x / 10, m.z / 10); }
    if (now.doing !== was.doing) D.plan = null;
    this.trouble = now.error ? now.error.part : null;
    this._paintParts(); this.wake();
  }
  /** It was already cleaning when you opened this: go over the floor for the minutes you missed. */
  _catchUp(minutes) { const D = this.drive, dt = 1 / 14, n = Math.round(Math.min(minutes, 45) * 60 / dt); D.enter(D.g); if (D.g.home) D.leave = 1.1; for (let i = 0; i < n; i++) { D.wander(dt); if (i % 5 === 0) { this._stripe(); this._sweep(0.36, true); } } this.trailTex.needsUpdate = true; this.specks.instanceMatrix.needsUpdate = true; }
  view(mode) { if (this.editing) mode = 'edit'; this.mode = mode; this.part = null; this.cam.off = [0, 0, 1]; this._paintParts(); this.wake(); }
  /** Pick the robot up and point at one part. */
  focus(part, kind = 'tip') { this.part = part && SHOW[part] ? part : null; this.partKind = kind; this.cam.off = [0, 0, 1]; this._paintParts(); this.wake(); }
  /** Make some buttons ripple: ['house', 'target'] */
  buttons(list) { this.press = list || []; this._paintParts(); this.wake(); }
  beep() { this.beeping = 2.4; this.wake(); }
  /** Leave room for the panels: how much of the picture (0 to 1) is covered on the right, at the bottom and at the top. */
  room_(right, bottom, over = 0) { this.pad = [right, bottom, over]; this.resize(); }

  _paintParts() {
    for (const [m, own] of this.own) m.material = own;
    const P = this.bot.parts, put = (part, m) => { for (const k of P[part] || []) k.material = m; };
    if (this.trouble && P[this.trouble]) put(this.trouble, this.hot);
    if (this.part && this.part !== 'buttons' && P[this.part]) put(this.part, this.partKind === 'hot' || this.part === this.trouble ? this.hot : this.tip);
    for (const b of this.press) put(b, this.tip);
  }
  _wipe() { this.trailG.clearRect(0, 0, this.trailSize, this.trailSize); this.trailTex.needsUpdate = true; this.lastDot = null; }

  // ── living ──
  _drive(dt) {
    const D = this.drive, n = this.now; if (this.gone) { D.v = 0; return; }
    if (this.mapped && !this.editing && n.pose) { if (D.told(n.pose, dt, n.moving)) this.lastDot = null; return; }
    if (n.docked || n.doing === 'unplugged') { if (D.g.home && (!D.atHome || Math.abs(turn(D.a, D.g.dock.a)) > 0.02)) D.goHome(dt); else D.v = 0; return; }
    if (!n.moving) { D.v = 0; return; }
    if (n.doing === 'homing') D.goHome(dt, true); else if (n.doing === 'spot') D.spot(dt); else D.wander(dt);
  }
  /** Paint the stripe behind it. */
  _stripe() {
    const D = this.drive, k = this.trailSize / this.trailSpan, x = this.trailSize / 2 + D.x * k, y = this.trailSize / 2 + D.z * k, g = this.trailG;
    if (!this.lastDot) { this.lastDot = [x, y]; return; } if (Math.hypot(x - this.lastDot[0], y - this.lastDot[1]) < 0.18 * k) return;
    g.strokeStyle = this.night ? '#7fe0d2' : '#ffffff'; g.lineWidth = 2.9 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(...this.lastDot); g.lineTo(x, y); g.stroke(); this.trailTex.needsUpdate = true; this.lastDot = [x, y];
  }
  _sweep(dt, working) {
    const D = this.drive, n = this.now, o = this.o; let changed = false;
    for (let i = 0; i < this.dustN; i++) { const d = this.dustAt[i], near = working && Math.hypot(d.x - D.x, d.z - D.z); if (near !== false && near < 1.9 && d.s > 0) { if (near < 1.1) { d.s = 0; d.back = 60 + rnd() * 240; this.full = Math.min(1, (this.full || 0.15) + 0.0006); } else { const k = Math.min(1, dt * 1.8); d.x += (D.x - d.x) * k; d.z += (D.z - d.z) * k; } } else if (d.s === 0 && !n.moving && !working) { d.back -= dt; if (d.back < 0) d.s = d.full; else continue; } else continue; o.position.set(d.x, 0.12, d.z); o.rotation.set(i, i * 2, 0); o.scale.setScalar(Math.max(0.0001, d.s)); o.updateMatrix(); this.specks.setMatrixAt(i, o.matrix); changed = true; }
    if (changed) this.specks.instanceMatrix.needsUpdate = true;
  }
  _clean(dt) {
    const D = this.drive, n = this.now, working = (n.doing === 'cleaning' || n.doing === 'spot') && !this.gone && !this.editing;
    if (working && D.v > 0.1 && D.leave <= 0) this._stripe();
    if (!this.paper.visible && !this.editing) this._sweep(dt, working);
  }

  _hop(dt, t) {
    if (this.editing || this.paper.visible) return; const S = this.drive, n = this.gone ? { doing: 'ready', docked: true } : this.now;
    for (const b of this.fluffs) {
      if (b.gone > 0) { b.gone -= dt; b.s.visible = b.gone <= 0; if (b.gone <= 0) { [b.x, b.z] = b.home; } continue; }
      const dx = b.x - S.x, dz = b.z - S.z, d = Math.hypot(dx, dz) || 1, scared = n.moving && d < 6.5;
      if (scared && n.doing !== 'homing' && d < 1.9) { b.gone = 25; b.s.visible = false; this.full = Math.min(1, (this.full || 0.15) + 0.1); continue; } // got him
      this._pose(b, scared ? 'scared' : n.doing === 'offline' || (n.docked && this.night) ? 'asleep' : n.doing === 'stuck' ? 'worried' : (t + b.home[0]) % 4.7 < 0.16 ? 'blink' : 'happy');
      if (b.hop > 0) { b.hop -= dt * 2.6; const nx = b.x + b.vx * dt, nz = b.z + b.vz * dt; if (!this.ground.hits(nx, nz, 0.5)) { b.x = nx; b.z = nz; } b.s.position.set(b.x, 0.06 + Math.max(0, Math.sin(b.hop * PI)) * 0.75, b.z); } else if (scared || (!this.calm && b.pose === 'happy' && Math.random() < dt * 0.22)) { b.hop = 1; const a = scared ? Math.atan2(dx, dz) + (Math.random() - 0.5) : Math.random() * 7, v = scared ? 4.2 : 1.3; b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; }
    }
  }

  wake() { this.busyUntil = performance.now() + 2500; }
  _frame(t) {
    if (document.hidden) { this.last = t; return; }
    const lively = this.now.moving || t < this.busyUntil || (this.touched && t - this.touched < 1500) || this.press.length || this.beeping > 0;
    if (!lively && t - this.last < 95) return; // nothing much going on: don't warm up your laptop
    const dt = clamp((t - this.last) / 1000, 0, 0.05); this.last = t;
    this.step(dt, t / 1000); this.renderer.render(this.scene, this.camera); this.frames++;
  }

  /** Move everything on by dt seconds. */
  step(dt, t) {
    const S = this.drive, n = this.now, B = this.bot, show = this.part ? SHOW[this.part] : null, ease = this.calm ? 1 : 1 - Math.exp(-dt * 5);
    this._drive(dt); this._clean(dt); this._hop(dt, t);
    // the pose we hold it in
    const want = { lift: show ? (show.dock ? 0 : 1) : this.mode === 'under' || this.mode === 'inside' ? 1 : 0, flip: show ? show.flip || 0 : this.mode === 'under' ? 1 : 0, open: show ? show.open || 0 : this.mode === 'inside' ? 1 : 0, bin: show ? show.bin || 0 : this.mode === 'inside' ? 0.45 : 0 };
    for (const k in want) this.pose[k] += (want[k] - this.pose[k]) * ease;
    const p = this.pose, bob = this.calm ? 0 : Math.sin(t * 1.3) * 0.05 * p.lift, shake = n.doing === 'stuck' && !this.calm && Math.sin(t * 2.1) > 0.4 ? Math.sin(t * 46) * 0.018 : 0;
    const onRug = S.g.onRug(S.x, S.z) ? 0.09 : 0;
    this.up = (this.up || 0) + (onRug - (this.up || 0)) * Math.min(1, dt * 6);
    this.holder.position.set(S.x + shake, this.up + p.lift * 4.2 + bob, S.z); this.holder.rotation.set(0, S.a + turn(S.a, this.face || 0) * p.lift + shake, 0); this.holder.visible = !this.gone || p.lift > 0.15;
    for (const o of this.kit.values()) if (o.ref.type === 'mark') { const pin = o.g.getObjectByName('pin'); if (pin) { const on = o.ref.id === this.mark; pin.position.y = this.calm ? 0 : Math.abs(Math.sin(t * (on ? 3.2 : 1.2))) * (on ? 1.4 : 0.25); pin.scale.setScalar(on ? 1.35 : 1); } }
    for (const d of this.shell.doors) { d.open += ((this.shut ? 0 : 1) - d.open) * Math.min(1, dt * 3); d.hinge.rotation.y = d.open * 1.9; }
    B.root.position.y = 0.5 * p.flip; B.root.rotation.set(0, 0, p.flip * PI * 0.94); if (p.flip > 0.01) B.root.position.y += Math.sin(p.flip * PI) * 0.4;
    B.lid.position.set(0, p.open * 1.35, -p.open * 0.9); B.lid.rotation.x = -p.open * 0.5; B.bin.position.z = -p.bin * 1.35;
    B.bumper.position.z = -0.07 * S.bump;
    // spinning things
    const on = (n.doing === 'cleaning' || n.doing === 'spot') && this.trouble !== 'brushes' ? 1 : 0; this.pow = (this.pow || 0) + (on - (this.pow || 0)) * Math.min(1, dt * 3); const w = this.pow;
    B.spin.bristles.rotation.x += dt * 13 * w; B.spin.beater.rotation.x -= dt * 13 * w; B.spin.side.rotation.y += dt * 9 * w; B.spin.fan.rotation.y += dt * 24 * w;
    const roll = S.v * dt / 0.34; if (n.moving) { B.spin.wheelL.rotation.x += roll || dt * 2 * w; B.spin.wheelR.rotation.x += roll || -dt * 2 * w; B.spin.caster.rotation.x += roll * 2; }
    // lights
    const L = { cleaning: 0x59d6a5, spot: 0xf2a81d, homing: 0x6c7be8, charging: 0xf2a81d, refuelling: 0xf2a81d, ready: 0x59d6a5, emptying: 0x6c7be8, paused: 0xf2a81d, stuck: 0xff4a3a, unplugged: 0xff4a3a }[n.doing]; const pulse = this.calm ? 0.8 : n.doing === 'stuck' ? (Math.sin(t * 6) > 0 ? 1.4 : 0.1) : n.doing === 'charging' || n.doing === 'refuelling' ? 0.55 + 0.5 * Math.sin(t * 2) : 1;
    B.ring.emissive.set(L || 0x707890); B.ring.emissiveIntensity = L ? 1.3 * pulse : 0.12; B.ring.color.set(L ? 0xffffff : 0xaab0c4);
    B.lights.battery.color.set(n.battery !== null && n.battery <= 15 ? 0xe8452f : n.docked && n.doing !== 'offline' ? 0x1f9c6d : 0xb3b8ca); B.lights.wifi.color.set(this.press.length ? (Math.sin(t * 8) > 0 ? 0x1f9c6d : 0xd6d9e4) : n.doing === 'offline' ? 0xc6cada : 0x1f9c6d); B.lights.help.color.set(n.doing === 'stuck' ? 0xe8452f : 0xc6cada);
    this.dock.light.emissiveIntensity = n.doing === 'unplugged' || n.doing === 'offline' ? 0 : 1;
    const charge = n.battery === null ? 0 : n.battery / 100 * 12; B.cells.forEach((c, i) => { c.color.set(charge - i > 0.4 ? (n.battery <= 15 ? 0xe8452f : n.battery <= 40 ? 0xf2a81d : 0x22b07d) : 0x474d68); });
    const full = n.bin.full ? 1 : clamp(this.full || 0.15, 0.1, 0.85); const high = 0.05 + full * 0.14; B.dust.scale.set(1, high, 1); B.dust.position.y = 0.3 + high; B.dust.material.color.set(n.bin.full ? 0xb06a58 : 0x9b93a8);
    // ripples from buttons to press, or beeps
    this.beeping = Math.max(0, (this.beeping || 0) - dt); const src = this.press.length ? this.press.map((k) => [B[k].position.x, 1.04, B[k].position.z, 0.34]) : this.beeping > 0 ? [[0, 1.15, 0, 3.4]] : [];
    this.ripples.forEach((r, i) => { const s = src[i % Math.max(1, src.length)]; r.visible = !!s; if (!s) return; const f = (t * (this.press.length ? 0.9 : 1.6) + Math.floor(i / src.length) / Math.ceil(4 / src.length)) % 1; r.position.set(s[0], s[1], s[2]); r.scale.setScalar(0.16 + f * s[3]); r.material.opacity = (1 - f) * 0.9; });
    for (const b of ['clean', 'house', 'target']) { const down = this.press.includes(b) && !this.calm ? 0.022 + 0.022 * Math.sin(t * 4) : 0; B[b].position.y = 0.945 - down; }
    this.hot.emissiveIntensity = this.calm ? 0.6 : 0.45 + 0.4 * Math.sin(t * 5); this.tip.emissiveIntensity = this.calm ? 0.45 : 0.35 + 0.25 * Math.sin(t * 4);
    this._camera(dt, show);
  }

  _camera(dt, show) {
    const c = this.cam, S = this.drive, W = show ? show.view : VIEWS[this.mode] || VIEWS.room, k = this.calm ? 1 : 1 - Math.exp(-dt * 3.6), p = this.pose, flat = this.mode === 'edit' || this.mode === 'top';
    const wide = clamp((1.35 / Math.max(0.55, this.aspect || 1.35)), 1, 1.6), all = !show && W[2] === 0, B = this.bounds = this.bounds || new THREE.Box3();
    const th = W[0] + (all ? 0 : this.face || 0) + c.off[0], ph = clamp(W[1] + c.off[1], 0.05, 1.42); let r = W[2] * wide * (show ? 1.12 : 1), at;
    if (all) { // step back until the whole room fits in the part of the picture that isn't covered
      if (this.paper.visible) { const q = this.reach || { x0: -14, x1: 14, z0: -2, z1: 20 }; B.min.set(q.x0, 0, Math.min(-1.5, q.z0)); B.max.set(q.x1, 1.5, q.z1); } else { B.min.set(-this.spec.w / 20, 0, -this.spec.d / 20); B.max.set(this.spec.w / 20, flat ? 9 : 6, this.spec.d / 20); }
      const [pr, pb, pt = 0] = this.pad || [0, 0], ty = Math.tan(this.camera.fov * PI / 360), tx = ty * this.camera.aspect; at = B.getCenter(V(0, 0, 0)); if (flat) at.y = 0; r = this._fit(B, at, th, ph, tx * (1 - pr) * 0.95, ty * (1 - pb - pt) * (flat ? 0.88 : 0.95));
    } else at = show && show.dock ? V(this.dock.root.position.x, 0.6, this.dock.root.position.z).add(V(Math.sin(this.face), 0, Math.cos(this.face))) : V(S.x, 0.45 + p.lift * 4.45, S.z).add(V(Math.sin(this.face || 0), 0, Math.cos(this.face || 0)).multiplyScalar(show && show.at || 0));
    r *= c.off[2]; c.th += turn(c.th, th) * k; c.ph += (ph - c.ph) * k; c.r += (r - c.r) * k;
    c.at.lerp(at, this.calm ? 1 : 1 - Math.exp(-dt * (p.lift > 0.5 ? 5 : all ? 4 : 2.6)));
    const s = Math.sin(c.ph); this.camera.position.set(c.at.x + Math.sin(c.th) * s * c.r, c.at.y + Math.cos(c.ph) * c.r, c.at.z + Math.cos(c.th) * s * c.r);
    this.camera.lookAt(c.at); this.scene.fog.near = 26 + c.r; this.scene.fog.far = 60 + c.r * 1.4;
    if (!this.paper.visible) { this._cutaway(this.shell, c.th, c.ph, this.camera.position); this._seeThrough(dt); }
  }
  /** Furniture between you and the robot goes see-through. */
  _seeThrough(dt) {
    const from = this.camera.position, to = V(this.holder.position.x, this.holder.position.y + 0.6, this.holder.position.z), dir = to.clone().sub(from), far = dir.length(), ray = new THREE.Ray(from, dir.normalize()), hit = V(0, 0, 0), no = this.gone || this.editing;
    for (const o of this.kit.values()) { if (o.ref.type !== 'thing' || o.ref.flat) continue; const want = !no && o.box && ray.intersectBox(o.box, hit) && hit.distanceTo(from) < far - 0.4 ? 0.2 : 1; if (Math.abs(want - o.fade) < 0.01 && want === 1 && o.fade === 1) continue; o.fade += (want - o.fade) * Math.min(1, dt * 7); if (want === 1 && o.fade > 0.98) o.fade = 1; for (const m of o.g.userData.mats) { m.transparent = o.fade < 1; m.opacity = o.fade; m.depthWrite = o.fade > 0.6; } }
  }

  resize() {
    const el = this.canvas.parentElement, w = Math.max(50, el.clientWidth), h = Math.max(50, el.clientHeight), [pr, pb, pt = 0] = this.pad || [0, 0];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.renderer.setSize(w, h, false);
    const vw = w * (1 - pr), vh = h * (1 - pb - pt); this.aspect = vw / vh; this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, w * pr / 2, h * (pb - pt) / 2, w, h); this.camera.fov = 34 * Math.min(1.25, 1 / Math.sqrt(1 - pb * 0.5)); this.camera.updateProjectionMatrix(); this.wake();
  }
}
