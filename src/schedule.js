'use strict';
// Programs that start by themselves. (The simple timetable inside the robot is separate:
// that one works even with this computer off. See Robot.setWeek.)

const crypto = require('crypto');
const LATE = 15; // minutes: if the computer was asleep at the right moment, starting a little late is fine

function tidy(s) {
  const days = [...new Set((Array.isArray(s.days) ? s.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  if (!days.length) throw new Error('Pick at least one day.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time || '')) throw new Error('Pick a time.');
  return { id: /^[a-f0-9]{12}$/.test(s.id || '') ? s.id : crypto.randomBytes(6).toString('hex'), program: String(s.program || ''), robot: String(s.robot || ''), days, time: s.time, on: s.on !== false };
}

/** Which ones should start now? `done` remembers the day each one last ran. */
function due(list, done, now = new Date()) {
  const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  const mins = now.getHours() * 60 + now.getMinutes();
  return list.filter((s) => {
    if (!s.on || !s.days.includes(now.getDay()) || done[s.id] === `${day} ${s.time}`) return false;
    const [h, m] = s.time.split(':').map(Number);
    const late = mins - (h * 60 + m);
    return late >= 0 && late <= LATE;
  }).map((s) => ({ ...s, mark: `${day} ${s.time}` }));
}

/** The next time anything starts: { at: Date, schedule } or null */
function next(list, now = new Date()) {
  let best = null;
  for (const s of list) {
    if (!s.on) continue;
    const [h, m] = s.time.split(':').map(Number);
    for (let i = 0; i < 8; i++) {
      const at = new Date(now); at.setDate(at.getDate() + i); at.setHours(h, m, 0, 0);
      if (at > now && s.days.includes(at.getDay())) { if (!best || at < best.at) best = { at, schedule: s }; break; }
    }
  }
  return best;
}

module.exports = { tidy, due, next, LATE };
