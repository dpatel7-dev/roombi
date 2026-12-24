// Turning a sentence ("Clean everywhere for 30 minutes, then go home") into steps for the
// robot, and steps back into words.

import { h, icon, pick, clock, mins } from './ui.js';

export const STEP = {
  clean: { name: 'Clean', icon: 'broom', tone: 'teal', make: () => ({ type: 'clean', until: 'minutes', minutes: 20 }) },
  spot: { name: 'Clean one spot', icon: 'spot', tone: 'leaf', make: () => ({ type: 'spot' }) },
  home: { name: 'Go home', icon: 'home', tone: 'iris', make: () => ({ type: 'home' }) },
  charge: { name: 'Charge up', icon: 'charge', tone: 'sun', make: () => ({ type: 'charge', to: 90 }) },
  ask: { name: 'Wait for me', icon: 'ask', tone: 'coral', make: () => ({ type: 'ask', text: 'Ready to carry on?' }) },
  beep: { name: 'Beep', icon: 'bell', tone: 'berry', make: () => ({ type: 'beep', times: 2 }) },
  wait: { name: 'Wait a while', icon: 'wait', tone: 'slate', make: () => ({ type: 'wait', minutes: 10 }) },
  until: { name: 'Wait until a time', icon: 'clock', tone: 'slate', make: () => ({ type: 'until', time: '15:00' }) },
  set: { name: 'Change a setting', icon: 'set', tone: 'slate', needs: (f) => f.passes || f.power || f.edge, make: (f) => ({ type: 'set', key: f.passes ? 'passes' : f.power ? 'power' : 'edge', value: f.passes ? 'two' : f.power ? 'high' : 'on' }) },
  empty: { name: 'Empty into the dock', icon: 'empty', tone: 'iris', needs: (f) => f.empty, make: () => ({ type: 'empty' }) },
};
const MIN = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120];
const near = (list, v) => (list.includes(v) ? list : [...list, v].sort((a, b) => a - b));
export const RULE = {
  stuck: { q: 'If it gets stuck,', o: [['help', 'beep until I help it'], ['retry', 'let it try again first'], ['tell', 'just send me a message']] },
  low: { q: 'If the battery runs out,', o: [['finish', 'charge up and finish'], ['end', 'call it a day']] },
  bin: { q: 'If the bin fills up,', needs: (f) => f.binFull, o: [['home', 'go home and tell me'], ['ask', 'stop there and tell me'], ['ignore', 'keep going']] },
};
export const VALUES = { passes: ['How many times over', [['auto', 'as many as it thinks'], ['one', 'once'], ['two', 'twice']]], power: ['Suction', [['auto', 'more on carpet'], ['high', 'always strong'], ['low', 'gentle']]], edge: ['Clean along walls', [['on', 'yes'], ['off', 'no']]] };

