'use strict';
// What kind of computer is this? A Roomba only answers computers on your own Wi-Fi, so
// roombi can't work from inside "Linux on Windows", a computer in a data center, and so on.
// Better to say so than to look forever.

const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');

const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** What the computer says it's made of ("Google Compute Engine", "VirtualBox", ...). */
function hardware() {
  if (process.platform === 'linux') return ['product_name', 'sys_vendor', 'board_vendor'].map((f) => read(`/sys/class/dmi/id/${f}`)).join(' | ');
  if (process.platform === 'win32') {
    try { return spawnSync('reg', ['query', 'HKLM\\HARDWARE\\DESCRIPTION\\System\\BIOS'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).stdout.split(/\r?\n/).filter((l) => /SystemProductName|SystemManufacturer|BIOSVendor/.test(l)).map((l) => l.split('REG_SZ')[1] || '').join(' | '); } catch { return ''; }
  }
  return '';
}

function sort({ platform, version = '', hw = '', cros = false, box = false }) {
  if (platform === 'linux' && /microsoft|wsl/i.test(version)) return { kind: 'wsl' };
  if (cros) return { kind: 'chromebook' };
  const cloud = [[/Google Compute Engine/i, 'Google Cloud'], [/Amazon EC2|\bamazon\b/i, 'Amazon\'s cloud'], [/DigitalOcean/i, 'DigitalOcean'], [/Hetzner/i, 'Hetzner'], [/Linode|Akamai/i, 'Linode'], [/Vultr/i, 'Vultr'], [/OracleCloud/i, 'Oracle Cloud']].find(([re]) => re.test(hw));
  if (cloud) return { kind: 'cloud', name: cloud[1] };
  if (box) return { kind: 'container' };
  const vm = [[/VirtualBox|innotek/i, 'VirtualBox'], [/VMware/i, 'VMware'], [/Parallels/i, 'Parallels'], [/QEMU|KVM/i, 'a virtual machine'], [/Microsoft.*Virtual Machine|Virtual Machine.*Microsoft/i, 'a virtual machine']].find(([re]) => re.test(hw));
  if (vm) return { kind: 'vm', name: vm[1] };
  return { kind: 'home' };
}

let known = null;
function place() {
  if (!known) known = sort({ platform: process.platform, version: process.platform === 'linux' ? `${os.release()} ${read('/proc/version')}` : '', hw: hardware(), cros: fs.existsSync('/dev/.cros_milestone') || fs.existsSync('/opt/google/cros-containers'), box: fs.existsSync('/.dockerenv') });
  return known;
}

module.exports = { place, sort };
