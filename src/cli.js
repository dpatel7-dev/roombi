'use strict';
// The `roombi` command. Typing just `roombi` opens the app; everything else is a
// shortcut for people who like the keyboard.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Store, home } = require('./store');
const { VERSION } = require('./hub');
const bunny = require('./bunny');

const REPO = 'dpatel7-dev/roombi';
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (n) => (s) => (tty ? `\x1b[${n}m${s}\x1b[0m` : String(s));
const bold = c(1), dim = c(2), green = c(32), red = c(31), blue = c(36), gold = c(33);
const say = (s = '') => console.log(s ? `  ${s}` : '');

const HELP = `
  ${bold('roombi')}                 open the app

  ${bold('roombi clean')}           start cleaning
  ${bold('roombi clean')} ${dim('kitchen')}   clean a room you drew
  ${bold('roombi pause')}           pause it, or carry on
  ${bold('roombi stop')}            stop
  ${bold('roombi home')}            send it back to its dock
  ${bold('roombi beep')}            make it beep, to find it
  ${bold('roombi run')} ${dim('"Quick tidy"')} run one of your programs
  ${bold('roombi status')}          what it's doing right now

  ${bold('roombi phone')}           let phones on your Wi-Fi in, and show the code to scan
  ${bold('roombi account')}         make your account here, or set a new password

  ${bold('roombi on')}  /  ${bold('off')}       start by itself when you sign in, or don't
  ${bold('roombi icon')}            put the icon back in the Start menu or app list
  ${bold('roombi doctor')}          find out why something doesn't work
  ${bold('roombi update')}          get the newest version
  ${bold('roombi restart')}         turn the background part off and on again
  ${bold('roombi uninstall')}       remove roombi from this computer
`;

const DOING = { cleaning: 'Cleaning', spot: 'Cleaning a spot', homing: 'Going home', charging: 'Charging', ready: 'On its dock, ready', refuelling: 'Charging in the middle of a clean', emptying: 'Emptying its bin', paused: 'Paused', stopped: 'Stopped, off its dock', stuck: 'Stuck', offline: 'Not connected', unplugged: 'Its dock has no power' };

