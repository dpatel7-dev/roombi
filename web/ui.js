// Small building blocks: h() makes an element, morph() updates the page without
// disturbing what you're typing, icon() draws a line icon.

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) (el._on = el._on || {})[k.slice(2)] = v;
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'value') value = v;
    else if (k === 'checked') { el.checked = true; el.setAttribute('checked', ''); }
    else if (k === 'style' && typeof v === 'object') for (const [a, b] of Object.entries(v)) el.style.setProperty(a, b);
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  if (value !== undefined) { el.value = value; el._value = String(value); }
  return el;
}
function add(el, kids) { for (const k of kids) { if (k === null || k === undefined || k === false || k === '') continue; if (Array.isArray(k)) add(el, k); else el.append(k.nodeType ? k : document.createTextNode(k)); } }

// clicks and typing are heard once, at the top, and passed to whoever they're for
for (const type of ['click', 'input', 'change', 'keydown', 'submit', 'dragstart', 'dragover', 'drop', 'dragend', 'toggle', 'pointerover', 'focusin']) document.addEventListener(type, (e) => { for (let n = e.target; n && n !== document; n = n.parentNode) if (n._on && n._on[type]) { if (type === 'click' && n.disabled) return; n._on[type](e, n); if (e.cancelBubble) return; } }, type === 'toggle');

/** Make `old` look like `next`, changing as little as possible. */
export function morph(old, next) {
  if (old.nodeType !== next.nodeType || old.nodeName !== next.nodeName || (old.dataset && old.dataset.key !== next.dataset.key)) { old.replaceWith(next); return; }
  if (old.nodeType === 3) { if (old.data !== next.data) old.data = next.data; return; }
  old._on = next._on;
  if (old.dataset.keep !== undefined && next.dataset.keep !== undefined) return;
  for (const a of [...old.attributes]) if (!next.hasAttribute(a.name) && !(a.name === 'open' && old.nodeName === 'DETAILS')) old.removeAttribute(a.name);
  for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
  const busy = document.activeElement === old;
  if (!(busy && old.nodeName === 'SELECT')) kids(old, next);
  if (old.nodeName === 'INPUT' && (old.type === 'checkbox' || old.type === 'radio')) old.checked = next.checked;
  else if (next._value !== undefined && (!busy || old._value !== next._value) && !(busy && old.nodeName !== 'SELECT')) { if (old.value !== next._value) old.value = next._value; }
  old._value = next._value;
}
function kids(old, next) {
  const a = [...old.childNodes], b = [...next.childNodes];
  const keyed = new Map(); for (const n of a) if (n.dataset && n.dataset.key) keyed.set(n.dataset.key, n);
  let at = 0;
  for (const n of b) {
    let o = old.childNodes[at]; const key = n.dataset && n.dataset.key;
    if (key && keyed.has(key) && keyed.get(key) !== o) { const m = keyed.get(key); old.insertBefore(m, o || null); o = m; } else if (key && !keyed.has(key)) { old.insertBefore(n, o || null); at++; continue; }
    if (o) morph(o, n); else old.append(n);
    at++;
  }
  while (old.childNodes.length > b.length) old.lastChild.remove();
}

const I = {
  plan: 'M4 5h16v14H4zM4 12.5h6.5M10.5 5v3.5M14 19v-6.5h6', turn: 'M18.5 9A7 7 0 1 0 19 13M19 4.5V9h-4.5',
  play: 'M8 5.5v13l10.5-6.5z', pause: 'M8.5 5.5v13M15.5 5.5v13', stop: 'M7 7h10v10H7z', home: 'M4 11.5 12 5l8 6.5M6.5 10v9h11v-9', bell: 'M7 10a5 5 0 0 1 10 0c0 5 2 6 2 6H5s2-1 2-6M10 19.5a2 2 0 0 0 4 0',
  spot: 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12 3v4M12 17v4M3 12h4M17 12h4', broom: 'M19 4l-7.5 8M9 11l5 4.5-1.5 4.5H4.5L6 14z', rug: 'M5 6h14v12H5zM9 6v12M12.5 6v12M16 6v12M3 8v0M3 12v0M3 16v0M21 8v0M21 12v0M21 16v0', clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 7.5V12l3 2', heart: 'M12 19.5S4.5 15 4.5 9.6A4 4 0 0 1 12 7.8a4 4 0 0 1 7.5 1.8C19.5 15 12 19.5 12 19.5z', list: 'M5 19V11M10 19V6M15 19v-6M20 19V9', gear: 'M5 7h8M17 7h2M5 12h2M11 12h8M5 17h6M15 17h4M15 5v4M9 10v4M13 15v4',
  charge: 'M13 3 6 13.5h5L10.5 21 18 10.5h-5z', wait: 'M7 4h10M7 20h10M8 4c0 5 8 6 8 16M16 4c0 5-8 6-8 16', ask: 'M5 5h14v10h-7l-4 4v-4H5zM9 9h6M9 11.5h4', set: 'M5 8h14M5 16h14M9 6v4M15 14v4', empty: 'M7 8h10l-1 12H8zM5 8h14M10 5h4', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', up: 'M6 14.5 12 9l6 5.5', down: 'M6 9.5 12 15l6-5.5', check: 'M5 12.5 10 17.5 19 7', back: 'M14.5 6 9 12l5.5 6', phone: 'M8 3.5h8v17H8zM11 17.5h2', trash: 'M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13', wifi: 'M4 10a12 12 0 0 1 16 0M7 13.5a7.5 7.5 0 0 1 10 0M10 17a3 3 0 0 1 4 0', drag: 'M9 6v0M15 6v0M9 12v0M15 12v0M9 18v0M15 18v0', bot: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
};
export function icon(name, size = 22) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', `i i-${name}`);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', I[name] || ''); s.append(p); return s;
}

export const btn = (label, onclick, o = {}) => h(`button.btn${o.kind ? `.${o.kind}` : ''}`, { type: 'button', onclick, disabled: o.disabled, title: o.title, 'aria-label': o.aria }, o.icon && icon(o.icon, o.size || 20), label);
/** A word in a sentence that you can change. */
export const pick = (value, options, onchange, o = {}) => h('span.pick', { class: o.tone || '' }, h('select', { value, 'aria-label': o.label, onchange: (e) => onchange(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
export const toggle = (label, on, onchange, o = {}) => h('label.toggle', null, h('span', null, label, o.note && h('small', null, o.note)), h('input', { type: 'checkbox', role: 'switch', checked: on, disabled: o.disabled, onchange: (e) => onchange(e.target.checked, e) }), h('i'));
export const field = (label, props, note) => h('label.field', null, h('span', null, label), h('input', { autocomplete: 'off', spellcheck: 'false', ...props }), note && h('small', null, note));

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const clock = (hm) => { const [a, b] = hm.split(':').map(Number); return new Date(2000, 0, 1, a, b).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
export const when = (t) => { const d = new Date(t), n = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(d) - day(n)) / 86400000); const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return k === 0 ? `today at ${time}` : k === -1 ? `yesterday at ${time}` : k === 1 ? `tomorrow at ${time}` : k > 1 && k < 7 ? `${DAYS[d.getDay()]} at ${time}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`; };
export const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 2 ? 'just now' : m < 60 ? `${m} minutes ago` : m < 1440 ? `${Math.round(m / 60)} hours ago`.replace(/^1 hours/, '1 hour') : `${Math.round(m / 1440)} days ago`.replace(/^1 days/, '1 day'); };
export const mins = (m) => (m >= 90 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${Math.round(m % 60)} min` : ''}` : `${Math.round(m)} min`);
