// The whole app: what's on screen for the state we're in. draw() describes the page,
// and morph() makes the real one match.

import { Net } from './net.js';
import { h, morph, icon, btn, field, mins } from './ui.js';
import { rug, stepText, STEP } from './recipes.js';
import { paint } from './bunny.js';
import { setupView } from './setup.js';
import { roomsTab, onScreen, keys, finish } from './rooms.js';
import { DEMO } from './plan.js';
import { covered } from './drive.js';
import { cleanTab, programsTab, timeTab, careTab, historyTab, settingsTab } from './tabs.js';

const root = document.getElementById('app'), $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const A = {
  hello: null, s: null, link: 'ok', net: null, stage: null,
  ui: { tab: 'clean', view: 'room', sign: {}, setup: null, edit: null, room: null, roomId: null, draft: null, care: null, busy: {}, more: false },
  get bot() { const s = this.s; return s && (s.robots.find((r) => r.id === s.picked) || s.robots[0]); },
  get local() { return !!(this.s && this.s.you && this.s.you.local); },
  draw, toast,
  /** Ask roombi to do something; show what went wrong if it does. */
  async do(what, w, o = {}) {
    if (this.ui.busy[what]) return undefined;
    this.ui.busy[what] = true; draw();
    try { const r = await this.net.do(what, w); if (o.say) toast(o.say); return r === null ? true : r; } catch (e) { toast(e.message, true); return undefined; } finally { delete this.ui.busy[what]; draw(); }
  },
  set(x) { Object.assign(this.ui, x); draw(); },
  /** Look at it another way. */
  look(view) { this.ui.part = null; this.ui.view = view; if (this.stage) this.stage.view(view); draw(); },
};
window.roombi = A;

function toast(text, bad) {
  const t = h('div.toast', { class: bad ? 'bad' : '' }, text); const box = $('toasts');
  while (box.children.length > 2) box.firstChild.remove();
  box.append(t); setTimeout(() => t.classList.add('bye'), bad ? 6500 : 3600); setTimeout(() => t.remove(), bad ? 7000 : 4000);
}

let waiting = 0;
function draw() { if (waiting) return; waiting = requestAnimationFrame(() => { waiting = 0; const next = h('div', { id: 'app' }, page()); morph(root, next); after(); }); }

function page() {
  if (!A.hello) return h('p.starting', null, 'Opening roombi...');
  if (A.hello.state === 'notyet') return h('div.gate', null, h('div.sheet.card', null, brand(), h('h1', null, 'Start on your computer first'), h('p', null, 'Open roombi on the computer it\'s installed on and make your account there. Then come back here and sign in.'), btn('Try again', () => location.reload())));
  if (A.hello.state === 'signin') return h('div.gate', null, signIn());
  if (A.hello.state === 'new' || A.ui.setup) return setupView(A, brand);
  if (!A.s) return h('p.starting', null, A.link === 'asleep' ? 'Waiting for your computer...' : 'Saying hello...');
  if (!A.bot) return setupView(A, brand);
  return main();
}

const brand = (extra) => h('div.brand', null, h('canvas.fluff', { 'data-keep': '', width: 16, height: 14, 'aria-hidden': 'true' }), h('b', null, 'roombi'), extra);

