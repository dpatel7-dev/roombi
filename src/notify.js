'use strict';
// A little message in the corner of the screen, with what each system already has.

const { spawn, spawnSync } = require('child_process');

// (not detached: PowerShell with no console at all quits without showing anything)
function run(cmd, args, env) {
  try { const c = spawn(cmd, args, { stdio: 'ignore', windowsHide: true, env: { ...process.env, ...env } }); c.on('error', () => {}); c.unref(); return true; } catch { return false; }
}

// The words travel as environment variables, never as part of the script, so a
// robot named something strange can't turn into a command.
const WIN = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing
$n = New-Object System.Windows.Forms.NotifyIcon
$n.Icon = [System.Drawing.SystemIcons]::Information
$n.Visible = $true
$n.ShowBalloonTip(8000, $env:ROOMBI_TITLE, $env:ROOMBI_TEXT, 'None')
Start-Sleep -Seconds 9
$n.Dispose()
if ($env:ROOMBI_SHOWN) { Set-Content -Path $env:ROOMBI_SHOWN -Value $env:ROOMBI_TITLE }`;

function notify(title, text) {
  if (process.env.ROOMBI_QUIET === '1') return false;
  title = String(title).slice(0, 60); text = String(text || ' ').slice(0, 200) || ' ';
  if (process.platform === 'win32') return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(WIN, 'utf16le').toString('base64')], { ROOMBI_TITLE: title, ROOMBI_TEXT: text });
  if (process.platform === 'darwin') return run('osascript', ['-e', 'on run a', '-e', 'display notification (item 2 of a) with title (item 1 of a)', '-e', 'end run', '--', title, text]);
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY && !process.env.DBUS_SESSION_BUS_ADDRESS) return false;
  return spawnSync('sh', ['-c', 'command -v notify-send'], { stdio: 'ignore' }).status === 0 && run('notify-send', ['-a', 'roombi', '--', title, text]);
}

module.exports = { notify, WIN };
