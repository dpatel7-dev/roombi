// The setup, for people who have never set up anything. One thing on screen at a time,
// and the 3D robot shows the button it's talking about.

import { h, btn, field, icon } from './ui.js';
import { encode } from './qr.js';

const go = (A, step, more = {}) => { A.ui.setup = { ...(A.ui.setup || {}), ...more, step, err: '' }; A.draw(); requestAnimationFrame(() => { const s = document.querySelector('.guide .scroll'); if (s) s.scrollTop = 0; }); };
const TRAIL = [['account', 'Account'], ['wifi', 'Wi-Fi'], ['ready', 'Get ready'], ['find', 'Find it'], ['hold', 'Pair'], ['name', 'Name'], ['phone', 'Phone'], ['room', 'Room']];
const NOW = { account: 0, wifi: 1, app: 1, alone: 1, joining: 1, ready: 2, find: 3, hold: 4, cloud: 4, name: 5, phone: 6, room: 7 };

/** Light up buttons on the 3D robot while a step is about them. */
function point(A, what, buttons) { const k = JSON.stringify([what, buttons]); if (A.stage && A.pointing !== k) { A.pointing = k; if (what) A.stage.focus(what); else A.stage.view('room'); A.stage.buttons(buttons || []); } }

export function setupView(A, brand) {
  const u = A.ui.setup || (A.ui.setup = { step: A.hello.state === 'new' ? 'account' : 'wifi' });
  if (u.step === 'account' && A.hello.state !== 'new') u.step = 'wifi';
  const st = (A.s && A.s.setup) || {}, P = st.pairing;
  if (u.step === 'hold' && P && P.state === 'done' && A.s.robots.some((r) => r.id === P.blid)) { u.step = 'name'; u.name = undefined; A.do('pairStop'); }
  if (u.step === 'joining' && A.s && A.s.robots.some((r) => r.id === u.blid && r.online)) { u.step = 'name'; u.name = undefined; }
  const where = { hold: ['buttons', u.home ? ['house'] : ['house', 'target']], alone: ['buttons', ['house', 'target']], ready: ['dock', []] }[u.step] || [null, []];
  point(A, ...where);
  const more = A.s && A.s.robots.length > 0;
  return h('div.guide.sheet', null,
    h('header', null, brand(), more && h('button.link', { type: 'button', onclick: () => leave(A) }, 'Close')),
    h('ol.trail', { 'aria-label': 'Steps' }, TRAIL.map(([k, t], i) => (more && A.ui.setup.extra && k === 'account' ? null : h('li', { class: i < NOW[u.step] ? 'past' : i === NOW[u.step] ? 'on' : '', 'aria-current': i === NOW[u.step] ? 'step' : undefined }, h('span', null, t))))),
    A.s && A.s.update && A.local && h('p.newer', null, `roombi ${A.s.update} is out. `, h('button.link', { type: 'button', onclick: async () => { if (await A.do('update')) A.toast('Updating. This page reloads by itself in a minute.'); } }, 'Update now')),
    h('div.scroll', { 'data-key': u.step }, u.step === 'wifi' && ['wsl', 'cloud', 'chromebook', 'container'].includes((st.place || {}).kind) ? lost(A, u, { why: st.place.kind }, st.place) : STEPS[u.step](A, u, st), u.err && h('p.err', { role: 'alert' }, u.err)));
}
function leave(A) { A.do('pairStop'); A.ui.setup = null; A.pointing = null; A.sig = null; A.roomSig = undefined; if (A.stage) { A.stage.buttons([]); A.stage.view('room'); } A.draw(); }
const attempt = async (A, u, fn) => { if (u.busy) return; u.busy = true; u.err = ''; A.draw(); try { await fn(); } catch (e) { u.err = e.message; } u.busy = false; A.draw(); };
const pretend = (A) => h('p.aside', null, 'No Roomba with you? ', h('button.link', { type: 'button', onclick: async () => { if (await A.do('pretend')) leave(A); } }, 'Try roombi with a pretend one'), '.');
const steps = (...list) => h('ol.steps', null, list.filter(Boolean).map((x) => h('li', null, h('div', null, x))));

