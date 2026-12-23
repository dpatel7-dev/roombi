'use strict';
// Fluff the dust bunny. He lives under the sofa and has mixed feelings about Roombas.
// Every letter is one pixel; '.' is see-through. (web/bunny.js has the same picture.)

const FLUFF = [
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
const INK = { o: '#8d86ad', f: '#d9d4ea', s: '#b9b2d3', p: '#f2a3b3', b: '#f2a3b3', K: '#2b2740', n: '#e0607f' };

/** Fluff for the terminal: two pixels per letter, top and bottom halves. */
function draw(color = process.stdout.isTTY && !process.env.NO_COLOR) {
  if (!color) return [];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(';');
  const out = [];
  for (let y = 0; y < FLUFF.length; y += 2) {
    let line = '';
    for (let x = 0; x < 16; x++) {
      const t = INK[FLUFF[y][x]], b = INK[(FLUFF[y + 1] || '')[x]];
      line += t && b ? `\x1b[38;2;${rgb(t)};48;2;${rgb(b)}m▀\x1b[0m` : t ? `\x1b[38;2;${rgb(t)}m▀\x1b[0m` : b ? `\x1b[38;2;${rgb(b)}m▄\x1b[0m` : ' ';
    }
    out.push(line);
  }
  return out;
}

module.exports = { FLUFF, INK, draw };
