import { checkShift } from './rules.js';
/* ---------- Tiny element builder ---------- */

export function h(tag, props, ...kids) {
  if (props === null || props === undefined || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) {
    kids.unshift(props);
    props = {};
  }
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
    } else if (k === 'html') el.innerHTML = v;
    else if (['value', 'checked', 'disabled', 'selected', 'indeterminate'].includes(k)) el[k] = v;
    else if (k === 'ref') v(el);
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false || kid === true) continue;
    if (Array.isArray(kid)) append(el, kid);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);

// Change what's inside an element and let its height glide to the new size instead of jumping.
export function morph(el, change) {
  const from = el.offsetHeight;
  change();
  const to = el.offsetHeight;
  if ((!from && !to) || Math.abs(from - to) < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.getAnimations?.().forEach((a) => { if (a.id === 'morph') a.cancel(); });
  const a = el.animate([{ height: `${from}px`, overflow: 'hidden' }, { height: `${to}px`, overflow: 'hidden' }],
    { duration: 320, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  a.id = 'morph';
}

/* ---------- Icons ---------- */

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="3.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-6 6.5-6s5.9 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3c2 .8 3.2 2.9 3.5 5.7"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
  settings: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3 14.5 21l-4.5-7-7-4.5L21 3z"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>',
  wand: '<path d="m4 20 11-11"/><path d="m13 7 2-2 4 4-2 2"/><path d="M19 3v2M18 4h2M8 3v2M7 4h2M20 13v2M19 14h2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.8L12 3z"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>',
  clip: '<path d="M9 4H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2" width="6" height="4" rx="1.2"/><path d="M9 12h6M9 16h4"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m14 6 4 4"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  share: '<path d="M12 3v13M8 7l4-4 4 4"/><path d="M7 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/>',
  addbox: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.7-4 4-6.5 8-6.5s7.3 2.5 8 6.5"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M2.5 10h19M6.5 15h4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="3"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  store: '<path d="M4 10v10h16V10"/><path d="M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M10 20v-5h4v5"/>',
  swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
  sparkle: '<path d="M12 3c.5 4.5 2 6 6.5 6.5-4.5.5-6 2-6.5 6.5-.5-4.5-2-6-6.5-6.5C10 9 11.5 7.5 12 3z"/><path d="M19 15c.2 1.7.8 2.3 2.5 2.5-1.7.2-2.3.8-2.5 2.5-.2-1.7-.8-2.3-2.5-2.5 1.7-.2 2.3-.8 2.5-2.5z"/>',
  coffee: '<path d="M4 9h13v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  phone: '<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M11 18h2"/>',
  wave: '<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V11M10 10V4a1.5 1.5 0 0 1 3 0v6M13 10V5a1.5 1.5 0 0 1 3 0v6M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a7 7 0 0 1-5.6-2.8L3.5 15a1.6 1.6 0 0 1 2.5-2l1 1.3V8.5a1.5 1.5 0 0 1 3 0"/>',
};

export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="${cls}">${ICONS[name] || ''}</svg>`;
  return span.firstChild;
}

/* ---------- Colors ---------- */

export const COLOR_NAMES = ['red', 'coral', 'orange', 'sun', 'lemon', 'lime', 'leaf', 'mint', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'lavender', 'purple', 'rose', 'brown', 'slate'];
// Order used when the app picks a color for you, so neighbors look different.
export const AUTO_COLORS = ['teal', 'coral', 'blue', 'sun', 'lavender', 'leaf', 'rose', 'orange', 'cyan', 'purple', 'lime', 'red', 'indigo', 'mint', 'brown', 'sky', 'lemon', 'slate'];
export const cvar = (c) => `var(--c-${COLOR_NAMES.includes(c) ? c : 'teal'})`;

export function colorPicker(value, onChange) {
  const wrap = h('div.colors', { role: 'radiogroup', 'aria-label': 'Color' });
  const draw = () => {
    wrap.replaceChildren(...COLOR_NAMES.map((c) => h('button', {
      type: 'button', class: c === value ? 'on' : '', style: { '--c': cvar(c) }, 'aria-label': c, 'aria-checked': String(c === value), role: 'radio',
      onclick: () => { value = c; onChange(c); draw(); },
    })));
  };
  draw();
  return wrap;
}

/* ---------- API ---------- */

// Identifies this open copy of the app, so it can skip live updates about its own changes.
export const CLIENT_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'x-app': '1', 'x-client': CLIENT_ID, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Can’t reach the server right now. Check your connection and try again.');
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.status = res.status;
    if (res.status === 402) window.dispatchEvent(new Event('app:locked'));
    throw err;
  }
  return data;
}

/* ---------- App state ---------- */

export const store = {
  user: null,
  businesses: [],
  biz: null, // { business, me, roles, templates, members }
  config: { appName: document.title, email: false },
};

export const isManager = () => ['owner', 'manager'].includes(store.biz?.me?.access);
export const roleById = (id) => store.biz?.roles.find((r) => r.id === id) || null;
export const memberById = (id) => store.biz?.members.find((m) => m.id === id) || null;
export const templateById = (id) => store.biz?.templates.find((t) => t.id === id) || null;

// A shift takes its template's color first, then its role's, then the person's.
export function shiftColor(x) {
  return templateById(x.template_id)?.color || roleById(x.role_id)?.color || memberById(x.member_id)?.color || 'teal';
}

// Availability info for checking shifts (managers have everyone's, others only their own).
export function availCtx(shifts = []) {
  const b = store.biz;
  return { availability: b?.availability || [], timeoff: b?.timeoff || [], templates: b?.templates || [], shifts };
}
export function shiftCheck(x, shifts = []) {
  return checkShift(x, { ...availCtx(shifts), name: memberById(x.member_id)?.name || 'They' });
}

export const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };

export async function loadBusiness(id) {
  store.biz = await api(`/b/${id}`);
  localStorage.setItem('bizId', String(id));
  // Older businesses don't know their time zone yet (needed for reminder emails). A manager's device fills it in.
  const b = store.biz.business;
  if (!b.timezone && isManager() && browserZone()) {
    api(`/b/${id}`, { method: 'PATCH', body: { timezone: browserZone() } }).then((r) => { b.timezone = r.business.timezone; }).catch(() => {});
  }
  return store.biz;
}

/* ---------- Dates & times ---------- */

const pad = (n) => String(n).padStart(2, '0');
export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const todayKey = () => toKey(new Date());
export const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return toKey(d); };
export const weekStartOf = (k, ws = 0) => { const d = parseKey(k); return addDays(k, -((d.getDay() - ws + 7) % 7)); };
export const dayDiff = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);

export const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDate(k, style = 'short') {
  const d = parseKey(k);
  if (style === 'long') return `${DAY_LONG[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  if (style === 'md') return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return `${DAY_SHORT[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function fmtWeek(start) {
  const end = addDays(start, 6);
  const a = parseKey(start);
  const b = parseKey(end);
  if (a.getMonth() === b.getMonth()) return `${MONTHS[a.getMonth()]} ${a.getDate()} – ${b.getDate()}`;
  return `${MONTHS[a.getMonth()]} ${a.getDate()} – ${MONTHS[b.getMonth()]} ${b.getDate()}`;
}

export function fmtTime(t, compact = false) {
  const [hr, min] = t.split(':').map(Number);
  const am = hr < 12;
  const h12 = hr % 12 || 12;
  if (compact) return `${h12}${min ? `:${pad(min)}` : ''}${am ? 'am' : 'pm'}`;
  return `${h12}:${pad(min)} ${am ? 'AM' : 'PM'}`;
}
export const fmtRange = (s, compact = true) => `${fmtTime(s.start_time, compact)} – ${fmtTime(s.end_time, compact)}`;

const toMin = (t) => { const [a, b] = t.split(':').map(Number); return a * 60 + b; };
export function shiftHours(s) {
  let m = toMin(s.end_time) - toMin(s.start_time);
  if (m <= 0) m += 1440;
  return Math.max(0, m - (s.break_minutes || 0)) / 60;
}
export const fmtHours = (n) => `${Number(n.toFixed(1))} hr${n === 1 ? '' : 's'}`;

export function relativeDay(k) {
  const diff = dayDiff(todayKey(), k);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff > 1 && diff < 7) return DAY_LONG[parseKey(k).getDay()];
  return fmtDate(k);
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function avatar(m, size = '') {
  return h(`div.avatar${size ? `.${size}` : ''}`, { style: { '--c': cvar(m?.color) }, 'aria-hidden': 'true' }, initials(m?.name));
}

export function roleTag(role) {
  if (!role) return null;
  return h('span.role-tag', { style: { '--c': cvar(role.color) } }, role.name);
}

export function greeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

/* ---------- Toasts ---------- */

// Little pop up messages. Only problems are shown; things that worked just show on the screen itself.
export function toast(message, { error = false, ms = 3200 } = {}) {
  if (!error) return;
  const box = document.getElementById('toasts');
  const t = h(`div.toast${error ? '.error' : ''}`, { role: 'status' }, icon(error ? 'info' : 'check'), message);
  box.append(t);
  setTimeout(() => {
    t.classList.add('out');
    t.addEventListener('animationend', () => t.remove(), { once: true });
  }, ms);
}

/* ---------- Buttons & forms ---------- */

export async function busy(btn, fn) {
  if (btn.classList.contains('loading')) return;
  btn.classList.add('loading');
  btn.disabled = true;
  try {
    return await fn();
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

export function errorBox() {
  const el = h('div.form-error.hide', { role: 'alert' });
  el.show = (msg) => {
    el.textContent = msg;
    el.classList.remove('hide');
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  };
  el.clear = () => el.classList.add('hide');
  return el;
}

export function field(label, input, hint) {
  const id = input.id || `f${Math.random().toString(36).slice(2, 8)}`;
  input.id = id;
  return h('div.field', h('label', { for: id }, label), input, hint ? h('div.hint', hint) : null);
}

export function segmented(options, value, onChange) {
  const wrap = h('div.seg', { role: 'tablist' });
  const pill = h('div.seg-pill');
  const buttons = options.map(([val, label]) => h('button', {
    type: 'button', role: 'tab',
    onclick: () => { value = val; update(); onChange(val); },
  }, label));
  wrap.append(pill, ...buttons);
  function update() {
    buttons.forEach((b, i) => {
      const on = options[i][0] === value;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      if (on) requestAnimationFrame(() => { pill.style.left = `${b.offsetLeft}px`; pill.style.width = `${b.offsetWidth}px`; });
    });
  }
  update();
  // Fonts can change widths after load.
  document.fonts?.ready.then(update);
  wrap.set = (v) => { value = v; update(); };
  return wrap;
}

export function toggle(checked, onChange, label) {
  return h('label.switch', h('input', {
    type: 'checkbox', checked, 'aria-label': label || 'Toggle',
    onchange: (e) => onChange(e.target.checked),
  }), h('span'));
}

export function dayToggles(selected, onChange, weekStart = 0) {
  const set = new Set(selected);
  const wrap = h('div.day-toggles');
  const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (i + weekStart) % 7);
  const draw = () => wrap.replaceChildren(...order.map((d) => h('button', {
    type: 'button', class: set.has(d) ? 'on' : '', 'aria-pressed': String(set.has(d)), 'aria-label': DAY_LONG[d], title: DAY_LONG[d],
    onclick: () => { set.has(d) ? set.delete(d) : set.add(d); draw(); onChange([...set]); },
  }, DAY_LETTERS[d])));
  draw();
  return wrap;
}

export async function copyText(text, msg = 'Copied!') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(msg);
}

/* ---------- Sheets (bottom sheet on phones, dialog on computers) ---------- */

let openSheets = 0;

export function sheet({ title, body, foot, onClose }) {
  const closeBtn = h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': 'Close' }, icon('x'));
  const head = h('div.sheet-head', h('h2', title), closeBtn);
  const bodyEl = h('div.sheet-body', body);
  const footEl = foot ? h('div.sheet-foot', foot) : null;
  const panel = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div.sheet-grab'), head, bodyEl, footEl);
  const back = h('div.backdrop', panel);
  let closed = false;
  const lastFocus = document.activeElement;

  function close(result) {
    if (closed) return;
    closed = true;
    back.classList.remove('open');
    panel.style.removeProperty('--drag');
    document.removeEventListener('keydown', onKey);
    openSheets--;
    if (!openSheets) {
      document.body.style.overflow = '';
      setTimeout(() => window.dispatchEvent(new Event('app:sheetclosed')), 430);
    }
    setTimeout(() => back.remove(), 420);
    lastFocus?.focus?.({ preventScroll: true });
    onClose?.(result);
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
  }

  closeBtn.onclick = () => close();
  // Only close when the press AND release both happen on the dark area, so dragging or
  // picking from a dropdown never closes the form by accident.
  let downOnBack = false;
  back.addEventListener('pointerdown', (e) => { downOnBack = e.target === back; });
  back.addEventListener('click', (e) => { if (downOnBack && e.target === back) close(); downOnBack = false; });
  document.addEventListener('keydown', onKey);

  // Swipe the sheet down to close it on phones.
  let startY = null;
  const grabbers = [head, panel.querySelector('.sheet-grab')];
  grabbers.forEach((g) => g.addEventListener('pointerdown', (e) => {
    if (!matchMedia('(max-width: 640px)').matches || e.target.closest('button')) return;
    startY = e.clientY;
    panel.classList.add('dragging');
    g.setPointerCapture(e.pointerId);
  }));
  grabbers.forEach((g) => g.addEventListener('pointermove', (e) => {
    if (startY === null) return;
    panel.style.setProperty('--drag', `${Math.max(0, e.clientY - startY)}px`);
  }));
  grabbers.forEach((g) => g.addEventListener('pointerup', (e) => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    startY = null;
    panel.classList.remove('dragging');
    if (dy > 90) close();
    else panel.style.setProperty('--drag', '0px');
  }));

  document.body.append(back);
  openSheets++;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => requestAnimationFrame(() => back.classList.add('open')));
  // On computers, put the cursor in the first empty text box (never in a dropdown).
  if (matchMedia('(min-width: 641px) and (hover: hover)').matches) {
    setTimeout(() => {
      const first = panel.querySelector('input[type=text], input:not([type]), input[type=email]');
      if (first && !first.value && !first.readOnly) first.focus();
    }, 80);
  }
  return { close, panel, body: bodyEl };
}

export const sheetOpen = () => openSheets > 0;

export function confirmDialog({ title, text, ok = 'Yes', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const okBtn = h(`button.btn.${danger ? 'danger-solid' : 'primary'}`, { type: 'button' }, ok);
    const noBtn = h('button.btn.ghost', { type: 'button' }, cancel);
    const s = sheet({ title, body: h('p', { style: { color: 'var(--ink-2)' } }, text), foot: [noBtn, okBtn], onClose: () => resolve(answer) });
    okBtn.onclick = () => { answer = true; s.close(); };
    noBtn.onclick = () => s.close();
  });
}

/* ---------- Pop-up menu ---------- */

export function popMenu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const menu = h('div.menu', { role: 'menu' }, items.filter(Boolean).map((it) => h(`button${it.danger ? '.danger' : ''}`, {
    type: 'button', role: 'menuitem',
    onclick: () => { menu.remove(); cleanup(); it.onClick(); },
  }, icon(it.icon), it.label)));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mw = menu.offsetWidth;
  const mh = menu.offsetHeight;
  let left = Math.min(Math.max(8, r.right - mw), innerWidth - mw - 8);
  let top = r.bottom + 6;
  if (top + mh > innerHeight - 8) { top = r.top - mh - 6; menu.style.transformOrigin = 'bottom right'; }
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  const outside = (e) => { if (!menu.contains(e.target)) { menu.remove(); cleanup(); } };
  const cleanup = () => {
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('scroll', closeIt, true);
    window.removeEventListener('resize', closeIt);
  };
  const closeIt = () => { menu.remove(); cleanup(); };
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', closeIt, true);
    window.addEventListener('resize', closeIt);
  });
}

/* ---------- Shift notes ---------- */

// A little clipboard on a shift that has a note. Tap it to see the note.
// It's a span (not a button) so it can sit inside shift buttons; it keeps its taps to itself.
export function noteButton(text, { label = '' } = {}) {
  const el = h('span.note-btn', { role: 'button', tabindex: '0', 'aria-label': 'See the note for this shift', title: 'See the note' },
    icon('clip'), label ? h('span', label) : null);
  const open = (e) => { e.stopPropagation(); e.preventDefault(); notePop(el, text); };
  el.addEventListener('click', open);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); });
  // Don't start dragging the shift from here.
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  return el;
}

function notePop(anchor, text) {
  const was = document.querySelector('.note-pop');
  was?.close?.();
  if (was?.anchor === anchor) return; // a second tap closes it
  const pop = h('div.note-pop', { role: 'dialog', 'aria-label': 'Shift note' },
    h('div.note-pop-head', icon('clip'), 'Note'),
    h('p', text));
  pop.anchor = anchor;
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const w = pop.offsetWidth;
  const ht = pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  let top = r.bottom + 8;
  if (top + ht > innerHeight - 8) { top = Math.max(8, r.top - ht - 8); pop.classList.add('above'); }
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) pop.close(); };
  const key = (e) => { if (e.key === 'Escape') pop.close(); };
  pop.close = () => {
    pop.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key);
    window.removeEventListener('scroll', pop.close, true);
    window.removeEventListener('resize', pop.close);
  };
  setTimeout(() => {
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', pop.close, true);
    window.addEventListener('resize', pop.close);
  });
}

/* ---------- Little illustrations for empty states ---------- */

export function art(kind = 'calendar') {
  const wrap = document.createElement('div');
  const pics = {
    calendar: `<svg class="art" viewBox="0 0 120 90" fill="none"><rect x="18" y="14" width="84" height="66" rx="14" fill="#fff" stroke="#e8e3d9" stroke-width="2"/><path d="M18 34h84" stroke="#e8e3d9" stroke-width="2"/><rect x="18" y="14" width="84" height="20" rx="14" fill="#d3f1ea"/><path d="M40 8v12M80 8v12" stroke="#17a597" stroke-width="4" stroke-linecap="round"/><rect x="30" y="44" width="16" height="10" rx="4" fill="#a9e2d7"/><rect x="52" y="44" width="16" height="10" rx="4" fill="#ffd9cf"/><rect x="74" y="44" width="16" height="10" rx="4" fill="#e8e3d9"/><rect x="30" y="60" width="16" height="10" rx="4" fill="#e8e3d9"/><rect x="52" y="60" width="16" height="10" rx="4" fill="#ffe6a8"/></svg>`,
    people: `<svg class="art" viewBox="0 0 120 90" fill="none"><circle cx="42" cy="34" r="14" fill="#d3f1ea"/><circle cx="78" cy="34" r="14" fill="#ffd9cf"/><path d="M18 78c2-14 12-22 24-22s22 8 24 22" fill="#a9e2d7"/><path d="M54 78c2-14 12-22 24-22s22 8 24 22" fill="#ffc3b3"/><circle cx="60" cy="24" r="4" fill="#f5b52e"/></svg>`,
    layers: `<svg class="art" viewBox="0 0 120 90" fill="none"><rect x="26" y="46" width="68" height="28" rx="10" fill="#ffe6a8"/><rect x="22" y="32" width="76" height="28" rx="10" fill="#ffd9cf"/><rect x="18" y="16" width="84" height="30" rx="10" fill="#d3f1ea"/><rect x="30" y="26" width="30" height="8" rx="4" fill="#17a597"/></svg>`,
    rest: `<svg class="art" viewBox="0 0 120 90" fill="none"><circle cx="60" cy="48" r="30" fill="#d3f1ea"/><path d="M46 50c4 6 24 6 28 0" stroke="#0d6f67" stroke-width="3.5" stroke-linecap="round"/><path d="M45 40c2-2 6-2 8 0M67 40c2-2 6-2 8 0" stroke="#0d6f67" stroke-width="3.5" stroke-linecap="round"/><path d="M88 18h10l-10 10h10" stroke="#f5b52e" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  };
  wrap.innerHTML = pics[kind] || pics.calendar;
  return wrap.firstChild;
}

export function empty({ pic = 'calendar', title, text, action }) {
  return h('div.empty', art(pic), h('h3', title), text ? h('p', text) : null, action || null);
}

/* ---------- Navigation & session ---------- */

export function go(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  window.dispatchEvent(new Event('app:route'));
}

export function afterSignIn(data, next) {
  store.user = data.user;
  store.businesses = data.businesses || [];
  store.biz = null;
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
  go(safeNext || (store.businesses.length ? '/home' : '/setup'), { replace: true });
}

export async function signOut() {
  await import('./native.js').then((n) => n.forgetDevice()).catch(() => {});
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  store.user = null;
  store.businesses = [];
  store.biz = null;
  localStorage.removeItem('bizId');
  navigator.serviceWorker?.controller?.postMessage('clear-data');
  window.dispatchEvent(new Event('app:signedout'));
  go('/', { replace: true });
}