const STEPS = {
  account(A, u) {
    const make = (e) => { if (e.type === 'submit') e.preventDefault(); return attempt(A, u, async () => {
      const name = (u.name || '').trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{1,23}$/.test(name)) throw new Error('Pick a name with 2 to 24 letters or numbers, and no spaces. Like: dhruv');
      if ((u.pw || '').length < 8) throw new Error('Make the password at least 8 characters. Three random words are easy to remember.');
      if (u.pw !== u.pw2) throw new Error('The two passwords aren\'t the same. Type them again.');
      await A.net.signUp(name, u.pw); u.pw = u.pw2 = ''; A.hello.state = 'in'; A.net.start(); go(A, 'wifi');
    }); };
    return h('form', { onsubmit: make }, h('h1', null, 'Hi! Let\'s get your Roomba going.'), h('p', null, 'It takes about 5 minutes, and you only do it once. First, make an account. You\'ll use the same name and password on your phone.'),
      field('Pick a name', { type: 'text', name: 'username', autocomplete: 'username', autocapitalize: 'none', maxlength: 24, value: u.name || '', oninput: (e) => { u.name = e.target.value; } }, 'Like your first name. No spaces.'),
      field('Pick a password', { type: u.show ? 'text' : 'password', autocomplete: 'new-password', value: u.pw || '', oninput: (e) => { u.pw = e.target.value; } }, 'At least 8 characters.'),
      field('Type it again', { type: u.show ? 'text' : 'password', autocomplete: 'new-password', value: u.pw2 || '', oninput: (e) => { u.pw2 = e.target.value; } }),
      h('label.tick', null, h('input', { type: 'checkbox', checked: !!u.show, onchange: (e) => { u.show = e.target.checked; A.draw(); } }), 'Show the password'),
      h('button.btn.main.wide', { type: 'submit', disabled: u.busy }, u.busy ? 'Making it...' : 'Make my account'),
      h('p.hint', null, 'Your account lives on this computer, not on a company\'s server. If you forget the password, you can set a new one from this computer.'));
  },

  wifi: (A) => [h('h1', null, 'Is your Roomba on your Wi-Fi?'), h('p', null, 'Look at the top of the robot for a small Wi-Fi light (three curved lines).'),
    h('button.choice', { type: 'button', onclick: () => go(A, 'ready') }, h('b', null, 'Yes'), h('span', null, 'The light is on and steady, or I\'ve used iRobot\'s app with it.')),
    h('button.choice', { type: 'button', onclick: () => go(A, 'app') }, h('b', null, 'No, or I\'m not sure'), h('span', null, 'The light is off or blinking, it\'s brand new, or I changed my Wi-Fi.')),
    h('details', null, h('summary', null, 'Will roombi work with my Roomba?'), h('p', null, h('b', null, 'Yes'), ' if it uses the app called iRobot Home (Classic): the 600 series with Wi-Fi (like the 675 and 690), 800, 900, e, i, j and s series.'), h('p', null, h('b', null, 'No'), ' if it uses the newer app called Roomba Home. Those came out in 2025 or later and speak a different language. Watch out: the new Roomba Plus 675, which mops and has a big washing dock, is one of them. The classic 675 is round and black, with a big CLEAN button in the middle.')), pretend(A)],

  app: (A) => [h('h1', null, 'Put it on your Wi-Fi'), h('p', null, 'The surest way is iRobot\'s own phone app. You only need it for this one step.'),
    steps('On your phone, get iRobot\'s app from the App Store or Google Play. For a 600 series Roomba, like the 675, it\'s the one called iRobot Home (Classic).', 'Open it, make an iRobot account, and follow its steps to add your robot.', 'When it asks for Wi-Fi, pick your normal one. If you have two, pick the one without 5G in its name.', 'Close the app all the way (swipe it off the screen).'),
    btn('Done, it\'s on my Wi-Fi', () => go(A, 'ready'), { kind: 'main' }), btn('Back', () => go(A, 'wifi')),
    A.local && h('details', null, h('summary', null, 'Can I do it without iRobot\'s app?'), h('p', null, 'Maybe. roombi can try to put the robot on your Wi-Fi itself. It works by copying what iRobot\'s app does, and it hasn\'t been tried on every model. Use it if the app won\'t work for you.'), h('p', null, 'If the robot is already in iRobot\'s app, that app will need to add it again afterwards.'), btn('Try it', () => go(A, 'alone')))],

  alone(A, u, st) {
    const w = st.wifi || {};
    const start = () => attempt(A, u, async () => {
      if (!(u.ssid || '').trim()) throw new Error('Type the name of your home Wi-Fi.');
      if ((u.wpw || '').length < 8) throw new Error('Type your Wi-Fi password. It has at least 8 characters.');
      const r = await A.net.do('wifiLook'); if (!r) throw new Error('This computer isn\'t on the Roomba\'s own Wi-Fi yet. Do step 3 again, wait ten seconds, then press the button.');
      u.blid = r.blid; await A.net.do('wifiJoin', { ssid: u.ssid.trim(), pass: u.wpw, blid: r.blid }); u.wpw = ''; go(A, 'joining');
    });
    return [h('h1', null, 'Let roombi do it'), h('p', null, 'Type your home Wi-Fi first, because this computer will be off the internet for a minute.'),
      field('Your Wi-Fi\'s name', { type: 'text', value: u.ssid || '', oninput: (e) => { u.ssid = e.target.value; } }, 'Exactly as it\'s spelled, with capitals. Use the 2.4 GHz one.'), field('Your Wi-Fi\'s password', { type: 'password', value: u.wpw || '', oninput: (e) => { u.wpw = e.target.value; } }, 'It goes straight to the robot. roombi doesn\'t keep it.'),
      steps('Put the robot on its dock.', 'Hold its two small buttons (the house and the target) together for about 2 seconds, until it plays a tune. The Wi-Fi light starts blinking. Let go.', 'On this computer, open your Wi-Fi list and join the network called Roomba- or iRobot- and some numbers. If it says there\'s no internet, that\'s right.', 'Come back here and press the button.'),
      btn(u.busy ? { secret: 'Shaking hands...', talking: 'Telling it about your Wi-Fi...', moving: 'It\'s moving over...' }[w.step] || 'Working...' : 'I\'ve joined the Roomba\'s Wi-Fi', start, { kind: 'main', disabled: u.busy }), btn('Back', () => go(A, 'app'))];
  },
  joining: (A) => [h('h1', null, 'Now join your own Wi-Fi again'), steps('Open this computer\'s Wi-Fi list and pick your normal Wi-Fi.', 'Wait. The robot\'s Wi-Fi light stops blinking and stays on.'), h('p.wait', null, icon('wait'), 'Looking for your Roomba. This can take a minute or two...'), btn('It\'s been 3 minutes. Find it by hand', () => go(A, 'ready'))],

  ready(A, u) {
    const c = u.done || (u.done = {}), items = [['dock', 'The Roomba is on its dock', 'You should see a light on it.'], ['app', 'iRobot\'s app is closed on every phone', 'A Roomba only talks to one app at a time.'], ['same', 'This computer is on the same Wi-Fi as the Roomba', 'A cable into the same router is fine too.']];
    const all = items.every(([k]) => c[k]);
    return [h('h1', null, 'Three quick checks'), h('div.checks', null, items.map(([k, t, n]) => h('label', { class: c[k] ? 'on' : '' }, h('input', { type: 'checkbox', checked: !!c[k], onchange: (e) => { c[k] = e.target.checked; A.draw(); } }), h('span', null, h('b', null, t), h('small', null, n))))),
      h('p.hint', null, 'Do you use Home Assistant with this Roomba? Turn that part off first, for the same reason as the app.'),
      btn('Find my Roomba', () => { go(A, 'find'); A.do('find'); }, { kind: 'main', icon: 'wifi', disabled: !all }), btn('Back', () => go(A, 'wifi')), pretend(A)];
  },

  find(A, u, st) {
    const list = (st.found || []);
    if (st.finding) return [h('h1', null, 'Looking...'), h('p', { role: 'status' }, { doors: 'Nobody answered the first call, so I\'m asking every device on your Wi-Fi, one by one.', look: 'Still nothing. Checking who else is here, to find out why.' }[st.step] || 'Calling out on your Wi-Fi to see who answers.'), h('div.radar', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), list.length > 0 && h('p', null, `Found ${list.length} so far.`), h('p.hint', null, 'This can take half a minute. If Windows asks about the firewall, tick Private networks and press Allow.')];
    if (list.length) return [h('h1', null, list.length > 1 ? 'Which one is it?' : 'There it is!'), list.map((r) => h('button.choice.found', { type: 'button', onclick: () => { u.home = r.model.buttons === 'home'; u.r = r; go(A, 'hold'); A.do('pair', { blid: r.blid }); } }, icon('bot', 34), h('b', null, r.name), h('span', null, `${r.model.name}${r.have ? '. Already added: pick it to pair again.' : ''}`), h('small', null, r.ip))), btn('Look again', () => A.do('find')), btn('Back', () => go(A, 'ready'))];
    return lost(A, u, st.report || {}, st.place || {});
  },

  hold(A, u, st) {
    const p = st.pairing || {}, r = u.r || {};
    if (p.state === 'timeout') return [h('h1', null, 'It didn\'t work this time'), h('p', null, 'No harm done. The usual reasons:'), steps('The buttons were let go too early. Wait for the tune.', 'They were held too long. After 10 seconds the robot restarts instead: wait a minute, then try again.', 'iRobot\'s app was still open on a phone somewhere.'), btn('Try again', () => A.do('pair', { blid: r.blid }), { kind: 'main' }), cloudLink(A)];
    const busy = p.problem === 'ECONNREFUSED' || p.problem === 'ECONNRESET' || p.problem === 'EBUSY', gone = p.problem === 'ETIMEDOUT' || p.problem === 'EHOSTUNREACH';
    return [h('h1', null, u.home ? 'Hold the HOME button' : 'Hold the two small buttons'),
      u.home ? steps('Keep the robot on its dock.', 'Hold the HOME button (the little house) for about 2 seconds. On some models it\'s the CLEAN button, or two buttons together.', 'When it plays a tune, let go. The Wi-Fi light blinks.') : steps('Keep the robot on its dock.', ['Press the ', h('b', null, 'house'), ' and the ', h('b', null, 'target'), ' at the same time. They\'re the small buttons next to the big CLEAN button, and they\'re lit up in the picture. (Yours might say DOCK and SPOT.)'], 'Hold them for about 2 seconds. When it plays a tune, let go. The Wi-Fi light blinks.'),
      h('p.wait', { role: 'status' }, icon('wait'), busy ? 'The robot is busy with another app. Close iRobot\'s app on every phone.' : gone ? 'The robot stopped answering. Is it still on its dock?' : 'I\'m listening. This page moves on by itself when it works.'),
      btn('Back', () => { A.do('pairStop'); go(A, 'find'); }), cloudLink(A)];
  },

  cloud(A, u) {
    const send = (e) => { if (e.type === 'submit') e.preventDefault(); return attempt(A, u, async () => { await A.net.do('cloud', { email: u.email, password: u.ipw }); u.ipw = ''; A.do('pairStop'); go(A, 'name', { name: undefined }); }); };
    return h('form', { onsubmit: send }, h('h1', null, 'Sign in to iRobot, once'), h('p', null, 'Newer models keep their password with iRobot. Sign in with the account from iRobot\'s app, and roombi will fetch it.'),
      field('iRobot email', { type: 'email', autocomplete: 'off', value: u.email || '', oninput: (e) => { u.email = e.target.value; } }), field('iRobot password', { type: 'password', autocomplete: 'off', value: u.ipw || '', oninput: (e) => { u.ipw = e.target.value; } }),
      h('p.hint', null, 'It goes straight from this computer to iRobot, is used once, and isn\'t saved.'), h('button.btn.main', { type: 'submit', disabled: u.busy }, u.busy ? 'Asking iRobot...' : 'Fetch my Roomba'), btn('Back', () => { go(A, 'find'); A.do('find'); }));
  },

  name(A, u) {
    const b = A.bot; if (!b) return h('p.wait', null, icon('wait'), 'Almost there...');
    if (u.name === undefined) u.name = b.name;
    const save = async () => { if (u.name.trim() && u.name.trim() !== b.name && b.online) await A.do('rename', { robot: b.id, name: u.name }); go(A, 'phone'); };
    return [h('h1', null, b.online ? 'You\'re connected!' : 'Paired. Connecting now...'), h('div.hello', null, icon('bot', 40), h('div', null, h('b', null, b.features.model.name), h('span', null, b.online ? `Battery ${b.now.battery ?? '...'}%${b.now.docked ? ', on its dock' : ''}` : 'This takes a few seconds'))), field('What\'s its name?', { type: 'text', maxlength: 30, value: u.name, oninput: (e) => { u.name = e.target.value; } }, 'Every Roomba deserves one.'), btn('Next', save, { kind: 'main', disabled: !b.online && !u.skip })];
  },

  phone(A, u) { return [h('h1', null, 'Want it on your phone too?'), h('p', null, 'You can also do this later, in Settings.'), phoneBox(A, u), btn('Next', () => (A.s.rooms.length ? leave(A) : go(A, 'room')), { kind: 'main' })]; },

  room: (A) => [h('h1', null, 'Last one: show roombi your room'), h('p', null, A.bot && A.bot.features.position ? 'The living room in the picture is made up. Draw yours, and your Roomba drives around in it.' : 'The living room in the picture is made up. Your Roomba can\'t see, so it can\'t draw yours by itself. You can, in about 2 minutes: how big it is, where the dock and the sofa are, and what to clean.'), btn('Draw my room', () => { leave(A); A.ui.newRoom = true; A.set({ tab: 'rooms' }); }, { kind: 'main', icon: 'plan' }), btn('Maybe later', () => leave(A))],
};
/** Nobody answered. Say what was checked, the most likely reason, and what to do about it. */
function lost(A, u, r, place) {
  const near = (r.networks || []).find((n) => n.asked) || (r.networks || [])[0], sus = (r.suspects || [])[0];
  const here = near ? `${near.name}, address ${near.ip}` : 'none';
  const wifi2 = 'Is your Wi-Fi split in two, with a 5G one? The Roomba can only be on the one without 5G. That\'s fine, as long as both are the same router.';
  const CASES = {
    wsl: ['This is Linux inside Windows', 'You installed roombi in WSL (Ubuntu on Windows). From in there it can\'t reach your Wi-Fi, so it will never hear your Roomba, and it can\'t put itself in the Start menu. Install the Windows one instead:', ['Press the Windows key, type cmd, and press Enter. (The black one called Command Prompt, not Ubuntu.)', ['Paste this line and press Enter:', h('code.cmd', null, 'curl.exe -fsSL https://raw.githubusercontent.com/dpatel7-dev/roombi/main/install.ps1 | powershell -NoProfile -ExecutionPolicy Bypass -Command "[Console]::In.ReadToEnd() | iex"')]]],
    cloud: [`This computer isn't in your house`, `It's in ${place.name || 'a data center'}, so it can't hear your Roomba. Your Roomba only answers computers on your own Wi-Fi.`, ['Install roombi on a computer at home, on the same Wi-Fi as the Roomba. A Raspberry Pi works too.', 'To control it from this computer as well, turn on Control from anywhere there.']],
    chromebook: ['Chromebooks keep Linux apps in a box', 'From inside it, roombi can\'t hear your Roomba.', ['Install roombi on a Windows or Linux computer at home, or on a Raspberry Pi.', 'Then open it from this Chromebook\'s browser: Settings, Use my phone.']],
    container: ['roombi is running inside a container', 'From inside it, it can\'t hear your Roomba.', ['Install it straight on the computer, or give the container the host\'s network.']],
    vm: ['This is a computer inside a computer', `It's running in ${place.name || 'a virtual machine'}, which usually hides it from your Wi-Fi.`, ['In the virtual machine\'s network settings, change NAT to Bridged, then look again.', 'Or install roombi on the real computer.']],
    offline: ['This computer isn\'t on a network', 'Join the same Wi-Fi as your Roomba, then look again.', ['Open the Wi-Fi list on this computer and pick your home Wi-Fi.']],
    vpn: ['I can only see a VPN', 'It hides your home network from roombi.', ['Turn the VPN off, or let it use your local network ("LAN access").', 'Then look again.']],
    alone: ['I can\'t see anything else on this Wi-Fi', 'Your router is keeping its devices apart. That\'s what guest networks do.', ['Put this computer on your normal Wi-Fi, not the guest one.', 'The Roomba needs to be on the normal one too.', 'Still the same? In your router\'s app, turn off anything called AP isolation, client isolation or device isolation.']],
    suspect: ['Something here looks like a Roomba', `There's a device at ${sus ? sus.ip : '?'} with a Roomba's front door, but it isn't saying its name. That usually means it needs a restart.`, ['Close iRobot\'s app on every phone.', 'Hold the robot\'s two small buttons (house and target) for about 10 seconds, until it restarts. Put it on its dock.', 'Wait two minutes, then look again.']],
    notthere: ['Your Roomba isn\'t on this Wi-Fi', `I asked every address and there ${r.others === 1 ? 'is 1 other device' : `are ${r.others} other devices`} here, but none of them is a Roomba.`, ['Look at the Wi-Fi light on the robot. Off or blinking means it isn\'t on any Wi-Fi: press Put it on my Wi-Fi below.', 'Steady? Then it\'s on a different Wi-Fi than this computer. Open iRobot\'s app and see which one it says.', wifi2, 'Just put it on its dock? Give it two minutes to wake up.']],
  };
  const [t, sub, todo] = r.ip ? [`Nothing answered at ${r.ip}`, 'Either that\'s not the Roomba, or it\'s asleep.', ['Check the address again.', 'Put the Roomba on its dock and wait a minute.']] : CASES[r.why] || CASES.notthere;
  const facts = `roombi ${A.s.version}: ${r.why || 'no answer'}. ${place.kind}${place.name ? ` (${place.name})` : ''}. Networks: ${(r.networks || []).map((n) => `${n.name} ${n.ip} (${n.kind}, asked ${n.asked})`).join('; ') || 'none'}. Others here: ${r.others ?? '?'}. Looks like one: ${(r.suspects || []).map((x) => `${x.ip} ${x.mac || ''}`).join('; ') || 'none'}.`;
  return [h('h1', null, t), h('p', null, sub), steps(...todo),
    !['wsl', 'cloud', 'chromebook', 'container'].includes(r.why) && btn('Look again', () => A.do('find'), { kind: 'main', icon: 'wifi' }), ['notthere', undefined].includes(r.why) && btn('Put it on my Wi-Fi', () => go(A, 'app')), btn('Back', () => go(A, 'ready')),
    h('details', null, h('summary', null, 'What I checked'), h('p', null, 'This computer\'s network: ', h('b', null, here), near && near.asked ? `. I asked ${near.asked} addresses on it.` : '.'), h('p', null, 'Asking someone for help? Send them this:'), h('code.cmd', null, facts), btn('Copy it', async () => { try { await navigator.clipboard.writeText(facts); A.toast('Copied.'); } catch { A.toast('Select the text and copy it by hand.', true); } })),
    h('details', null, h('summary', null, 'I know its address'), h('p', null, 'You can see it in your router\'s app, or in iRobot\'s app under Wi-Fi details.'), field('Address', { type: 'text', inputmode: 'decimal', placeholder: '192.168.1.42', value: u.ip || '', oninput: (e) => { u.ip = e.target.value.trim(); } }), btn('Ask that address', () => A.do('find', { ip: u.ip }))), pretend(A)];
}
const cloudLink = (A) => (A.local ? h('p.aside', null, 'No luck, or a newer model (i, j or s)? ', h('button.link', { type: 'button', onclick: () => go(A, 'cloud') }, 'Sign in to iRobot instead'), '.') : null);