// ── talking to the part that runs in the background ──
const running = () => { try { return JSON.parse(fs.readFileSync(path.join(home(), 'running.json'), 'utf8')); } catch { return null; } };
const key = () => { try { return JSON.parse(fs.readFileSync(path.join(home(), 'key.json'), 'utf8')); } catch { return ''; } };
async function ask(where, body, port = (running() || {}).port) {
  if (!port) throw new Error('roombi isn\'t running.');
  const r = await fetch(`http://127.0.0.1:${port}/api/${where}`, { method: body ? 'POST' : 'GET', headers: { 'x-roombi-key': key(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || `roombi said ${r.status}`);
  return j;
}
const act = async (what, w = {}) => (await ask('do', { do: what, with: w })).result;
async function up() { try { const h = await ask('hello'); return h.mode === 'home' ? h : null; } catch { return null; } }
async function ensure() {
  let h = await up();
  if (h && h.version === VERSION) return h;
  if (h) await quit();
  require('./service').launch();
  for (let i = 0; i < 60; i++) { await new Promise((r) => setTimeout(r, 200)); h = await up(); if (h) return h; }
  throw new Error(`roombi's background part didn't start. Look at the end of ${path.join(home(), 'roombi.log')}, or run: roombi doctor`);
}
async function quit() {
  const r = running(); if (!r) return;
  try { await ask('do', { do: 'quit' }); } catch { /* already gone */ }
  for (let i = 0; i < 25 && await up(); i++) await new Promise((x) => setTimeout(x, 200));
}

// ── the background part itself ──
async function serve() {
  const { Accounts } = require('./accounts');
  const { Hub, action } = require('./hub');
  const { Server, PORT } = require('./server');
  const { Remote } = require('./remote');
  const service = require('./service');
  const old = await up();
  if (old) { console.log('roombi is already running.'); return; }
  const store = new Store(), accounts = new Accounts(store);
  const hub = new Hub(store, { accounts, notify: require('./notify').notify, service });
  const want = Number(process.env.ROOMBI_PORT) || PORT;
  let server;
  for (let p = want; ; p++) {
    server = new Server(hub, accounts, { port: p });
    try { await server.listen(); break; } catch (e) { if ((e.code !== 'EADDRINUSE' && e.code !== 'EACCES') || p > want + 8) throw e; }
  }
  const remote = new Remote(hub, accounts); remote.start();

  hub.extra.autostart = service.isOn();
  action('autostart', ({ on }) => { const done = on ? service.turnOn() : service.turnOff(); hub.extra.autostart = service.isOn(); if (!done) throw new Error('This computer wouldn\'t let roombi change that.'); }, true);
  action('quit', () => { setTimeout(end, 150); }, true);
  action('herePass', () => (store.get('signedOutHere', false) || !accounts.exists ? null : accounts.pass()), true);
  action('update', () => { updateBehind(); }, true);
  const check = async () => {
    try { const j = await (await fetch(`${RAW}/package.json`, { signal: AbortSignal.timeout(10000) })).json(); const v = newer(j.version, VERSION) ? j.version : null; if (hub.extra.update !== v) { hub.extra.update = v; hub._changed('update'); } } catch { /* offline: look again tomorrow */ }
  };
  if (process.env.ROOMBI_NO_UPDATE !== '1') { setTimeout(check, 8000).unref(); setInterval(check, 86400000).unref(); }

  fs.writeFileSync(path.join(home(), 'running.json'), JSON.stringify({ pid: process.pid, port: server.port, version: VERSION }), { mode: 0o600 });
  let ending = false;
  function end() { if (ending) return; ending = true; remote.stop(); hub.close(); server.close(); fs.rmSync(path.join(home(), 'running.json'), { force: true }); setTimeout(() => process.exit(0), 300); }
  process.on('SIGINT', end); process.on('SIGTERM', end); process.on('SIGHUP', () => {});
  process.on('unhandledRejection', (e) => console.error(new Date().toISOString(), e));
  console.log(`${new Date().toISOString()} roombi ${VERSION} is running at http://127.0.0.1:${server.port}`);
}

const newer = (a, b) => { const x = String(a || '').split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

/** Run the installer again. It puts the new version in place and restarts the background part. */
function selfUpdate() {
  const opts = { env: { ...process.env, ROOMBI_NO_OPEN: '1' }, stdio: 'inherit', windowsHide: true, cwd: require('os').homedir() };
  const child = process.platform === 'win32'
    ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `irm ${RAW}/install.ps1 | iex`], opts)
    : spawn('sh', ['-c', `curl -fsSL ${RAW}/install.sh | sh`], opts);
  return new Promise((r) => { child.on('error', (e) => { say(red(e.message)); r(1); }); child.on('exit', r); });
}
/**
 * The same, from the app: a separate roombi does it, because the background part has to stop
 * halfway through. (PowerShell can't be that separate program: with no console at all it quits
 * without a word.) What happened ends up in ~/.roombi/update.log.
 */
function updateBehind() {
  const log = fs.openSync(path.join(home(), 'update.log'), 'w');
  const c = spawn(process.execPath, [require('./service').ENTRY, 'update'], { detached: true, windowsHide: true, stdio: ['ignore', log, log], cwd: require('os').homedir() });
  c.on('error', () => {}); c.unref(); fs.closeSync(log);
}

async function open() {
  await ensure();
  const port = running().port, pass = await act('herePass').catch(() => null);
  const url = `http://127.0.0.1:${port}/${pass ? `#pass=${pass}` : ''}`;
  if (tty) { say(); bunny.draw().forEach((l, i) => say(l + (i === 2 ? `   ${bold('roombi')} ${dim(`v${VERSION}`)}` : i === 3 ? `   ${dim('Opening the app...')}` : i === 4 ? `   ${dim('Not opening? Go to')} http://127.0.0.1:${port}` : ''))); say(); }
  if (!require('./open').openWindow(url, { width: 1240, height: 820 })) say(`Open this in your browser:  http://127.0.0.1:${port}`);
}

async function status() {
  const { s } = { s: await ask('snapshot', {}) };
  if (!s.robots.length) { say(`No Roomba set up yet. Type ${bold('roombi')} to start.`); return; }
  for (const r of s.robots) {
    const n = r.now;
    say(`${bold(r.name)} ${dim(r.features.model.name + (r.pretend ? ' (pretend)' : ''))}`);
    say(`  ${n.doing === 'stuck' ? red(DOING.stuck) : n.moving ? green(DOING[n.doing]) : DOING[n.doing] || n.doing}${n.error ? red(`: ${n.error.title}`) : ''}${n.moving && n.minutes ? `, ${n.minutes} min in` : ''}${n.battery != null ? dim(`, battery ${n.battery}%`) : ''}`);
    if (n.error) n.error.steps.forEach((x, i) => say(`    ${i + 1}. ${x}`));
  }
  if (s.run) say(`  ${gold(s.run.name)}: step ${s.run.step + 1} of ${s.run.steps.length}${s.run.ask ? `. ${bold(s.run.ask)} ${dim('(roombi answer)')}` : s.run.note ? dim(`. ${s.run.note}`) : ''}`);
}

async function doctor() {
  const good = (t) => say(`${green('ok')}  ${t}`), bad = (t, fix) => { say(`${red('!!')}  ${t}`); if (fix) say(`      ${fix}`); };
  say(bold(`roombi ${VERSION}`) + dim(`, Node ${process.versions.node}, ${process.platform} ${process.arch}`));
  const h = await up();
  if (h) good(`The background part is running (port ${running().port}).`); else { say(dim('    The background part isn\'t running. Starting it...')); try { await ensure(); good('Started it.'); } catch (e) { bad(e.message); return; } }
  if (require('./service').isOn()) good('It starts by itself when you sign in.'); else bad('It doesn\'t start by itself.', 'Fix: roombi on');
  const S = require('./service'); if (S.hasIcon() === false) { const r = S.addIcon(); if (r.ok) good('The icon was missing. Put it back.'); else bad('There\'s no icon, and this computer wouldn\'t take one.', r.lines.join(' / ')); } else if (S.hasIcon()) good('It has an icon with your other apps.');
  const s = await ask('snapshot', {});
  if (s.account) good(`Account: ${s.account.name}`); else bad('No account yet.', 'Fix: type roombi, and follow the steps.');
  const F = require('./find'), where = require('./place').place();
  const IS = { wsl: 'This is Linux inside Windows (WSL). From in here roombi can\'t hear a Roomba.', cloud: `This computer is in ${where.name}, not in your house, so it can't hear your Roomba.`, chromebook: 'This is a Chromebook\'s Linux box. From in here roombi can\'t hear a Roomba.', container: 'This is inside a container, which usually can\'t hear a Roomba.', vm: `This is a virtual machine (${where.name}). Set its network to Bridged, or it can't hear a Roomba.` };
  if (IS[where.kind]) bad(IS[where.kind], where.kind === 'wsl' ? 'Install the Windows version: https://github.com/dpatel7-dev/roombi#get-it' : 'Install roombi on a computer at home, on the same Wi-Fi as the Roomba.');
  for (const n of F.networks()) say(dim(`    Network: ${n.name}, ${n.ip}${n.kind === 'home' ? '' : ` (${n.kind})`}`));
  say(dim('    Looking for Roombas on your Wi-Fi. This can take half a minute...'));
  let rep = null; const found = await F.find({ timeout: 4000, deep: 'auto', onReport: (r) => { rep = r; } });
  if (found.length) found.forEach((r) => good(`Found ${r.name} (${r.sku || 'model unknown'}) at ${r.ip}`));
  else {
    const y = F.why(rep, where);
    bad(`No Roomba answered (${y}). Other devices here: ${rep ? rep.others : 0}.`, { notthere: 'Your Roomba isn\'t on this Wi-Fi. Is its Wi-Fi light on and steady?', alone: 'I can\'t see any other device. Is this a guest Wi-Fi?', offline: 'This computer isn\'t on a network.', vpn: 'Turn off the VPN and try again.', suspect: `Something at ${rep && rep.suspects.map((x) => x.ip).join(', ')} looks like a Roomba. Restart it: hold its two small buttons for 10 seconds.` }[y]);
  }
  for (const r of s.robots) if (r.pretend) good(`${r.name} is the pretend one.`); else if (r.online) good(`Connected to ${r.name}.`); else bad(`Can't connect to ${r.name} (${r.problem || 'still trying'}).`, r.problem === 'EAUTH' ? 'Its password changed. Set it up again: Settings, Add a Roomba.' : 'Close the iRobot app and Home Assistant: a Roomba only talks to one app at a time.');
}

/** Ask for something. secret: don't show what's typed. */
let typed = null; // when the answers are piped in instead of typed
function question(q, secret) {
  if (!process.stdin.isTTY) { if (!typed) typed = fs.readFileSync(0, 'utf8').split(/\r?\n/); return Promise.resolve(typed.shift() || ''); }
  return new Promise((resolve) => {
    const out = new (require('stream').Writable)({ write(d, e, cb) { if (!this.quiet) process.stdout.write(d, e); cb(); } });
    const rl = require('readline').createInterface({ input: process.stdin, output: out, terminal: !!process.stdin.isTTY });
    rl.question(`  ${q} `, (a) => { rl.close(); if (secret) console.log(''); resolve(a); });
    out.quiet = !!secret;
  });
}
async function account() {
  const { keys } = require('./accounts'), h = await ensure(), s = await ask('snapshot', {});
  const name = s.account ? s.account.name : (await question('Pick a name (like your first name, no spaces):')).trim().toLowerCase();
  if (s.account) say(`Setting a new password for ${bold(name)}. Other devices will have to sign in again.`);
  const a = await question('Pick a password (at least 8 characters):', true); if (a.length < 8) throw new Error('That\'s too short. Nothing was changed.');
  const b = await question('Type it again:', true); if (a !== b) throw new Error('Those weren\'t the same. Nothing was changed.');
  const salt = require('crypto').randomBytes(16).toString('hex'), k = keys(a, salt);
  await ask(h.state === 'new' ? 'signup' : 'password', { name, salt, auth: k.auth.toString('hex'), box: k.box.toString('hex'), device: 'The terminal' });
  say(green(s.account ? 'Password changed.' : `Hi ${name}! Your account is ready.`));
}
async function phone() {
  await ensure(); const s = await ask('snapshot', {});
  if (!s.account) { say('Make an account first:'); await account(); }
  await act('phone', { on: true });
  const { url, plain } = await act('qr'), { encode } = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'web', 'qr.js')).href), q = encode(url), n = q.size + 4, at = (x, y) => x >= 2 && y >= 2 && x < n - 2 && y < n - 2 && q.dark(x - 2, y - 2);
  say(); if (tty) for (let y = 0; y < n; y += 2) { let l = ''; for (let x = 0; x < n; x++) { const t = at(x, y), b = y + 1 < n && at(x, y + 1); l += `\x1b[38;2;${b ? '20;23;41' : '255;255;255'};48;2;${t ? '20;23;41' : '255;255;255'}m▄`; } say(`${l}\x1b[0m`); }
  say(); say('Point your phone\'s camera at that and tap the link (same Wi-Fi). It works once, for 5 minutes.'); say(`Or open ${bold(plain)} in any browser at home and sign in.`);
}

