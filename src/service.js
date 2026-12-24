'use strict';
// Keeping roombi running in the background, so timetables work and your phone can
// reach it. No administrator needed anywhere: it only ever starts for you.
//
//   Windows   the Run key in your own part of the registry (starts when you sign in)
//   Linux     a systemd user service, or an autostart entry if there's no systemd
//   Mac       a LaunchAgent

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { home } = require('./store');

const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const ENTRY = path.join(__dirname, '..', 'bin', 'roombi.js');
const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const unit = () => path.join(os.homedir(), '.config', 'systemd', 'user', 'roombi.service');
const auto = () => path.join(os.homedir(), '.config', 'autostart', 'roombi.desktop');
const plist = () => path.join(os.homedir(), 'Library', 'LaunchAgents', 'dev.dpatel.roombi.plist');
const menu = () => path.join(os.homedir(), '.local', 'share', 'applications', 'roombi.desktop');
const ok = (cmd, args) => { try { return spawnSync(cmd, args, { stdio: 'ignore', windowsHide: true, timeout: 15000 }).status === 0; } catch { return false; } };
const systemd = () => ok('systemctl', ['--user', 'show-environment']);
const q = (s) => `"${String(s).replace(/(["\\$`])/g, '\\$1')}"`;

const winLine = () => `conhost.exe --headless "${process.execPath}" "${ENTRY}" serve`;

/** Start it now, in the background, on its own. */
function launch() {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const file = path.join(home(), 'roombi.log');
  try { if (fs.statSync(file).size > 1e6) fs.truncateSync(file); } catch { /* no log yet */ }
  const log = fs.openSync(file, 'a');
  const c = spawn(process.execPath, [ENTRY, 'serve'], { detached: true, stdio: ['ignore', log, log], windowsHide: true, cwd: home() });
  c.on('error', () => {}); c.unref(); fs.closeSync(log);
}

function isOn() {
  if (WIN) return ok('reg', ['query', RUN, '/v', 'roombi']);
  if (MAC) return fs.existsSync(plist());
  return fs.existsSync(unit()) || fs.existsSync(auto());
}

function turnOn() {
  if (WIN) return ok('reg', ['add', RUN, '/v', 'roombi', '/t', 'REG_SZ', '/d', winLine(), '/f']);
  if (MAC) {
    fs.mkdirSync(path.dirname(plist()), { recursive: true });
    const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    fs.writeFileSync(plist(), `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>dev.dpatel.roombi</string><key>ProgramArguments</key><array><string>${x(process.execPath)}</string><string>${x(ENTRY)}</string><string>serve</string></array><key>RunAtLoad</key><true/></dict></plist>\n`);
    return true;
  }
  if (systemd()) {
    fs.mkdirSync(path.dirname(unit()), { recursive: true });
    fs.writeFileSync(unit(), `[Unit]\nDescription=roombi, your Roomba's helper\n\n[Service]\nExecStart=${q(process.execPath)} ${q(ENTRY)} serve\nRestart=on-failure\nRestartSec=5\nKillMode=process\n\n[Install]\nWantedBy=default.target\n`);
    ok('systemctl', ['--user', 'daemon-reload']);
    return ok('systemctl', ['--user', 'enable', 'roombi']);
  }
  fs.mkdirSync(path.dirname(auto()), { recursive: true });
  fs.writeFileSync(auto(), `[Desktop Entry]\nType=Application\nName=roombi (background)\nExec=${q(process.execPath)} ${q(ENTRY)} serve\nNoDisplay=true\nX-GNOME-Autostart-enabled=true\n`);
  return true;
}

function turnOff() {
  if (WIN) return !isOn() || ok('reg', ['delete', RUN, '/v', 'roombi', '/f']);
  if (MAC) { fs.rmSync(plist(), { force: true }); return true; }
  if (fs.existsSync(unit())) { ok('systemctl', ['--user', 'disable', 'roombi']); fs.rmSync(unit(), { force: true }); ok('systemctl', ['--user', 'daemon-reload']); }
  fs.rmSync(auto(), { force: true });
  return true;
}

/** Put roombi with your other apps: the Start menu and desktop on Windows, the app list on Linux. */
function addIcon() {
  if (WIN) {
    let r; try { r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'icon.ps1'), '-Root', home()], { encoding: 'utf8', windowsHide: true, timeout: 60000 }); } catch (e) { return { ok: false, lines: [e.message] }; }
    const lines = `${r.stdout || ''}\n${r.stderr || ''}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return { ok: r.status === 0, lines: lines.length ? lines : ['PowerShell didn\'t run'] };
  }
  if (MAC) return { ok: false, lines: ['Macs open it from the terminal: roombi'] };
  fs.mkdirSync(path.dirname(menu()), { recursive: true });
  fs.writeFileSync(menu(), `[Desktop Entry]\nType=Application\nName=roombi\nComment=Control your Roomba\nExec=${q(process.execPath)} ${q(ENTRY)} open\nIcon=${path.join(__dirname, '..', 'web', 'icon-256.png')}\nCategories=Utility;\nKeywords=roomba;vacuum;robot;\nTerminal=false\nStartupNotify=false\n`);
  for (const [c, a] of [['update-desktop-database', [path.dirname(menu())]], ['kbuildsycoca6', []], ['kbuildsycoca5', []]]) ok(c, a); // some desktops only look when told to
  return { ok: true, lines: [`ok ${menu()}`] };
}
function removeIcon() {
  if (WIN) { ok('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "foreach ($d in 'Programs','Desktop') { foreach ($x in 'lnk','url') { Remove-Item -ErrorAction SilentlyContinue (Join-Path ([Environment]::GetFolderPath($d)) ('roombi.' + $x)) } }"]); return; }
  fs.rmSync(menu(), { force: true });
}

/** Is there an icon in the app list? (null: can't tell on this kind of computer) */
function hasIcon() {
  if (WIN) { const d = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'); return ['lnk', 'url'].some((x) => fs.existsSync(path.join(d, `roombi.${x}`))); }
  return MAC ? null : fs.existsSync(menu());
}

module.exports = { hasIcon, launch, isOn, turnOn, turnOff, addIcon, removeIcon, ENTRY };