/** The code to scan with a phone, with the switch that lets phones in. */
export function phoneBox(A, u) {
  const s = A.s.settings; if (!A.local) return h('p.hint', null, 'You can change this on the computer roombi is installed on.');
  if (!s.phone) return [btn('Let my phone in', async () => { if (await A.do('phone', { on: true })) { u.qr = null; } }, { icon: 'phone' }), h('p.hint', null, 'Phones and laptops on your home Wi-Fi will be able to sign in. If Windows asks about the firewall, tick Private networks and press Allow.')];
  if (!u.qr || Date.now() - u.qr.at > 280000) { if (!u.asking) { u.asking = true; A.net.do('qr').then((q) => { u.qr = { ...q, at: Date.now() }; u.qrErr = ''; }).catch((e) => { u.qr = { at: Date.now() }; u.qrErr = e.message; }).finally(() => { u.asking = false; A.draw(); }); } }
  return h('div.qrbox', null, u.qr && u.qr.url ? qr(u.qr.url) : h('p', null, u.qrErr || 'Making a code...'), h('div', null, h('p', null, h('b', null, 'Point your phone\'s camera at this'), ' and tap the link. The phone has to be on the same Wi-Fi.'), u.qr && u.qr.plain && h('p.hint', null, 'Or type this address in its browser and sign in: ', h('code', null, u.qr.plain)), h('p.hint', null, 'Then use Add to Home Screen, and it opens like an app. The code works once and runs out after 5 minutes.'), btn('New code', () => { u.qr = null; A.draw(); })));
}
function qr(text) {
  const q = encode(text), n = q.size + 4; let d = ''; for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.dark(x, y)) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', `0 0 ${n} ${n}`); s.setAttribute('class', 'qr'); s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Code to scan with your phone'); s.setAttribute('shape-rendering', 'crispEdges');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s;
}
export const openSetup = (A) => { A.ui.setup = { step: 'wifi', extra: true }; A.draw(); };
