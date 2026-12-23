// The living room: the floor, the dock, the dust, Fluff, and the Roomba in it, doing
// whatever the real one is doing. Models with a map show where they really are. The
// others (like the 675) can't tell anyone where they are, so the path here is a guess,
// but everything else is live: moving or not, brushes, battery, bin, lights, trouble.

import * as THREE from './vendor/three.js';
import { buildRobot, buildDock, mat, mesh, box } from './roomba3d.js';
import { paint } from './bunny.js';

const PI = Math.PI, V = (x, y, z) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const turn = (from, to) => { let d = (to - from) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; return d; };
const ROOM = { w: 34, d: 24 }, HOME = { x: 9, z: -ROOM.d / 2 + 0.75 }, OUT = 1.62; // where the robot sits, in front of the dock's tower

const LOOK = {
  light: { sky: 0xdfe5f2, wall: 0xe4eaff, skirt: 0xffffff, sun: 0xfff3dd, sunI: 2.35, hemi: 0xffffff, ground: 0xb9a48c, hemiI: 0.8, lamp: 0, wood: ['#d8b48a', '#cfa97d', '#e0be97', '#c99f72', '#d5b083'] },
  dark: { sky: 0x171a28, wall: 0x39406a, skirt: 0x4a527f, sun: 0x9fb0ff, sunI: 0.75, hemi: 0x7f8bd0, ground: 0x4a3d52, hemiI: 1.5, lamp: 60, wood: ['#7a5f4c', '#6f5544', '#846853', '#664d3e', '#785c49'] },
};
// where the camera goes: angle round, angle down from straight up, how far
const VIEWS = { room: [0.62, 0.98, 15], top: [0, 0.06, 17], under: [0.5, 0.95, 7.8], inside: [0.5, 0.9, 9] };
// how to hold the robot to show a part: flipped over or not, turned, and the camera
const SHOW = {
  body: { view: [0.6, 0.95, 7] }, bumper: { view: [0.25, 1.2, 6.2] }, eye: { view: [0.2, 1.0, 5] }, clean: { view: [0.12, 0.5, 4.2] }, buttons: { view: [0.12, 0.5, 4.4] },
  bin: { view: [2.45, 0.95, 8], bin: 0.75, at: -1.1 }, filter: { view: [1.25, 0.66, 6.6], bin: 1.1, at: -1.8 }, fan: { view: [0.3, 0.7, 6], bin: 0.6, open: 1, at: -1.1 }, battery: { view: [0.3, 0.7, 5.6], open: 1 }, brain: { view: [0.2, 0.7, 5.2], open: 1 },
  brushes: { flip: 1, view: [0.35, 0.92, 5.6] }, wheels: { flip: 1, view: [0.5, 1.0, 5.8] }, wheelL: { flip: 1, view: [-0.7, 1.0, 5.2] }, wheelR: { flip: 1, view: [0.7, 1.0, 5.2] }, cliff: { flip: 1, view: [0.2, 0.95, 5.4] }, caster: { flip: 1, view: [0.2, 0.95, 4.8] }, sideBrush: { flip: 1, view: [0.7, 0.9, 5] }, contacts: { flip: 1, view: [0.1, 0.9, 5] },
  dock: { dock: 1, view: [0.7, 1.05, 9] },
};

function canvasTexture(w, h, draw, repeat) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); } return t;
}
const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();

export class Stage {
  constructor(canvas, { calm = false, onPick = () => {} } = {}) {
    this.canvas = canvas; this.calm = calm; this.onPick = onPick;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
    this.now = { doing: 'offline', battery: null, bin: {}, moving: false, docked: true }; this.features = {};
    this.sim = { x: HOME.x, z: HOME.z + OUT, a: 0, v: 0, plan: null, bump: 0, t: 0 };
    this.cam = { th: VIEWS.room[0], ph: VIEWS.room[1], r: VIEWS.room[2], at: V(HOME.x, 0.5, HOME.z + 2), want: [...VIEWS.room], off: [0, 0, 1] };
    this.mode = 'room'; this.part = null; this.glow = null; this.press = [];
    this.pose = { lift: 0, flip: 0, open: 0, bin: 0 };
    this._lights(); this._room(); this._robot(); this._dust(); this._bunnies(); this._hands();
    this.theme('light'); this.resize();
    this.last = performance.now(); this.frames = 0;
    this.loop = (t) => { this.raf = requestAnimationFrame(this.loop); this._frame(t); };
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.raf = requestAnimationFrame(this.loop);
  }

