'use strict';
// Which Roomba is it, and what can it do? The robot lists its own abilities
// ("cap"), so this works for models that aren't named here too.

const SERIES = [
  [/^R6/i, '600 series', 'wander'], [/^R8/i, '800 series', 'wander'], [/^R9/i, '900 series', 'map'], [/^E/i, 'e series', 'wander'],
  [/^I[1-5]/i, 'i series', 'map'], [/^I/i, 'i series', 'map'], [/^J/i, 'j series', 'map'], [/^S/i, 's series', 'map'], [/^C/i, 'Combo', 'map'], [/^M6/i, 'Braava jet', 'map'],
];

/** 'R675020' → { name: 'Roomba 675', series: '600 series', number: '675' } */
function model(sku) {
  sku = String(sku || '');
  const hit = SERIES.find(([re]) => re.test(sku));
  const num = (/^R(\d{3})/i.exec(sku) || [])[1] || (/^([A-Z]\d)/i.exec(sku) || [])[1] || '';
  const mop = /^M/i.test(sku);
  return { sku, number: num.toLowerCase(), name: num ? `${mop ? 'Braava' : 'Roomba'} ${num.toLowerCase()}` : 'Roomba', series: hit ? hit[1] : '', moves: hit ? hit[2] : 'wander', buttons: /^R6|^E/i.test(sku) ? 'two' : 'home' };
}

/** What this robot can do, from what it says about itself. */
function features(st, sku) {
  const cap = st.cap || {};
  const on = (k) => Number(cap[k] || 0) > 0;
  return {
    position: on('pose') || !!st.pose,
    power: on('carpetBoost'),
    passes: on('multiPass'),
    edge: on('edge') || (st.openOnly !== undefined && on('pose')),
    binFull: on('binFullDetect'),
    binPause: st.binPause !== undefined && on('binFullDetect'),
    rooms: on('pmaps') || Array.isArray(st.pmaps),
    empty: st.evacAllowed === true,
    eco: on('eco') && st.ecoCharge !== undefined,
    childLock: st.childLock !== undefined || st.chldLock !== undefined,
    week: st.cleanSchedule ? 'days' : Array.isArray(st.cleanSchedule2) ? 'list' : null,
    model: model(sku || st.sku),
  };
}

module.exports = { model, features };
