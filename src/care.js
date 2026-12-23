'use strict';
// Looking after it. How often comes from iRobot's own care charts (clean the filter and
// brushes weekly, twice with pets; front wheel every 2 weeks; sensors, contacts and
// side brush monthly; new filter every 2 months, new wheel and brushes about yearly).
// A robot that isn't cleaning doesn't get dirty, so days only count if it has worked.

const DAY = 86400000;

const PARTS = [
  { id: 'bin', part: 'bin', name: 'Bin', jobs: 2, minutes: 1, steps: ['Press the bin button at the back and pull the bin straight out.', 'Tip the dirt into the trash.', 'Push the bin back in until it clicks.'] },
  { id: 'filter', part: 'filter', name: 'Filter', days: 7, minutes: 2, replaceDays: 60, steps: ['Pull the bin out. The filter is the flat piece on the side of it.', 'Take the filter out and tap it on the trash can until no more dust falls.', 'Don\'t wash it: water ruins it.', 'Put the filter back, then the bin.'] },
  { id: 'brushes', part: 'brushes', name: 'Big brushes', days: 7, minutes: 5, replaceDays: 270, steps: ['Turn the robot upside down on something soft.', 'Lift the two tabs on the brush frame and open it.', 'Pull both brushes out and take off their end caps.', 'Pull or cut away the hair, and clear the holes the caps sit in.', 'Put the brushes back. Each end only fits one way.'] },
  { id: 'caster', part: 'caster', name: 'Front wheel', days: 14, minutes: 2, replaceDays: 365, steps: ['Turn the robot upside down.', 'Pull the small front wheel straight out.', 'Push out its axle and clean off the hair. Wipe the hole it sits in.', 'Push it back in until it clicks. It should spin freely.'] },
  { id: 'side', part: 'sideBrush', name: 'Side brush', days: 30, minutes: 3, steps: ['Turn the robot upside down.', 'Undo the one screw in the middle of the spinning side brush.', 'Lift it off, clean off the hair, and screw it back on.'] },
  { id: 'sensors', part: 'cliff', name: 'Drop sensors', days: 30, minutes: 1, steps: ['Turn the robot upside down.', 'Wipe the small dark windows along the front edge with a dry cloth. No sprays.', 'If they\'re dirty, the robot thinks every floor is a staircase.'] },
  { id: 'contacts', part: 'contacts', name: 'Charging strips', days: 30, minutes: 1, steps: ['Unplug the dock.', 'Wipe the two metal strips on the dock and the two under the robot with a barely damp cloth.', 'Dry them, then plug the dock back in.'] },
];

/**
 * notes: { bin: { at, jobs }, ..., pets: false, since }   jobs: cleans finished in total (roombi's own count)
 * → [{ id, name, part, steps, due: 'now' | 'soon' | 'ok', why, last, replace }]
 */
function look(notes, { jobs = 0, lastJob = 0, now = Date.now() } = {}) {
  const since = notes.since || now;
  return PARTS.map((p) => {
    const n = notes[p.id] || { at: since, jobs: notes.jobs0 || 0 };
    const every = notes.pets && ['filter', 'brushes'].includes(p.id) ? p.days / 2 : p.days;
    const worked = lastJob > n.at;
    let used;
    if (p.jobs) used = (jobs - n.jobs) / (notes.pets ? 1 : p.jobs);
    else used = worked ? (now - n.at) / (every * DAY) : 0;
    const due = used >= 1 ? 'now' : used >= 0.75 ? 'soon' : 'ok';
    const newAt = n.newAt || since;
    const replace = p.replaceDays ? Math.max(0, Math.round((newAt + p.replaceDays * DAY - now) / DAY)) : null;
    return { id: p.id, name: p.name, part: p.part, steps: p.steps, minutes: p.minutes, due, used: Math.max(0, Math.min(1, used)), last: notes[p.id] ? n.at : null, every: p.jobs ? null : Math.round(every * 10) / 10, replaceIn: replace };
  });
}

module.exports = { PARTS, look };
