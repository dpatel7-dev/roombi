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
  const icons = path.join(__dirname, '..', 'web');
  if (WIN) {
    const ps = '$s = New-Object -ComObject WScript.Shell\nforeach ($d in @([Environment]::GetFolderPath(\'Programs\'), [Environment]::GetFolderPath(\'Desktop\'))) { if (-not $d) { continue }; $l = $s.CreateShortcut((Join-Path $d \'roombi.lnk\')); $l.TargetPath = $env:ROOMBI_T; $l.Arguments = $env:ROOMBI_A; $l.IconLocation = $env:ROOMBI_I; $l.WorkingDirectory = $env:ROOMBI_W; $l.WindowStyle = 7; $l.Description = \'Your Roomba\'; $l.Save() }';
    try { return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { stdio: 'ignore', windowsHide: true, timeout: 60000, env: { ...process.env, ROOMBI_T: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'conhost.exe'), ROOMBI_A: `--headless "${process.execPath}" "${ENTRY}" open`, ROOMBI_I: path.join(icons, 'roombi.ico'), ROOMBI_W: home() } }).status === 0; } catch { return false; }
  }
  if (MAC) return false;
  fs.mkdirSync(path.dirname(menu()), { recursive: true });
  fs.writeFileSync(menu(), `[Desktop Entry]\nType=Application\nName=roombi\nComment=Control your Roomba\nExec=${q(process.execPath)} ${q(ENTRY)} open\nIcon=${path.join(icons, 'icon-256.png')}\nCategories=Utility;\nTerminal=false\n`);
  return true;
}
function removeIcon() {
  if (WIN) { ok('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "foreach ($d in 'Programs','Desktop') { Remove-Item -ErrorAction SilentlyContinue (Join-Path ([Environment]::GetFolderPath($d)) 'roombi.lnk') }"]); return; }
  fs.rmSync(menu(), { force: true });
}

module.exports = { launch, isOn, turnOn, turnOff, addIcon, removeIcon, ENTRY };