async function main(argv) {
  const [cmd, ...rest] = argv;
  switch (cmd) {
    case undefined: case 'open': return open();
    case 'serve': return serve();
    case '-v': case '--version': case 'version': console.log(`roombi ${VERSION}`); return undefined;
    case 'help': case '-h': case '--help': console.log(HELP); return undefined;
    case 'status': await ensure(); return status();
    case 'doctor': return doctor();
    case 'account': return account();
    case 'phone': return phone();
    case 'clean': if (rest.length) {
      await ensure(); const s = await ask('snapshot', {}), w = rest.join(' ').toLowerCase(), r = s.rooms.find((x) => x.name.toLowerCase() === w) || s.rooms.find((x) => x.name.toLowerCase().includes(w));
      if (!r) { say(s.rooms.length ? `You haven't drawn a room called "${rest.join(' ')}". You have: ${s.rooms.map((x) => x.name).join(', ')}` : 'Draw the room first: open roombi and press Rooms.'); process.exitCode = 1; return undefined; }
      await act('cleanRoom', { id: r.id }); const { run } = await ask('snapshot', {}); say(bold(run.ask || run.name)); (run.list || []).forEach((x) => say(`- ${x}`)); if (run.ask) say(`Ready? Type ${bold('roombi answer')}`); return undefined;
    } // falls through
    case 'stop': case 'home': case 'beep': await ensure(); await act(cmd); say({ clean: 'Off it goes.', stop: 'Stopped.', home: 'It\'s on its way home.', beep: 'Listen for the beep.' }[cmd]); return undefined;
    case 'dock': return main(['home']); case 'find': return main(['beep']);
    case 'pause': case 'resume': { await ensure(); const s = await ask('snapshot', {}); const r = s.robots.find((x) => x.id === s.picked); const go = r && r.now.doing === 'paused'; await act(go ? 'resume' : 'pause'); say(go ? 'Carrying on.' : 'Paused.'); return undefined; }
    case 'answer': await ensure(); await act('answer'); say('Carrying on.'); return undefined;
    case 'run': {
      await ensure(); const s = await ask('snapshot', {}), w = rest.join(' ').toLowerCase();
      const p = w && (s.programs.find((x) => x.name.toLowerCase() === w) || s.programs.find((x) => x.name.toLowerCase().includes(w)));
      if (!p) { say(w ? `There's no program called "${rest.join(' ')}". You have:` : 'Which one?'); s.programs.forEach((x) => say(`  ${bold(x.name)} ${dim(x.about)}`)); return undefined; }
      await act('runProgram', { id: p.id }); say(`Started ${bold(p.name)}.`); return undefined;
    }
    case 'on': case 'off': { const S = require('./service'); const okay = cmd === 'on' ? S.turnOn() : S.turnOff(); if (cmd === 'on') await ensure(); say(okay ? (cmd === 'on' ? 'roombi will start by itself when you sign in.' : 'roombi won\'t start by itself any more.') : red('This computer wouldn\'t let roombi change that.')); return undefined; }
    case 'restart': await quit(); await ensure(); say('Restarted.'); return undefined;
    case 'quit': await quit(); say('The background part is off. Timetables won\'t run until you open roombi again.'); return undefined;
case 'icon': { const r = require('./service').addIcon(); if (r.ok) say(process.platform === 'win32' ? 'roombi is in the Start menu and on your desktop. Press the Windows key and type: roombi' : 'roombi is with your other apps now.'); else { say(red('This computer wouldn\'t take the icon:')); process.exitCode = 1; } r.lines.forEach((l) => say(dim(l))); return undefined; }
    case 'update': process.exitCode = (await selfUpdate()) || 0; return undefined;
    case 'uninstall': {
      if (process.stdin.isTTY && !rest.includes('--yes')) {
        const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
        const a = await new Promise((r) => rl.question('  Remove roombi, your programs and your account from this computer? (yes/no) ', r)); rl.close();
        if (!/^y/i.test(a)) { say('Nothing was removed.'); return undefined; }
      }
      await quit(); const S = require('./service'); S.turnOff(); S.removeIcon();
      let launcher = ''; try { launcher = fs.readFileSync(path.join(home(), 'launcher'), 'utf8').trim(); } catch { /* not installed with the installer */ }
      if (launcher && path.basename(launcher) === 'roombi') fs.rmSync(launcher, { force: true });
      if (process.platform === 'win32') {
// the folder may hold the very Node.js that's running this, so something else has to finish the job
        const ps = "Start-Sleep 3; $b = Join-Path $env:ROOMBI_DIR 'bin'; $p = [Environment]::GetEnvironmentVariable('Path','User'); [Environment]::SetEnvironmentVariable('Path', (($p.Split(';') | Where-Object { $_ -and $_ -ne $b }) -join ';'), 'User'); for ($i = 0; ($i -lt 10) -and (Test-Path $env:ROOMBI_DIR); $i++) { Remove-Item -Recurse -Force $env:ROOMBI_DIR -ErrorAction SilentlyContinue; Start-Sleep 1 }";
        require('child_process').spawnSync('cmd.exe', ['/d', '/c', `start "" /b powershell.exe -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(ps, 'utf16le').toString('base64')}`], { env: { ...process.env, ROOMBI_DIR: home() }, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: require('os').tmpdir() });
      } else fs.rmSync(home(), { recursive: true, force: true });
      say('roombi is gone. Your Roomba still works with its own buttons and iRobot\'s app.'); return undefined;
    }
    default: say(`roombi doesn't know "${cmd}".`); console.log(HELP); process.exitCode = 1; return undefined;
  }
}

module.exports = { main, newer };
