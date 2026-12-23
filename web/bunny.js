// Fluff the dust bunny. He lives under the sofa and has mixed feelings about Roombas.
// Every letter is one pixel; '.' is see-through. (src/bunny.js has the same picture.)

export const FLUFF = [
  '...oo.....oo....',
  '..offo...offo...',
  '..ofpo...opfo...',
  '..ofpo...opfo...',
  '..offo.o.offo...',
  '...offfofffo....',
  '.oofffffffffoo..',
  'offffffffffffffo',
  'offfKffffffKfffo',
  'offfKffffffKfffo',
  'offbbfffnfffbbfo',
  '.offffffffffffo.',
  'offfssfffffssffo',
  '.oo.oosssssoo.o.',
];
const swap = (rows) => FLUFF.map((r, i) => rows[i] ?? r);
export const POSES = {
  happy: FLUFF,
  blink: swap({ 8: 'offffffffffffffo', 9: 'offfKffffffKfffo' }),
  asleep: swap({ 0: '................', 1: '................', 2: '.oo........oo...', 3: 'offoo....ooffo..', 4: 'offppo.o.oppffo.', 8: 'offffffffffffffo', 9: 'offKKKffffKKKffo' }),
  scared: swap({ 0: '................', 1: '..oo.......oo...', 2: '.offo.....offo..', 8: 'offKKffffffKKffo', 9: 'offKKffffffKKffo', 10: 'offfffffnffffffo', 11: '.offfffKKfffffo.' }),
  worried: swap({ 7: 'offfKffffffKfffo', 8: 'offKffffffffKffo', 9: 'offfKffffffKfffo', 10: 'offbbffnnfffbbfo' }),
};
export const INK = { o: '#8d86ad', f: '#d9d4ea', s: '#b9b2d3', p: '#f2a3b3', b: '#f2a3b3', K: '#2b2740', n: '#e0607f' };

export function paint(canvas, pose = 'happy') {
  const rows = POSES[pose] || FLUFF;
  if (canvas.width !== 16) { canvas.width = 16; canvas.height = 14; }
  const g = canvas.getContext('2d'); g.clearRect(0, 0, 16, 14);
  rows.forEach((r, y) => { for (let x = 0; x < 16; x++) if (INK[r[x]]) { g.fillStyle = INK[r[x]]; g.fillRect(x, y, 1, 1); } });
  return canvas;
}