  // ── building it ──
  _lights() {
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xb9a48c, 1); this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.position.set(-12, 22, 10); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.radius = 5; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03;
    const c = this.sun.shadow.camera; c.left = -20; c.right = 20; c.top = 16; c.bottom = -16; c.far = 60;
    this.fill = new THREE.DirectionalLight(0xbfd0ff, 0.5); this.fill.position.set(10, 8, 14);
    this.lamp = new THREE.PointLight(0xffc27a, 0, 26, 1.6); this.lamp.position.set(-14.2, 9, -9.4);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill, this.lamp);
    // something soft for the shiny parts to reflect
    const room = new THREE.Scene(); room.background = new THREE.Color(0x8c93ad);
    for (const [x, y, z, w, h, i] of [[0, 9, 0, 9, 9, 5], [-9, 3, 3, 0.2, 7, 2.5], [9, 3, -3, 0.2, 7, 1.6], [0, 3, 9, 7, 0.2, 1.8]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h > 1 ? 0.2 : h, w > 1 ? h : 7), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i) })); m.position.set(x, y, z); room.add(m); }
    const p = new THREE.PMREMGenerator(this.renderer); this.scene.environment = p.fromScene(room, 0.06).texture; this.scene.environmentIntensity = 0.45; p.dispose();
  }

  _wood(colors) {
    return canvasTexture(1024, 1024, (g, W, H) => {
      const rows = 8, h = H / rows;
      for (let r = 0; r < rows; r++) { let x = -rnd() * 400; while (x < W) { const w = 300 + rnd() * 340; g.fillStyle = colors[Math.floor(rnd() * colors.length)]; g.fillRect(x, r * h, w, h); g.globalAlpha = 0.07; g.strokeStyle = '#3a2416'; for (let i = 0; i < 9; i++) { const y = r * h + rnd() * h, d = (rnd() - 0.5) * 16; g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + w * 0.3, y + d, x + w * 0.6, y - d, x + w, y + d * 0.4); g.stroke(); } g.globalAlpha = 0.35; g.fillStyle = '#4a3020'; g.fillRect(x + w - 1.5, r * h, 2, h); g.globalAlpha = 1; x += w; } g.globalAlpha = 0.35; g.fillStyle = '#4a3020'; g.fillRect(0, r * h, W, 2); g.globalAlpha = 1; }
    }, [ROOM.w / 14, ROOM.d / 14]);
  }

  _room() {
    const R = this.room = new THREE.Group(), stuff = this.stuff = new THREE.Group(); this.scene.add(R); R.add(stuff);
    this.floor = mesh(new THREE.PlaneGeometry(ROOM.w, ROOM.d), mat(0xffffff, { roughness: 0.62 })); this.floor.rotation.x = -PI / 2; this.floor.castShadow = false; stuff.add(this.floor);
    this.wall = mat(0xffffff, { roughness: 0.95 }); this.skirt = mat(0xffffff, { roughness: 0.6 });
    const wall = (w, x, z, ry) => { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; const a = mesh(new THREE.BoxGeometry(w, 7, 0.4), this.wall, 0, 3.5, -0.2), b = mesh(new THREE.BoxGeometry(w, 0.8, 0.16), this.skirt, 0, 0.4, 0.06); a.castShadow = false; g.add(a, b); stuff.add(g); return g; };
    wall(ROOM.w + 0.8, 0, -ROOM.d / 2, 0); wall(ROOM.d, -ROOM.w / 2, 0, PI / 2);
    // the outside: a big plain floor, so there's no edge of the world
    this.beyond = new THREE.Mesh(new THREE.CircleGeometry(90, 48), new THREE.MeshBasicMaterial({ color: 0xdfe5f2 })); this.beyond.rotation.x = -PI / 2; this.beyond.position.y = -0.06; R.add(this.beyond);

    // the rug, in roombi's own stripes
    const stripes = ['#1fa595', '#f2a81d', '#f3f1f7', '#6c7be8', '#ee6a5c', '#f3f1f7', '#1fa595', '#6c7be8', '#f2a81d'];
    const rugTex = canvasTexture(1024, 640, (g, W, H) => { let x = 0; const w = [90, 40, 22, 160, 60, 22, 200, 70, 40]; const sum = w.reduce((a, b) => a + b); stripes.forEach((c, i) => { g.fillStyle = c; const k = w[i] / sum * W; g.fillRect(x, 0, k + 1, H); x += k; }); g.globalAlpha = 0.12; for (let y = 0; y < H; y += 4) { g.fillStyle = y % 8 ? '#fff' : '#000'; g.fillRect(0, y, W, 2); } g.globalAlpha = 0.07; for (let i = 0; i < 9000; i++) { g.fillStyle = rnd() > 0.5 ? '#fff' : '#000'; g.fillRect(rnd() * W, rnd() * H, 2, 3); } });
    const rug = mesh(box(13, 0.09, 8, 0.4), mat(0xffffff, { map: rugTex, roughness: 1 }), -4, 0.045, 2.2); { const g = rug.geometry, p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 13 + 0.5, p.getZ(i) / 8 + 0.5); } rug.castShadow = false; stuff.add(rug);

    // furniture (all of it the robot can bump into)
    const sofa = new THREE.Group(), cloth = mat(0x6c7be8, { roughness: 1 }), cloth2 = mat(0x7f8cf0, { roughness: 1 }), wood = mat(0x9a6b44, { roughness: 0.6 });
    sofa.add(mesh(box(11, 1.5, 4, 0.35), cloth, 0, 2.0, 0), mesh(box(11, 3, 1.1, 0.4), cloth, 0, 3.4, -1.6), mesh(box(1.2, 2.4, 4, 0.4), cloth, -5.4, 2.6, 0), mesh(box(1.2, 2.4, 4, 0.4), cloth, 5.4, 2.6, 0), mesh(box(4.7, 0.8, 3, 0.3), cloth2, -2.42, 3.0, 0.35), mesh(box(4.7, 0.8, 3, 0.3), cloth2, 2.42, 3.0, 0.35));
    const p1 = mesh(box(1.9, 0.7, 1.9, 0.33), mat(0xf2a81d, { roughness: 1 }), -4, 4.1, -0.5); p1.rotation.set(1.15, 0.25, 0.1); const p2 = mesh(box(1.8, 0.7, 1.8, 0.33), mat(0xee6a5c, { roughness: 1 }), 3.9, 4.0, -0.4); p2.rotation.set(1.1, -0.3, -0.15); sofa.add(p1, p2);
    for (const x of [-5, 5]) for (const z of [-1.5, 1.5]) sofa.add(mesh(new THREE.CylinderGeometry(0.16, 0.11, 1.3, 12), wood, x, 0.65, z));
    sofa.position.set(-6.4, 0, -9.2); stuff.add(sofa);
    const table = new THREE.Group(); table.add(mesh(new THREE.CylinderGeometry(2.3, 2.3, 0.22, 56), mat(0xf3f1f7, { roughness: 0.35 }), 0, 3, 0)); for (let i = 0; i < 3; i++) { const a = i / 3 * 2 * PI + 0.4, l = mesh(new THREE.CylinderGeometry(0.11, 0.08, 3, 12), wood, Math.cos(a) * 1.75, 1.5, Math.sin(a) * 1.75); l.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12); table.add(l); }
    const mug = mesh(new THREE.CylinderGeometry(0.28, 0.24, 0.6, 24), mat(0xee6a5c), 0.7, 3.4, 0.3), hoop = mesh(new THREE.TorusGeometry(0.17, 0.045, 8, 20), mat(0xee6a5c), 1.0, 3.42, 0.3); const bk = mesh(box(1.5, 0.22, 1.05, 0.04), mat(0x1fa595), -0.7, 3.22, -0.2); bk.rotation.y = 0.5; table.add(mug, hoop, bk); table.position.set(-4.4, 0.05, 2.4); stuff.add(table);
    const lampPost = new THREE.Group(); lampPost.add(mesh(new THREE.CylinderGeometry(1, 1.05, 0.18, 32), wood, 0, 0.09, 0), mesh(new THREE.CylinderGeometry(0.07, 0.07, 8.5, 10), mat(0x343a55), 0, 4.3, 0)); this.shade = mesh(new THREE.CylinderGeometry(0.85, 1.35, 1.7, 36, 1, true), mat(0xfff1d8, { side: THREE.DoubleSide, emissive: 0xffc27a, emissiveIntensity: 0 }), 0, 9, 0); this.shade.castShadow = false; lampPost.add(this.shade); lampPost.position.set(-14.6, 0, -9.6); stuff.add(lampPost);
    const plant = new THREE.Group(); plant.add(mesh(new THREE.CylinderGeometry(1.05, 0.8, 1.7, 36), mat(0xee6a5c, { roughness: 0.8 }), 0, 0.85, 0), mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 30), mat(0x4a3020, { roughness: 1 }), 0, 1.66, 0));
    const leaf = new THREE.SphereGeometry(1, 14, 10); leaf.scale(0.42, 0.06, 1.25); leaf.translate(0, 0, 1.2); for (let i = 0; i < 17; i++) { const h = new THREE.Group(); h.rotation.y = i * 2.4; h.position.y = 1.7 + i * 0.13; const l = mesh(leaf, mat(i % 3 ? 0x2f9c74 : 0x46b98a, { roughness: 0.7 })); l.rotation.x = -0.25 - i * 0.055; h.add(l); plant.add(h); } plant.position.set(14.4, 0, -9.4); stuff.add(plant);
    // things to steer round: [x, z, half width, half depth] or [x, z, radius]
    this.blocks = [[-6.4, -10, 6.2, 3.2], [-14.6, -9.6, 1.1], [14.4, -9.4, 1.1], ...[0, 1, 2].map((i) => { const a = i / 3 * 2 * PI + 0.4; return [-4.4 + Math.cos(a) * 1.9, 2.4 + Math.sin(a) * 1.9, 0.12]; })];

    // for robots with a map: plain squared paper instead of a made-up living room
    this.paper = new THREE.Group(); this.paper.visible = false; R.add(this.paper);
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), mat(0xffffff, { roughness: 0.95 })); this.sheet.rotation.x = -PI / 2; this.sheet.receiveShadow = true; this.paper.add(this.sheet);
    this.grid = new THREE.GridHelper(160, 32, 0x9aa3c7, 0xc3c9df); this.grid.position.y = 0.01; this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.paper.add(this.grid);

    this.dock = buildDock(); this.dock.root.position.set(HOME.x, 0, HOME.z); R.add(this.dock.root);

    // the clean stripe it leaves behind, painted on a sheet just above the floor
    this.trailSize = 1024; this.trailCv = document.createElement('canvas'); this.trailCv.width = this.trailCv.height = this.trailSize; this.trailG = this.trailCv.getContext('2d');
    this.trailTex = new THREE.CanvasTexture(this.trailCv); this.trailTex.colorSpace = THREE.SRGBColorSpace; this.trailSpan = 36;
    this.trail = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.trailTex, transparent: true, depthWrite: false, opacity: 0.34, toneMapped: false })); this.trail.rotation.x = -PI / 2; this.trail.position.y = 0.11; this.trail.scale.set(36, 36, 1); this.trail.renderOrder = 1; R.add(this.trail);
  }

  _robot() {
    this.bot = buildRobot(); this.holder = new THREE.Group(); this.holder.add(this.bot.root); this.scene.add(this.holder);
    this.own = new Map(); this.bot.root.traverse((o) => { if (o.isMesh && o.userData.part) this.own.set(o, o.material); });
    this.hot = mat(0xff6a5c, { emissive: 0xff3d2e, emissiveIntensity: 0.7, roughness: 0.4 }); this.tip = mat(0xffc94d, { emissive: 0xf2a81d, emissiveIntensity: 0.6, roughness: 0.4 });
    // rings that ripple out from a button you should press, or from the robot when it beeps
    this.ripples = [0, 1, 2, 3].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56), new THREE.MeshBasicMaterial({ color: 0xf2a81d, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); r.rotation.x = -PI / 2; r.visible = false; this.bot.root.add(r); return r; });
  }

  _dust() {
    const n = this.dustN = 420, g = new THREE.DodecahedronGeometry(0.055, 0), m = mat(0x7d7488, { roughness: 1 });
    this.specks = new THREE.InstancedMesh(g, m, n); this.specks.castShadow = false; this.stuff.add(this.specks); this.dustAt = []; const o = this.o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { let x, z, tries = 0; do { const heap = i % 3 === 0; x = heap ? 3 + (rnd() + rnd() - 1) * 7 : (rnd() - 0.5) * (ROOM.w - 1.5); z = heap ? 5 + (rnd() + rnd() - 1) * 5 : (rnd() - 0.5) * (ROOM.d - 1.5); } while (this._hits(x, z, 0.1) && ++tries < 9); this.dustAt.push({ x, z, s: 0.5 + rnd() * 1.1, full: 0.5 + rnd() * 1.1, back: 0 }); o.position.set(x, 0.12, z); o.rotation.set(rnd() * 6, rnd() * 6, 0); o.scale.setScalar(this.dustAt[i].s); o.updateMatrix(); this.specks.setMatrixAt(i, o.matrix); }
  }

  _bunnies() {
    this.fluffs = [[1.5, -8], [12, 6], [-13, 6.5]].map(([x, z], i) => {
      const cv = document.createElement('canvas'), t = new THREE.CanvasTexture(paint(cv, 'happy')); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, alphaTest: 0.5 })); const k = i ? 0.95 : 1.35; s.scale.set(k, k * 14 / 16, 1); s.center.set(0.5, 0); s.position.set(x, 0.06, z); this.stuff.add(s);
      return { s, t, cv, x, z, home: [x, z], pose: 'happy', hop: 0, vx: 0, vz: 0, gone: 0, k };
    });
  }
  _pose(b, pose) { if (b.pose !== pose) { b.pose = pose; paint(b.cv, pose); b.t.needsUpdate = true; } }

  // ── touching it ──
  _hands() {
    const c = this.canvas, down = new Map(); let moved = 0, pinch = 0;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); down.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; });
    c.addEventListener('pointermove', (e) => {
      const p = down.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 2) { const [a, b] = [...down.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this._zoom(pinch / d); pinch = d; return; }
      this.cam.off[0] -= dx * 0.006; this.cam.off[1] = clamp(this.cam.off[1] - dy * 0.005, -1.2, 1.2); this.touched = performance.now();
    });
    const up = (e) => { if (down.has(e.pointerId) && moved < 6 && e.type === 'pointerup') this._pick(e); down.delete(e.pointerId); pinch = 0; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)); }, { passive: false });
  }
  _zoom(k) { this.cam.off[2] = clamp(this.cam.off[2] * k, 0.45, 2.4); this.touched = performance.now(); }
  _pick(e) {
    const r = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster(); ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -(e.clientY - r.top) / r.height * 2 + 1 }, this.camera);
    const hit = ray.intersectObjects([this.holder, this.dock.root], true).find((h) => h.object.userData.part && h.object.visible);
    if (hit) this.onPick(hit.object.userData.part);
  }

  // ── what the app tells it ──
  theme(name) {
    const L = LOOK[name] || LOOK.light; this.night = name === 'dark';
    this.scene.background = new THREE.Color(L.sky); this.scene.fog = new THREE.Fog(L.sky, 38, 78); this.beyond.material.color.set(L.sky);
    this.wall.color.set(L.wall); this.skirt.color.set(L.skirt); this.sun.color.set(L.sun); this.sun.intensity = L.sunI; this.hemi.color.set(L.hemi); this.hemi.groundColor.set(L.ground); this.hemi.intensity = L.hemiI; this.fill.intensity = this.night ? 0.35 : 0.5;
    this.lamp.intensity = L.lamp; this.shade.material.emissiveIntensity = this.night ? 1.1 : 0; this.scene.environmentIntensity = this.night ? 0.3 : 0.45;
    if (this.floor.material.map) this.floor.material.map.dispose(); this.floor.material.map = this._wood(L.wood); this.floor.material.needsUpdate = true;
    this.sheet.material.color.set(this.night ? 0x20253a : 0xf4f5fb); this.wake();
  }

  /** The robot's latest news. */
  set(now, features = {}, who = '') {
    const was = this.now, map = !!(features.position && now.pose);
    if (who !== this.who) { this.who = who; this.fresh = true; this._wipe(); }
    this.now = now; this.features = features;
    if (map !== this.mapped) { this.mapped = map; this.stuff.visible = !map; this.paper.visible = map; this._wipe(); this.fresh = true; }
    const S = this.sim;
    if (this.fresh && now.doing !== 'offline') { // just opened: put it somewhere believable straight away
      this.fresh = false;
      if (now.docked || now.doing === 'unplugged') Object.assign(S, { x: HOME.x, z: HOME.z + OUT, a: 0, v: 0, plan: null }); else if (!map) Object.assign(S, { x: 5, z: 3, a: 2.2, v: 0, plan: null });
      this.cam.at.set(S.x, 0.5, S.z);
    }
    if (now.moving && !was.moving && was.docked) { S.plan = null; if (now.doing !== 'homing') { this._wipe(); S.leave = 1.1; } }
    if (now.doing !== was.doing) S.plan = null;
    this.trouble = now.error ? now.error.part : null;
    this._paintParts(); this.wake();
  }
  view(mode) { this.mode = mode; this.part = null; this.cam.off = [0, 0, 1]; this._paintParts(); this.wake(); }
  /** Pick the robot up and point at one part. */
  focus(part, kind = 'tip') { this.part = part && SHOW[part] ? part : null; this.partKind = kind; this.cam.off = [0, 0, 1]; this._paintParts(); this.wake(); }
  /** Make some buttons ripple: ['house', 'target'] */
  buttons(list) { this.press = list || []; this._paintParts(); this.wake(); }
  beep() { this.beeping = 2.4; this.wake(); }
  /** Leave room for the panel: how much of the picture (0 to 1) is covered on the right, and at the bottom. */
  room_(right, bottom) { this.pad = [right, bottom]; this.resize(); }

  _paintParts() {
    for (const [m, own] of this.own) m.material = own;
    const P = this.bot.parts, put = (part, m) => { for (const k of P[part] || []) k.material = m; };
    if (this.trouble && P[this.trouble]) put(this.trouble, this.hot);
    if (this.part && this.part !== 'buttons' && P[this.part]) put(this.part, this.partKind === 'hot' || this.part === this.trouble ? this.hot : this.tip);
    for (const b of this.press) put(b, this.tip);
  }
  _wipe() { this.trailG.clearRect(0, 0, this.trailSize, this.trailSize); this.trailTex.needsUpdate = true; this.lastDot = null; const span = this.mapped ? 160 : 36; this.trailSpan = span; this.trail.scale.set(span, span, 1); }

  // ── living ──
  _hits(x, z, r) {
    if (Math.abs(x) > ROOM.w / 2 - r || Math.abs(z) > ROOM.d / 2 - r) return true;
    for (const b of this.blocks) { if (b.length === 4) { if (Math.abs(x - b[0]) < b[2] + r && Math.abs(z - b[1]) < b[3] + r) return true; } else if (Math.hypot(x - b[0], z - b[1]) < b[2] + r) return true; }
    return Math.abs(x - HOME.x) < 0.9 + r && z < HOME.z + 1.3 + r - 1;
  }
  _to(x, z, dt, speed, reach = 0.25) { // drive towards a spot, turning first
    const S = this.sim, d = Math.hypot(x - S.x, z - S.z); if (d < reach) return true;
    const t = turn(S.a, Math.atan2(x - S.x, z - S.z)); S.a += clamp(t, -2.6 * dt, 2.6 * dt); S.v = Math.abs(t) > 0.5 ? 0 : speed; const k = Math.min(d, S.v * dt); S.x += Math.sin(S.a) * k; S.z += Math.cos(S.a) * k; return false;
  }
  _drive(dt) {
    const S = this.sim, n = this.now; S.t += dt; S.bump = Math.max(0, S.bump - dt * 4);
    if (this.mapped) { // it told us where it is
      const p = n.pose, x = HOME.x + p.y / 10, z = HOME.z + OUT + p.x / 10, a = p.a * PI / 180, k = Math.min(1, dt * 2.5);
      if (Math.hypot(x - S.x, z - S.z) > 25) { S.x = x; S.z = z; this.lastDot = null; } S.v = n.moving ? 2 : 0; S.x += (x - S.x) * k; S.z += (z - S.z) * k; S.a += turn(S.a, a) * k; return;
    }
    if (n.docked || n.doing === 'unplugged') { const hx = HOME.x, hz = HOME.z + OUT; if (Math.hypot(S.x - hx, S.z - hz) > 0.02 || Math.abs(turn(S.a, 0)) > 0.02) this._goHome(dt); else S.v = 0; return; }
    if (!n.moving) { S.v = 0; return; }
    if (n.doing === 'homing') return this._goHome(dt, true);
    if (S.leave > 0) { S.leave -= dt; S.v = 2; S.z += 2.4 * dt; return; } // back out of the dock... it faces out here, so forwards
    if (n.doing === 'spot') { const w = S.t * 1.1, r = 0.6 + 2 * Math.abs(((S.t / 22) % 2) - 1); S.plan = S.plan || { x: S.x, z: S.z }; const c = S.plan; this._to(c.x + Math.cos(w * 1.5 / r) * r, c.z + Math.sin(w * 1.5 / r) * r, dt, 2.4, 0.05); return; }
    // wander like one without a map does: straight, bump, turn, go again, with a spiral now and then
    const P = S.plan = S.plan || { kind: 'spiral', t: 0 };
    P.t += dt;
    if (P.kind === 'turn') { const k = clamp(P.by, -2.4 * dt, 2.4 * dt); S.a += k; P.by -= k; S.v = 0; if (Math.abs(P.by) < 0.01) S.plan = { kind: Math.random() < 0.1 ? 'spiral' : 'go', t: 0, bend: (Math.random() - 0.5) * 0.12 }; return; }
    const v = S.v = 2.7; if (P.kind === 'spiral') { S.a += v / (0.8 + P.t * 0.42) * dt; if (P.t > 9) S.plan = { kind: 'go', t: 0, bend: 0 }; } else S.a += P.bend * dt;
    const nx = S.x + Math.sin(S.a) * v * dt, nz = S.z + Math.cos(S.a) * v * dt;
    if (this._hits(nx, nz, 1.76)) { S.bump = 1; if (this._hits(S.x, S.z, 1.5)) { S.x += (4 - S.x) * dt; S.z += (4 - S.z) * dt; } S.plan = { kind: 'turn', t: 0, by: (Math.random() < 0.7 ? 1 : -1) * (0.7 + Math.random() * 1.9) }; } else { S.x = nx; S.z = nz; }
  }
  _goHome(dt, slow) {
    const S = this.sim, speed = slow ? 2.4 : 5; let P = S.plan;
    if (!P || P.kind !== 'home') { const way = []; if (S.x < -1 && S.z < 6.5) way.push([Math.min(S.x, -1), 7.6], [2, 7.6]); if (Math.hypot(S.x - HOME.x, S.z - HOME.z - OUT) > 0.4) way.push([HOME.x, HOME.z + 7]); P = S.plan = { kind: 'home', way, i: 0 }; }
    if (P.i < P.way.length) { if (this._to(...P.way[P.i], dt, speed, 0.3)) P.i++; return; }
    if (!P.square) { const x = turn(S.a, PI); if (P.way.length && Math.abs(x) > 0.03) { S.a += clamp(x, -2.4 * dt, 2.4 * dt); S.v = 0; return; } P.square = true; }
    const tx = HOME.x, tz = HOME.z + OUT, d = Math.hypot(S.x - tx, S.z - tz); const k = Math.min(1, speed * 0.6 * dt / Math.max(d, 0.001)); S.x += (tx - S.x) * k; S.z += (tz - S.z) * k; S.v = d > 0.02 ? 1.2 : 0;
    if (d < 0.02 && !slow) S.a += turn(S.a, S.a > PI / 2 || S.a < -PI / 2 ? PI : 0) * Math.min(1, dt * 6);
    if (d < 0.02 && Math.abs(Math.abs(turn(0, S.a)) - PI) < 0.05) S.a = 0; // it drives in nose first; show it turned so you can read the buttons
  }

  _clean(dt) {
    const S = this.sim, n = this.now, working = n.doing === 'cleaning' || n.doing === 'spot';
    if (working && S.v > 0.1 && (!S.leave || S.leave <= 0)) { // paint the stripe
      const k = this.trailSize / this.trailSpan, cx = this.mapped ? HOME.x : 0, cz = this.mapped ? HOME.z : 0, x = this.trailSize / 2 + (S.x - cx) * k, y = this.trailSize / 2 + (S.z - cz) * k, g = this.trailG;
      if (this.lastDot && Math.hypot(x - this.lastDot[0], y - this.lastDot[1]) > (this.mapped ? 1.5 : 5)) { g.strokeStyle = this.night ? '#7fe0d2' : '#ffffff'; g.lineWidth = 2.9 * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(...this.lastDot); g.lineTo(x, y); g.stroke(); this.trailTex.needsUpdate = true; this.lastDot = [x, y]; } else if (!this.lastDot) this.lastDot = [x, y];
      if (this.mapped) this.trail.position.set(HOME.x, 0.02, HOME.z); else this.trail.position.set(0, 0.11, 0);
    }
    if (this.mapped) return;
    let changed = false; const o = this.o;
    for (let i = 0; i < this.dustN; i++) { const d = this.dustAt[i], near = working && Math.hypot(d.x - S.x, d.z - S.z); if (near !== false && near < 1.9 && d.s > 0) { if (near < 1.1) { d.s = 0; d.back = 60 + rnd() * 240; this.full = Math.min(1, (this.full || 0.15) + 0.0012); } else { d.x += (S.x - d.x) * dt * 1.8; d.z += (S.z - d.z) * dt * 1.8; } } else if (d.s === 0 && !n.moving) { d.back -= dt; if (d.back < 0) d.s = d.full; else continue; } else continue; o.position.set(d.x, 0.12, d.z); o.rotation.set(i, i * 2, 0); o.scale.setScalar(Math.max(0.0001, d.s)); o.updateMatrix(); this.specks.setMatrixAt(i, o.matrix); changed = true; }
    if (changed) this.specks.instanceMatrix.needsUpdate = true;
  }

  _hop(dt, t) {
    const S = this.sim, n = this.now;
    for (const b of this.fluffs) {
      if (b.gone > 0) { b.gone -= dt; b.s.visible = b.gone <= 0; if (b.gone <= 0) { [b.x, b.z] = b.home; } continue; }
      const dx = b.x - S.x, dz = b.z - S.z, d = Math.hypot(dx, dz) || 1, scared = n.moving && d < 6.5;
      if (scared && n.doing !== 'homing' && d < 1.9) { b.gone = 25; b.s.visible = false; this.full = Math.min(1, (this.full || 0.15) + 0.1); continue; } // got him
      this._pose(b, scared ? 'scared' : n.doing === 'offline' || (n.docked && this.night) ? 'asleep' : n.doing === 'stuck' ? 'worried' : (t + b.home[0]) % 4.7 < 0.16 ? 'blink' : 'happy');
      if (b.hop > 0) { b.hop -= dt * 2.6; const nx = b.x + b.vx * dt, nz = b.z + b.vz * dt; if (!this._hits(nx, nz, 0.5)) { b.x = nx; b.z = nz; } b.s.position.set(b.x, 0.06 + Math.max(0, Math.sin(b.hop * PI)) * 0.75, b.z); } else if (scared || (!this.calm && b.pose === 'happy' && Math.random() < dt * 0.22)) { b.hop = 1; const a = scared ? Math.atan2(dx, dz) + (Math.random() - 0.5) : Math.random() * 7, v = scared ? 4.2 : 1.3; b.vx = Math.sin(a) * v; b.vz = Math.cos(a) * v; }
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
    const S = this.sim, n = this.now, B = this.bot, show = this.part ? SHOW[this.part] : null, ease = this.calm ? 1 : 1 - Math.exp(-dt * 5);
    this._drive(dt); this._clean(dt); this._hop(dt, t);
    // the pose we hold it in
    const want = { lift: show ? (show.dock ? 0 : 1) : this.mode === 'under' || this.mode === 'inside' ? 1 : 0, flip: show ? show.flip || 0 : this.mode === 'under' ? 1 : 0, open: show ? show.open || 0 : this.mode === 'inside' ? 1 : 0, bin: show ? show.bin || 0 : this.mode === 'inside' ? 0.45 : 0 };
    for (const k in want) this.pose[k] += (want[k] - this.pose[k]) * ease;
    const p = this.pose, bob = this.calm ? 0 : Math.sin(t * 1.3) * 0.05 * p.lift, shake = n.doing === 'stuck' && !this.calm && Math.sin(t * 2.1) > 0.4 ? Math.sin(t * 46) * 0.018 : 0;
    const onRug = !this.mapped && Math.abs(S.x + 4) < 6.2 && Math.abs(S.z - 2.2) < 3.8 ? 0.09 : 0;
    this.up = (this.up || 0) + (onRug - (this.up || 0)) * Math.min(1, dt * 6);
    this.holder.position.set(S.x + shake, this.up + p.lift * 4.2 + bob, S.z); this.holder.rotation.set(0, S.a * (1 - p.lift) + shake, 0);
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
    const c = this.cam, S = this.sim, W = show ? show.view : VIEWS[this.mode] || VIEWS.room, k = this.calm ? 1 : 1 - Math.exp(-dt * 3.6), p = this.pose;
    const wide = clamp((1.35 / Math.max(0.55, this.aspect || 1.35)), 1, 1.6);
    const th = W[0] + c.off[0], ph = clamp(W[1] + c.off[1], 0.05, 1.42), r = W[2] * c.off[2] * wide * (show ? 1.12 : 1);
    c.th += (th - c.th) * k; c.ph += (ph - c.ph) * k; c.r += (r - c.r) * k;
    const at = show && show.dock ? V(HOME.x, 0.6, HOME.z + 1) : V(S.x, 0.45 + p.lift * 4.45, S.z + (show && show.at || 0)); c.at.lerp(at, this.calm ? 1 : 1 - Math.exp(-dt * (p.lift > 0.5 ? 5 : 2.6)));
    const s = Math.sin(c.ph); this.camera.position.set(c.at.x + Math.sin(c.th) * s * c.r, c.at.y + Math.cos(c.ph) * c.r, c.at.z + Math.cos(c.th) * s * c.r);
    if (!this.mapped && p.lift < 0.5) { this.camera.position.x = Math.max(this.camera.position.x, -ROOM.w / 2 + 0.6); this.camera.position.z = Math.max(this.camera.position.z, -ROOM.d / 2 + 0.6); }
    this.camera.lookAt(c.at);
  }

  resize() {
    const el = this.canvas.parentElement, w = Math.max(50, el.clientWidth), h = Math.max(50, el.clientHeight), [pr, pb] = this.pad || [0, 0];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); this.renderer.setSize(w, h, false);
    const vw = w * (1 - pr), vh = h * (1 - pb); this.aspect = vw / vh; this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, w * pr / 2, h * pb / 2, w, h); this.camera.fov = 34 * Math.min(1.25, 1 / Math.sqrt(1 - pb * 0.5)); this.camera.updateProjectionMatrix(); this.wake();
  }
}
