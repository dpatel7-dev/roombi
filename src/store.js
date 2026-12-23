'use strict';
// roombi's memory: a few small files in ~/.roombi, readable only by you.

const fs = require('fs');
const os = require('os');
const path = require('path');

const home = () => process.env.ROOMBI_HOME || path.join(os.homedir(), '.roombi');

class Store {
  constructor(dir = home()) { this.dir = dir; fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); this.docs = new Map(); }
  file(name) { return path.join(this.dir, `${name}.json`); }
  get(name, fallback) {
    if (this.docs.has(name)) return this.docs.get(name);
    let v = fallback;
    for (const f of [this.file(name), this.file(name) + '.bak']) {
      try { v = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch { /* missing or cut short: try the backup */ }
    }
    this.docs.set(name, v);
    return v;
  }
  /** Written to the side first, then swapped in, so a power cut can't leave half a file. */
  set(name, value) {
    this.docs.set(name, value);
    const f = this.file(name), tmp = `${f}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
    try { fs.copyFileSync(f, f + '.bak'); fs.chmodSync(f + '.bak', 0o600); } catch { /* first time */ }
    fs.renameSync(tmp, f);
    return value;
  }
}

module.exports = { Store, home };