/** One step as words you can change. */
export function stepWords(s, set, bot) {
  const rooms = (bot && bot.rooms) || [];
  switch (s.type) {
    case 'clean': return [rooms.length ? 'Clean ' : 'Clean everywhere ', rooms.length > 0 && pick((s.rooms && s.rooms[0]) || '', [['', 'everywhere'], ...rooms.map((r) => [r.id, r.name])], (v) => set({ ...s, rooms: v ? [v] : undefined, until: v ? 'done' : s.until }), { label: 'Where' }), ' ',
      pick(s.until === 'minutes' ? `m${s.minutes}` : s.until === 'battery' ? `b${s.battery}` : 'done', [['done', 'until it\'s done'], ...near(MIN, s.minutes || 20).map((m) => [`m${m}`, `for ${m} minutes`]), ...near([20, 30, 50], s.battery || 30).map((b) => [`b${b}`, `until the battery is at ${b}%`])], (v) => set(v === 'done' ? { ...s, until: 'done' } : v[0] === 'm' ? { ...s, until: 'minutes', minutes: +v.slice(1) } : { ...s, until: 'battery', battery: +v.slice(1) }), { label: 'How long', tone: 'teal' })];
    case 'spot': return 'Clean one small spot, right where it is';
    case 'home': return 'Go home to the dock';
    case 'charge': return ['Charge to ', pick(String(s.to), near([50, 60, 80, 90, 100], s.to).map((v) => [String(v), `${v}%`]), (v) => set({ ...s, to: +v }), { label: 'How full', tone: 'sun' })];
    case 'wait': return ['Wait ', pick(String(s.minutes), near([1, 5, 10, 20, 30, 60, 120, 240], s.minutes).map((v) => [String(v), mins(v)]), (v) => set({ ...s, minutes: +v }), { label: 'How long' })];
    case 'until': return ['Wait until ', h('input.time', { type: 'time', value: s.time, 'aria-label': 'Time', onchange: (e) => e.target.value && set({ ...s, time: e.target.value }) })];
    case 'ask': return ['Ask me ', h('input.say', { type: 'text', value: s.text, maxlength: 160, 'aria-label': 'What to ask', onchange: (e) => set({ ...s, text: e.target.value }) })];
    case 'beep': return ['Beep ', pick(String(s.times), [['1', 'once'], ['2', 'twice'], ['3', '3 times'], ['5', '5 times']], (v) => set({ ...s, times: +v }), { label: 'How often', tone: 'berry' })];
    case 'set': { const f = (bot && bot.features) || {}, ks = Object.keys(VALUES).filter((k) => f[k] || k === s.key); return [pick(s.key, ks.map((k) => [k, VALUES[k][0]]), (k) => set({ ...s, key: k, value: VALUES[k][1][0][0] }), { label: 'Setting' }), ': ', pick(s.value, VALUES[s.key][1], (v) => set({ ...s, value: v }), { label: 'To' })]; }
    case 'empty': return 'Empty the bin into the dock';
    default: return s.type;
  }
}
/** The same, as plain text. */
export const stepText = (s) => ({ clean: () => `Clean ${s.rooms ? 'a room ' : ''}${s.until === 'minutes' ? `for ${mins(s.minutes)}` : s.until === 'battery' ? `until the battery is at ${s.battery}%` : 'until it\'s done'}`, spot: () => 'Clean one spot', home: () => 'Go home', charge: () => `Charge to ${s.to}%`, wait: () => `Wait ${mins(s.minutes)}`, until: () => `Wait until ${clock(s.time)}`, ask: () => s.text, beep: () => 'Beep', set: () => `${VALUES[s.key][0]}: ${(VALUES[s.key][1].find(([v]) => v === s.value) || [])[1]}`, empty: () => 'Empty the bin' })[s.type]();

const weight = (s) => ({ clean: s.until === 'minutes' ? s.minutes : 45, charge: 24, wait: Math.min(40, s.minutes), spot: 10, until: 16 })[s.type] || 7;
/** A program drawn as a striped rug: one stripe for each step, wide ones take longer. */
export const rug = (p, at = -1, small) => h('div.rug', { class: small ? 'small' : '', role: 'img', 'aria-label': p.steps.map(stepText).join(', then ') }, p.steps.map((s, i) => h('i', { class: `${STEP[s.type].tone} ${i === at ? 'on' : i < at ? 'past' : ''}`, style: { 'flex-grow': String(weight(s)) } }, !small && icon(STEP[s.type].icon, 16))));