// ── signing in ──
function signIn() {
  const u = A.ui.sign, away = A.hello.mode === 'away';
  const go = async (e) => {
    if (e.type === 'submit') e.preventDefault(); if (u.busy) return;
    u.busy = true; u.err = ''; draw();
    try { await A.net.signIn((u.name ?? A.hello.name ?? '').trim(), u.pw || '', u.keep !== false); u.pw = ''; await begin(); } catch (x) { u.err = x.message; } u.busy = false; draw();
  };
  return h('form.sheet.card', { onsubmit: go }, brand(), h('h1', null, 'Sign in'), h('p', null, away ? 'Use the name and password you made on your computer.' : 'Use your roombi name and password.'),
    field('Name', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', value: u.name ?? A.hello.name ?? '', oninput: (e) => { u.name = e.target.value; } }),
    field('Password', { type: 'password', name: 'password', autocomplete: 'current-password', value: u.pw || '', oninput: (e) => { u.pw = e.target.value; } }),
    away && h('label.tick', null, h('input', { type: 'checkbox', checked: u.keep !== false, onchange: (e) => { u.keep = e.target.checked; } }), 'Keep me signed in on this device'),
    h('button.btn.main.wide', { type: 'submit', disabled: u.busy }, u.busy ? 'Checking...' : 'Sign in'), u.err && h('p.err', { role: 'alert' }, u.err),
    h('p.hint', null, away ? 'Forgot it? You can set a new one on your computer: Settings, Change password.' : A.hello.local ? 'Forgot it? Close this window and open roombi from your apps: this computer always lets you back in.' : 'Forgot it? Set a new one on your computer: Settings, Change password.'));
}

// ── what it's doing, in big words ──
const DOING = { cleaning: 'Cleaning', spot: 'Cleaning a spot', homing: 'Going home', charging: 'Charging', ready: 'Ready', refuelling: 'Topping up', emptying: 'Emptying the bin', paused: 'Paused', stopped: 'Stopped', stuck: 'Needs a hand', offline: 'Not connected', unplugged: 'No power' };
const WHY = { EAUTH: 'Its password has changed. Add it again in Settings.', EBUSY: 'Another app is talking to it. Close iRobot\'s app, or turn off its part in Home Assistant.', EGONE: 'It hung up. Trying again...', ELOOKING: 'Looking for it on your Wi-Fi...' };
function line(b) {
  const n = b.now, bat = n.battery !== null ? `Battery ${n.battery}%.` : '';
  switch (n.doing) {
    case 'cleaning': case 'spot': return `${n.minutes ? `${mins(n.minutes)} in. ` : 'Just started. '}${bat}`;
    case 'homing': return `On its way to the dock. ${bat}`;
    case 'charging': return `On its dock. ${bat}`; case 'ready': return 'On its dock, fully charged.'; case 'refuelling': return `It'll carry on by itself after this. ${bat}`;
    case 'paused': return `Waiting for you. ${bat}`; case 'stopped': return `Off its dock. ${bat}`; case 'stuck': return n.error ? `${n.error.title}.` : 'It\'s stuck.';
    case 'offline': return WHY[b.problem] || 'Trying to reach it. Is it on its dock, and is your Wi-Fi on?'; case 'unplugged': return 'Its dock has no power. Check the plug.'; default: return bat;
  }
}

function status(b) {
  const n = b.now, s = A.s, run = s.run && s.run.robot === b.id ? s.run : null, big = { stuck: 'coral', offline: 'grey', unplugged: 'coral', paused: 'sun', charging: 'sun', refuelling: 'sun', homing: 'iris' }[n.doing] || 'teal';
  const busy = A.ui.busy, off = n.doing === 'offline';
  const act = (d) => () => { A.do(d); if (d === 'beep' && A.stage) A.stage.beep(); };
  const mainBtn = n.moving ? ['Pause', 'pause', 'pause'] : n.doing === 'paused' || n.doing === 'stuck' ? ['Carry on', 'play', 'resume'] : ['Clean', 'play', 'clean'];
  const small = (label, ic, d, o = {}) => h('button.key', { type: 'button', onclick: o.go || act(d), disabled: off || o.disabled || busy[d], title: o.title, class: o.tone || '' }, icon(ic, 24), h('span', null, label));
  const held = !!A.ui.part || A.ui.view !== 'room'; // the picture needs the space, so the words get their own glass
  const hands = !!(run && run.ask && n.docked); // it's waiting for you on its dock: the list is what matters now
  return h('section.status', { class: held ? 'held sheet' : '', 'aria-label': 'What it\'s doing' },
    h('div.words', { class: big }, h('h1', null, DOING[n.doing] || n.doing), h('p', null, line(b))),
    n.battery !== null && !hands && h('div.battery', { class: n.battery <= 15 ? 'low' : n.battery <= 40 ? 'mid' : '', role: 'img', 'aria-label': `Battery ${n.battery}%` }, Array.from({ length: 20 }, (_, i) => h('i', { class: i < Math.round(n.battery / 5) ? 'on' : '' }))),
    run && h('div.run.sheet', null,
      h('div.runhead', null, h('b', null, run.name), h('span', null, run.rounds > 1 && `Round ${run.round} of ${run.rounds}. `, `Step ${run.step + 1} of ${run.steps.length}: ${stepText(run.steps[run.step]).replace(/[.?]$/, '')}`), h('button.link', { type: 'button', onclick: () => A.do('stopProgram', { then: n.docked ? null : 'home' }) }, 'End it')),
      rug(run, run.step, true),
      run.ask ? h('div.asking', null, h('p', null, run.ask), run.list && h('ul', null, run.list.map((x) => h('li', null, x))), btn(run.list ? 'It\'s ready' : 'Continue', () => A.do('answer'), { kind: 'main', icon: 'check' })) : run.note && h('p.note', null, run.note)),
    !hands && h('div.keys.sheet', null,
      h('button.go', { type: 'button', class: mainBtn[2] === 'pause' ? 'sun' : 'teal', onclick: act(mainBtn[2]), disabled: off || busy[mainBtn[2]] }, icon(mainBtn[1], 28), mainBtn[0]),
      small('Go home', 'home', 'home', { disabled: n.docked || n.doing === 'homing', tone: 'iris' }), small('Stop', 'stop', 'stop', { disabled: n.docked || n.doing === 'stopped', tone: 'coral' }), small('Beep', 'bell', 'beep', { disabled: n.docked, tone: 'berry', title: n.docked ? 'It can only beep when it\'s off its dock' : 'Make it beep, so you can find it' })));
}

const TABS = [['clean', 'Clean', 'broom', cleanTab], ['rooms', 'Rooms', 'plan', roomsTab], ['programs', 'Programs', 'rug', programsTab], ['time', 'Timetable', 'clock', timeTab], ['care', 'Care', 'heart', careTab], ['history', 'History', 'list', historyTab], ['settings', 'Settings', 'gear', settingsTab]];
const VIEWS = [['room', 'Close up', 'Close'], ['whole', 'Whole room', 'Room'], ['top', 'From above', 'Above'], ['under', 'Underneath', 'Under'], ['inside', 'Inside']];

function fixIt(b) {
  const e = b.now.error; if (!e || b.now.doing !== 'stuck') return null;
  return h('section.fix', { role: 'alert' }, h('h2', null, e.title), h('p', null, 'The part is lit up red in the picture. Here\'s the fix:'), h('ol', null, e.steps.map((x) => h('li', null, x))), btn('Carry on', () => A.do('resume'), { kind: 'main', icon: 'play' }), btn('Make it beep', () => { A.do('beep'); if (A.stage) A.stage.beep(); }, { icon: 'bell' }), !b.features.position && A.stage && onScreen(A, b) && h('p.where', null, 'Found it? ', h('button.link', { type: 'button', onclick: () => pointAt(b) }, 'Show roombi where it was'), ', and it reminds you to check there next time.'));
}
/** Tap the place in the picture where it got stuck. It gets a red flag. */
function pointAt(b) {
  const r = onScreen(A, b), end = () => { A.ui.aim = false; A.stage.aim(null); A.look('whole'); }; A.ui.aim = end; A.look('top');
  A.stage.aim(async (x, z) => { if (Math.abs(x) > r.w / 2 || Math.abs(z) > r.d / 2) return; A.stage.place(x, z); end(); await A.do('stuckAt', { id: r.id, x, z, robot: b.id }, { say: 'Got it. There\'s a red flag there now.' }); });
}

function main() {
  const b = A.bot, s = A.s, due = b.care.filter((p) => p.due === 'now').length, tab = TABS.find((t) => t[0] === A.ui.tab) || TABS[0];
  const drawing = !!A.ui.room, mine = onScreen(A, b), been = mine && mine.area && b.now.doing === 'cleaning' ? Math.round(covered(b.now.minutes, mine.area) * 20) * 5 : 0;
  const guess = !drawing && !A.ui.aim && !b.features.position && ['cleaning', 'homing'].includes(b.now.doing) && A.ui.view !== 'under' && A.ui.view !== 'inside' && !A.ui.part;
  return [
    h('header.top.sheet', null, brand(), h('div.who', null, s.robots.length > 1 ? h('span.pick', null, h('select', { value: b.id, 'aria-label': 'Which Roomba', onchange: (e) => A.do('pick', { robot: e.target.value }) }, s.robots.map((r) => h('option', { value: r.id, selected: r.id === b.id }, r.name)))) : h('b', null, b.name), h('span', null, b.features.model.name, b.pretend && ' (pretend)')),
      A.link !== 'ok' && h('span.offline', null, A.link === 'asleep' ? 'Your computer is asleep or off' : 'Reconnecting...')),
    !drawing && h('nav.views.sheet', { 'aria-label': 'How to look at it' }, VIEWS.map(([k, t, short]) => h('button', { 'aria-label': t, type: 'button', 'aria-pressed': String(A.ui.view === k && !A.ui.part), onclick: () => { A.ui.part = null; A.ui.view = k; if (A.stage) A.stage.view(k); draw(); } }, innerWidth < 860 && short || t))),
    A.ui.part && h('div.partname.sheet', null, h('b', null, PART[A.ui.part] || A.ui.part), h('span', null, ABOUT[A.ui.part] || ''), h('button.link', { type: 'button', onclick: () => { A.ui.part = null; A.stage.view(A.ui.view); draw(); } }, 'Put it down')),
    guess && h('p.guess.sheet', null, `A ${b.features.model.name.replace('Roomba ', '') || 'Roomba like this'} can't say where it is, so the path is a guess. ${been >= 10 ? `It has probably been over ${been > 95 ? 'nearly all' : `${been}%`} of the floor by now.` : 'Everything else is live.'}`),
    A.ui.aim && h('div.partname.sheet', null, h('b', null, 'Where was it?'), h('span', null, 'Tap that place on the floor in the picture.'), h('button.link', { type: 'button', onclick: () => A.ui.aim() }, 'Never mind')),
    !drawing && status(b),
    h('main.panel.sheet', null, h('div.scroll', { 'data-key': tab[0] }, !drawing && fixIt(b), tab[3](A, b))),
    h('nav.tabs.sheet', { 'aria-label': 'Sections' }, TABS.map(([k, t, ic]) => h('button', { type: 'button', 'aria-current': k === tab[0] ? 'page' : undefined, onclick: async () => { if (A.ui.room) { await finish(A); if (A.ui.room) return; } A.ui.tab = k; A.ui.edit = null; if (k === 'rooms' && A.s.rooms.length && A.ui.view === 'room') A.look('whole'); if (A.ui.part) { A.ui.part = null; A.stage.view(A.ui.view); } draw(); requestAnimationFrame(() => { const x = document.querySelector('.panel .scroll'); if (x) x.scrollTop = 0; }); } }, icon(ic, 23), h('span', null, t), k === 'care' && due > 0 && h('em', { 'aria-label': `${due} to do` }, String(due))))),
  ];
}
const PART = { body: 'Body', bumper: 'Bumper', eye: 'Dock finder', clean: 'Clean button', house: 'House button', target: 'Target button', bin: 'Bin', filter: 'Filter', fan: 'Suction fan', battery: 'Battery', brain: 'Circuit board', brushes: 'Big brushes', wheelL: 'Left wheel', wheelR: 'Right wheel', wheels: 'Wheels', cliff: 'Drop sensors', caster: 'Front wheel', sideBrush: 'Side brush', contacts: 'Charging strips', dock: 'Dock' };
const ABOUT = { body: 'Keeps everything in one piece.', bumper: 'Clicks in when it touches something, so it knows to turn.', eye: 'Sees the light from its dock, and from virtual walls.', clean: 'Press to start, press again to pause.', house: 'Sends it home.', target: 'Cleans one small spot.', bin: 'Where the dirt ends up. Press the button at the back to pull it out.', filter: 'Keeps fine dust from blowing back out.', fan: 'Pulls the dirt into the bin.', battery: 'Good for about an hour of cleaning when it\'s new.', brain: 'Decides where to turn next.', brushes: 'They spin towards each other and lift dirt off the floor.', wheelL: 'Springs up and down so it can climb onto rugs.', wheelR: 'Springs up and down so it can climb onto rugs.', cliff: 'Four little eyes that stop it falling down the stairs.', caster: 'Rolls and steers. Half pale, half dark, so the robot can see it turning.', sideBrush: 'Sweeps dirt out of corners into its path.', contacts: 'Two metal strips that touch the dock to charge.', dock: 'Its home and its charger. Keep it on hard floor against a wall.' };

// ── after drawing: Fluff, and the 3D room ──
function after() {
  const b = A.bot, d = b && b.now.doing;
  const pose = !b ? 'happy' : d === 'offline' ? 'asleep' : b.now.moving ? 'scared' : d === 'stuck' ? 'worried' : 'happy';
  document.querySelectorAll('canvas.fluff').forEach((c) => { if (c.dataset.pose !== pose) { c.dataset.pose = pose; paint(c, pose); } });
  document.title = b ? `${{ cleaning: 'Cleaning', homing: 'Going home', stuck: 'Needs a hand' }[d] || 'roombi'}${d === 'cleaning' || d === 'homing' || d === 'stuck' ? ': roombi' : ''}` : 'roombi';
  document.body.classList.toggle('gated', !b || !!A.ui.setup || !A.s || A.hello.state !== 'in');
  document.body.classList.toggle('held-part', !!A.ui.part || !!A.ui.aim); document.body.classList.toggle('drawing', !!A.ui.room);
  if (!A.stage) return;
  const phone = innerWidth < 860, gated = document.body.classList.contains('gated');
  const held = document.querySelector('.status.held') || (['whole', 'top'].includes(A.ui.view) && !A.ui.room && document.querySelector('.status'));
  const all = !gated && !A.ui.part && (A.ui.room || ['whole', 'top'].includes(A.ui.view)), over = all ? (A.ui.room ? 62 : 96) / (phone ? innerHeight / 2 : innerHeight) : 0;
  const pad = phone ? [0, 0, Math.round(over * 100) / 100] : [Math.min(0.5, (gated ? 560 : 500) / innerWidth), gated || A.ui.room ? 0 : held ? Math.min(0.45, (held.offsetHeight + 10) / innerHeight) : 0.12, over].map((x) => Math.round(x * 100) / 100);
  if (String(pad) !== A.pad) { A.pad = String(pad); A.stage.room_(...pad); }
  if (b && !A.ui.setup) {
    const r = onScreen(A, b), run = A.s.run && A.s.run.robot === b.id ? A.s.run : null, look = r ? JSON.stringify([r.id, r.w, r.d, r.cut, r.floor, r.paint, r.dock, r.doors, r.things, r.marks]) : 'demo';
    if (!A.ui.room && look !== A.roomSig) { const first = A.roomSig === undefined; A.roomSig = look; A.stage.house(r || DEMO); if (first && r) A.look('whole'); } else if (A.ui.room) A.roomSig = '';
    if (b.features.position && b.floor !== A.floorN && !A.asking && Date.now() - (A.floorAt || 0) > 4000) { A.asking = true; A.floorAt = Date.now(); const n = b.floor; A.net.do('floor', { robot: b.id }).then((t) => { A.floorN = n; A.stage.seen(t); }).catch(() => {}).finally(() => { A.asking = false; }); }
    const sig = JSON.stringify([b.id, b.now, b.features.position, r && r.id, b.where, run && [run.room, run.mark, !!run.list]]);
    if (sig !== A.sig) {
      A.sig = sig; A.stage.set(b.now, b.features, b.id, { away: !!r && r.id !== b.where, shut: !!run && !!r && run.room === r.id && !run.list, mark: run && run.mark });
      const e = b.now.doing === 'stuck' && b.now.error;
      if (e && A.trouble !== e.code) { A.trouble = e.code; A.ui.part = e.part; A.stage.focus(e.part, 'hot'); draw(); } else if (!e && A.trouble) { A.trouble = null; A.ui.part = null; A.stage.view(A.ui.view); draw(); }
    }
  } else if (!b && !A.demoSet) { A.demoSet = true; A.stage.set({ doing: 'ready', battery: 100, docked: true, moving: false, bin: {}, error: null }, {}, 'setup'); }
}
/** Pick a part up and look at it. */
A.show = (part, kind) => { A.ui.part = part; if (A.stage) A.stage.focus(part, kind); draw(); };

async function begin() {
  A.hello.state = 'in';
  A.net.start(); draw();
}

(async () => {
  A.net = new Net({
    onState: (s) => { A.s = s; if (A.version && A.version !== s.version) { location.reload(); return; } A.version = s.version; draw(); },
    onNotice: (n) => { if (A.ui.room && !n.urgent) return; toast(n.text ? `${n.title}. ${n.text}` : n.title, n.urgent); if (document.hidden && 'Notification' in window && Notification.permission === 'granted' && !A.local) try { new Notification(n.title, { body: n.text, icon: 'icon-180.png' }); } catch { /* phones want a service worker */ } },
    onLink: (l) => { if (l === 'out') { A.s = null; A.hello = { ...A.hello, state: 'signin' }; draw(); return; } if (A.link !== l) { A.link = l; draw(); } },
  });
  for (;;) { try { A.hello = await A.net.hello(); break; } catch { await new Promise((r) => setTimeout(r, 1500)); } }
  const pass = /[#&]pass=([0-9a-f]{32})/.exec(location.hash); if (location.hash) history.replaceState(null, '', location.pathname);
  if (pass && A.hello.state === 'signin') { try { await A.net.usePass(pass[1]); A.hello.state = 'in'; } catch (e) { toast(e.message, true); } }
  if (A.hello.state === 'in') A.net.start();
  draw();
  try { await Promise.all(['800 20px Rounded', '700 20px Rounded'].map((f) => document.fonts.load(f))); } catch { /* the system font is fine */ }
  try {
    const { Stage } = await import('./stage.js');
    A.stage = new Stage($('stage'), { calm, onPick: (p) => { if (A.bot && !A.ui.setup) A.show(p); } });
    const look = () => A.stage.theme(window.roombiLook.now()); look(); addEventListener('roombi-look', look);
    document.body.classList.add('lit'); draw();
  } catch (e) { console.error(e); document.body.classList.add('flat'); }
  addEventListener('resize', draw); addEventListener('keydown', (e) => keys(A, e));
})();

export { STEP };