// ── the sentence on the front page ──
export const FIRST = { where: 'all', time: 'done', then: 'home', stuck: 'help', low: 'finish', bin: 'home', passes: 'auto', power: 'auto' };
export const QUICK = [
  ['Everything', 'broom', { where: 'all', time: 'done', then: 'home', low: 'finish' }],
  ['Quick, 15 min', 'clock', { where: 'all', time: 'm15', then: 'home', low: 'end' }],
  ['Crumbs right here', 'spot', { where: 'spot', then: 'stay' }],
  ['One room', 'home', { where: 'room', time: 'm25', then: 'call' }],
  ['Pet hair', 'heart', { where: 'all', time: 'm30', then: 'again', low: 'finish', stuck: 'help' }],
];
/** The drawn room this sentence is about, if it is about one. */
export const mine = (d, drawn) => (d.where.startsWith('my:') ? (drawn || []).find((r) => `my:${r.id}` === d.where) : null);
export function sentence(d, set, bot, drawn = []) {
  const f = bot.features, up = (k) => (v) => set({ ...d, [k]: v }), rooms = bot.rooms || [], my = mine(d, drawn);
  const where = [['all', 'everywhere'], ...drawn.map((r) => [`my:${r.id}`, r.name]), ['room', drawn.length ? 'a room I haven\'t drawn' : 'one room'], ['spot', 'one small spot'], ...rooms.map((r) => [r.id, r.name])];
  if (my) return h('div.sentence', null, h('p.big', null, 'Clean ', pick(d.where, where, (v) => set({ ...FIRST, where: v, time: v.startsWith('my:') ? 'auto' : v === 'room' ? 'm25' : 'done', then: v === 'room' ? 'call' : 'home' }), { label: 'Where', tone: 'leaf' }), ' ', pick(d.time, [['auto', `for as long as it needs (${mins(my.minutes)})`], ...MIN.map((m) => [`m${m}`, `for ${m} minutes`])], up('time'), { label: 'How long', tone: 'teal' }), my.dock ? ', then go home.' : ', then beep and call me.'), h('p.hint', null, my.dock ? 'It asks you to get the room ready first.' : 'It tells you when to carry it in.'));
  const long = [['done', 'until it\'s done'], ...MIN.map((m) => [`m${m}`, `for ${m} minutes`]), ['b50', 'until the battery is half empty']];
  return h('div.sentence', null,
    h('p.big', null, 'Clean ', pick(d.where, where, (v) => set(v.startsWith('my:') ? { ...FIRST, where: v, time: 'auto' } : { ...d, where: v, then: v === 'room' ? 'call' : d.then === 'call' ? 'home' : d.then, time: v === 'room' && d.time === 'done' ? 'm25' : rooms.some((r) => r.id === v) ? 'done' : d.time }), { label: 'Where', tone: 'leaf' }), ' ',
      d.where !== 'spot' && [pick(d.time, long, up('time'), { label: 'How long', tone: 'teal' }), ', '], 'then ', pick(d.then, d.where === 'room' ? [['call', 'beep and call me'], ['stay', 'stop there']] : [['home', 'go home'], ['again', 'charge and do it again'], ['stay', 'stop there']], up('then'), { label: 'And then', tone: 'iris' }), '.'),
    (f.passes || f.power) && h('p', null, f.passes && ['Go over it ', pick(d.passes, VALUES.passes[1], up('passes'), { label: 'How many times' }), '. '], f.power && ['Suction: ', pick(d.power, VALUES.power[1], up('power'), { label: 'Suction' }), '.']),
    Object.entries(RULE).filter(([, r]) => !r.needs || r.needs(f)).map(([k, r]) => h('p', null, r.q, ' ', pick(d[k], r.o, up(k), { label: r.q, tone: 'coral' }), '.')),
    d.where === 'room' && h('p.hint', null, bot.features.position ? 'You carry it in and shut the door. It asks you when it\'s time.' : `The ${bot.features.model.name.replace('Roomba ', '')} has no map, so you carry it into the room and shut the door. It tells you when.`));
}
export function toProgram(d, bot) {
  const f = bot.features, steps = [], room = (bot.rooms || []).find((r) => r.id === d.where);
  if (f.passes && d.passes !== 'auto') steps.push({ type: 'set', key: 'passes', value: d.passes });
  if (f.power && d.power !== 'auto') steps.push({ type: 'set', key: 'power', value: d.power });
  const clean = { type: 'clean', ...(d.time === 'done' ? { until: 'done' } : d.time[0] === 'm' ? { until: 'minutes', minutes: +d.time.slice(1) } : { until: 'battery', battery: +d.time.slice(1) }), ...(room ? { rooms: [room.id] } : {}) };
  let name = 'Everywhere';
  if (d.where === 'room') { name = 'One room'; steps.push({ type: 'ask', text: 'Carry the Roomba into the room and shut the door. Ready?' }, clean); if (d.then === 'call') steps.push({ type: 'beep', times: 3 }, { type: 'ask', text: 'That room is done. Put the Roomba back on its dock.' }); } else if (d.where === 'spot') { name = 'One spot'; if (bot.now.docked) steps.push({ type: 'ask', text: 'Put the Roomba right on the mess. Ready?' }); steps.push({ type: 'spot' }); if (d.then !== 'stay') steps.push({ type: 'home' }); } else { if (room) name = room.name; steps.push(clean); if (d.then !== 'stay') steps.push({ type: 'home' }); }
  if (d.then === 'again') steps.push({ type: 'charge', to: 90 }, d.where === 'spot' ? { type: 'spot' } : clean, { type: 'home' });
  return { name, steps, rules: { stuck: d.stuck, low: d.low, bin: d.bin }, repeat: 1, color: 'teal', about: '' };
}
