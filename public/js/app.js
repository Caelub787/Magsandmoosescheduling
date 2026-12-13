import {
  h, icon, api, store, loadBusiness, isManager, popMenu, avatar, go, toast, sheetOpen, CLIENT_ID,
} from './lib.js';
import * as auth from './views/auth.js';
import { setupView } from './views/setup.js';
import { homeView } from './views/home.js';
import { scheduleView } from './views/schedule.js';
import { teamView } from './views/team.js';
import { templatesView } from './views/templates.js';
import { settingsView } from './views/settings.js';
import { availabilityView } from './views/availability.js';
import { adminView } from './views/admin.js';
import { billingView } from './views/billing.js';
import { isApp, startNative, storeLinks } from './native.js';

const root = document.getElementById('app');

const ROUTES = [
  ['/', auth.landing, { public: true, guestOnly: true }],
  ['/login', auth.login, { public: true, guestOnly: true }],
  ['/signup', auth.signup, { public: true, guestOnly: true }],
  ['/forgot', auth.forgot, { public: true }],
  ['/reset/:token', auth.reset, { public: true }],
  ['/join/:token', auth.join, { public: true }],
  ['/setup', setupView, {}],
  ['/home', homeView, { shell: true }],
  ['/schedule', scheduleView, { shell: true }],
  ['/availability', availabilityView, { shell: true }],
  ['/team', teamView, { shell: true }],
  ['/templates', templatesView, { shell: true, manager: true }],
  ['/settings', settingsView, { shell: true }],
  ['/admin', adminView, { shell: true }],
  ['/billing', billingView, { shell: true }],
];

// Pages that still open after the trial runs out without a plan. Every other page shows Plan and billing.
const OPEN_WHEN_LOCKED = ['/billing', '/settings', '/admin'];

function match(path) {
  const parts = path.split('/').filter(Boolean);
  for (const route of ROUTES) {
    const rp = route[0].split('/').filter(Boolean);
    if (rp.length !== parts.length) continue;
    const params = {};
    if (rp.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = decodeURIComponent(parts[i])), true) : p === parts[i]))) {
      return [route, params];
    }
  }
  return null;
}

/* ---------- Shell (sidebar + bottom tabs) ---------- */

let shell = null;
let updateReady = false;

// The 4th field marks links that only go in the sidebar (the phone tab bar only has room for 5).
function navItems() {
  const items = [
    ['/home', 'home', 'Home'],
    ['/schedule', 'calendar', 'Schedule'],
    ['/availability', 'clock', isManager() ? 'My availability' : 'Availability', isManager()],
    ['/team', 'users', 'Team'],
  ];
  if (isManager()) items.push(['/templates', 'layers', 'Templates']);
  items.push(['/settings', 'settings', isManager() ? 'Settings' : 'Me']);
  if (store.user?.admin) items.push(['/admin', 'shield', 'Site admin', true]);
  return items;
}

function buildShell() {
  const biz = store.biz.business;
  const me = store.biz.me;
  const items = navItems();
  const pill = h('div.nav-pill');
  const sideLinks = items.map(([href, ic, label]) => h('a', { href, 'data-path': href }, icon(ic), label));
  const tabLinks = items.filter((x) => !x[3]).map(([href, ic, label]) => h('a', { href, 'data-path': href }, icon(ic), label));
  const main = h('main.main', { id: 'main' });

  const links = storeLinks('a.btn.soft.sm');
  const installBtn = links.length ? h('div.stack.tight', h('div.tiny.muted', 'Get the app on your phone'), h('div.row.wrap', { style: { gap: '6px' } }, links)) : null;

  const bizBtn = h('button.biz-switch', { type: 'button', onclick: (e) => switchBusiness(e.currentTarget) },
    h('div.grow',
      h('div.name.ellipsis', biz.name),
      h('div.sub', me.access === 'owner' ? 'Owner' : me.access === 'manager' ? 'Manager' : 'Team member')),
    icon('down'));

  const sidebar = h('aside.sidebar',
    h('a.brand', { href: '/home' }, h('img', { src: '/icons/icon.svg', alt: '' }), store.config.appName),
    bizBtn,
    h('nav.nav', { 'aria-label': 'Main' }, pill, sideLinks),
    h('div.bottom',
      installBtn,
      h('a.me-chip', { href: '/settings', style: { textDecoration: 'none', color: 'inherit' } },
        avatar(me, 'sm'), h('div.grow', h('div.name.ellipsis', store.user.name), h('div.tiny.muted.ellipsis', store.user.email)))));

  const topbar = h('header.topbar',
    h('a.brand', { href: '/home' }, h('img', { src: '/icons/icon.svg', alt: '' }), h('span', biz.name)),
    h('div.row', { style: { gap: '6px' } },
      store.businesses.length > 1 ? h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': 'Switch business', onclick: (e) => switchBusiness(e.currentTarget) }, icon('swap')) : null,
      h('a', { href: '/settings', 'aria-label': 'Your settings' }, avatar(me, 'sm'))));

  const tabbar = h('nav.tabbar', { 'aria-label': 'Main' }, tabLinks);
  const el = h('div.shell', sidebar, h('div', { style: { minWidth: '0' } }, topbar, main), tabbar);

  return {
    el, main, topbar, bizId: biz.id, access: me.access, appName: store.config.appName,
    setActive(path) {
      let activeEl = null;
      for (const a of [...sideLinks, ...tabLinks]) {
        const on = path.startsWith(a.dataset.path);
        a.classList.toggle('on', on);
        if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        if (on && sideLinks.includes(a)) activeEl = a;
      }
      requestAnimationFrame(() => {
        if (!activeEl) { pill.style.opacity = '0'; return; }
        pill.style.opacity = '1';
        pill.style.transform = `translateY(${activeEl.offsetTop}px)`;
      });
    },
  };
}

function switchBusiness(anchor) {
  const items = store.businesses.map((b) => ({
    icon: b.id === store.biz.business.id ? 'check' : 'store',
    label: b.name,
    onClick: async () => {
      if (b.id === store.biz.business.id) return;
      await loadBusiness(b.id);
      shell = null;
      go('/home');
      toast(`Switched to ${b.name}`);
    },
  }));
  if (store.user.can_create) items.push({ icon: 'plus', label: 'Start another business', onClick: () => go('/setup?new=1') });
  popMenu(anchor, items);
}

async function ensureBusiness() {
  const saved = Number(localStorage.getItem('bizId'));
  const pick = store.businesses.find((b) => b.id === saved) || store.businesses[0];
  if (!store.biz || store.biz.business.id !== pick.id || !store.businesses.some((b) => b.id === store.biz.business.id)) {
    await loadBusiness(pick.id);
  }
}

window.addEventListener('app:biz', () => { shell = null; render({ quiet: true }); });

// The server said the plan ran out (or came back) while the app was open: reload the business and redraw.
let lockTimer = null;
window.addEventListener('app:locked', () => {
  clearTimeout(lockTimer);
  lockTimer = setTimeout(async () => {
    if (!store.biz) return;
    const was = store.biz.plan?.active;
    await loadBusiness(store.biz.business.id).catch(() => {});
    if (store.biz?.plan?.active !== was) render({ quiet: true });
  }, 200);
});
window.addEventListener('app:refresh', () => render({ quiet: true }));

/* ---------- Rendering ---------- */

let renderId = 0;
let cleanups = []; // a page can ask for several things to be undone when you leave it
let liveHandler = null; // set by the current page if it wants live updates its own way

function errorView(err, retry) {
  return h('div.page', { style: { maxWidth: '460px', margin: '12vh auto', padding: '0 20px' } },
    h('div.card.pad-lg.center.stack',
      h('h2', 'Hmm, that didn’t load'),
      h('p.muted', err.message || 'Something went wrong.'),
      h('div.row', { style: { justifyContent: 'center' } },
        h('button.btn.primary', { type: 'button', onclick: retry }, icon('refresh'), 'Try again'))));
}

function skeleton() {
  return h('div.stack', { style: { paddingTop: '8px', animation: 'fade-in .3s var(--ease) both' } },
    h('div.skeleton', { style: { height: '34px', width: '40%' } }),
    h('div.skeleton', { style: { height: '18px', width: '60%' } }),
    h('div.skeleton', { style: { height: '160px', marginTop: '10px' } }),
    h('div.skeleton', { style: { height: '120px' } }));
}

async function render({ quiet = false } = {}) {
  if (!quiet && updateReady && !document.querySelector('.backdrop')) { location.reload(); return; }
  const id = ++renderId;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  const found = match(path);
  if (!found) return go(store.user ? '/home' : '/', { replace: true });
  const [[, view, opts], params] = found;

  if (!opts.public && !store.user) return go(`/login?next=${encodeURIComponent(path + location.search)}`, { replace: true });
  if (opts.guestOnly && store.user) return go(store.businesses.length ? '/home' : '/setup', { replace: true });

  if (opts.shell) {
    if (!store.businesses.length) return go('/setup', { replace: true });
    try {
      await ensureBusiness();
    } catch (err) {
      if (err.status === 401) { store.user = null; return go('/login', { replace: true }); }
      if (err.status === 404) {
        localStorage.removeItem('bizId');
        const me = await api('/me').catch(() => null);
        if (me) store.businesses = me.businesses;
        store.biz = null;
        return go(store.businesses.length ? '/home' : '/setup', { replace: true });
      }
      root.replaceChildren(errorView(err, render));
      shell = null;
      return;
    }
    if (id !== renderId) return;
    if (opts.manager && !isManager()) return go('/home', { replace: true });
    connectLive();
    if (!shell || shell.bizId !== store.biz.business.id || shell.access !== store.biz.me.access || !root.contains(shell.el)) {
      shell = buildShell();
      root.replaceChildren(shell.el);
    }
    shell.setActive(path);
  } else {
    shell = null;
    connectLive(); // signed in pages without the menu (like setup) still get live updates
  }

  // Trial over and no plan: show Plan and billing (or a note for the team) instead of the page.
  let pageView = view;
  if (opts.shell && store.biz.plan && !store.biz.plan.active && !OPEN_WHEN_LOCKED.includes(path)) pageView = billingView;

  for (const fn of cleanups.splice(0)) { try { fn(); } catch {} }
  liveHandler = opts.shell ? null : () => {};
  const ctx = {
    params,
    query: new URLSearchParams(location.search),
    onCleanup: (fn) => { cleanups.push(fn); },
    onLive: (fn) => { liveHandler = fn; },
    refresh: () => render({ quiet: true }),
  };

  const slot = opts.shell ? shell.main : root;
  // The schedule uses the whole width of the screen.
  if (opts.shell) shell.main.classList.toggle('wide', path === '/schedule');
  const scrollY = window.scrollY;
  // Fade the old page out while the next one loads, instead of cutting straight to it.
  const old = slot.firstElementChild;
  let leaving = null;
  if (!quiet && old && !old.classList.contains('leaving')) {
    old.classList.add('leaving');
    leaving = new Promise((r) => setTimeout(r, 140));
  }
  // Only show the loading placeholder if the page is slow, so quick pages never flash it.
  const slow = quiet ? null : setTimeout(() => { if (id === renderId && opts.shell) slot.replaceChildren(skeleton()); }, 450);
  let el;
  try {
    el = await pageView(ctx);
  } catch (err) {
    if (err.status === 401) { store.user = null; clearTimeout(slow); return go('/login', { replace: true }); }
    el = errorView(err, render);
  }
  clearTimeout(slow);
  if (leaving) await leaving;
  if (id !== renderId) return;
  el.classList.add(quiet ? 'quiet' : 'page');
  slot.replaceChildren(el);
  window.scrollTo({ top: quiet ? scrollY : 0 });
  const title = document.querySelector('.page h1')?.textContent;
  document.title = title && opts.shell ? `${title} · ${store.config.appName}` : store.config.appName;
}

/* ---------- Live updates ---------- */

let source = null;
let sourceBiz = null;
let pending = new Set();
let liveTimer = null;
let deferred = false;

function connectLive() {
  const bid = store.biz?.business.id || 0;
  if (!store.user) { source?.close(); source = null; sourceBiz = null; return; }
  if (source && sourceBiz === bid && source.readyState !== 2) return;
  source?.close();
  sourceBiz = bid;
  source = new EventSource(`/api/live?b=${bid}`);
  lastStamp = null;
  checkStamp(); // note where things stand, so the backup check can tell when something changes
  let opened = false;
  source.addEventListener('ping', beat);
  source.onopen = () => {
    beat();
    // After a dropped connection, catch up on anything we missed.
    if (opened) onLive({ type: 'all' });
    opened = true;
  };
  source.onmessage = (e) => {
    beat();
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg.origin && msg.origin === CLIENT_ID) return; // our own change, already on screen
    onLive(msg);
  };
}

// Backup check every 20 seconds. Some networks and phones quietly cut the live connection,
// so if we haven't heard from it lately, ask the server whether anything changed.
let lastBeat = 0;
let lastStamp = null;
function beat() { lastBeat = Date.now(); }
async function checkStamp() {
  if (!store.user || document.hidden || !navigator.onLine) return;
  try {
    const bid = store.biz?.business.id || 0;
    const { s } = await api(`/live/stamp?b=${bid}`);
    const key = `${bid}:${s}`;
    const healthy = source && source.readyState === 1 && Date.now() - lastBeat < 45_000;
    if (lastStamp !== null && lastStamp.startsWith(`${bid}:`) && key !== lastStamp && !healthy) onLive({ type: 'all' });
    lastStamp = key;
    if (!healthy && source?.readyState !== 0) { source?.close(); source = null; connectLive(); }
  } catch { /* offline or signed out: try again next time */ }
}
setInterval(checkStamp, 20_000);

function onLive(msg) {
  pending.add(msg.type);
  clearTimeout(liveTimer);
  liveTimer = setTimeout(applyLive, 150);
}

async function applyLive() {
  const types = pending;
  pending = new Set();
  if (!store.user) return;
  const accessBefore = store.biz?.me.access;
  try {
    if (types.has('me') || types.has('all')) {
      const me = await api('/me');
      store.businesses = me.businesses;
      if (me.user) store.user = me.user;
    }
    if (store.biz && (types.has('biz') || types.has('all') || types.has('me'))) {
      const id = store.biz.business.id;
      if (!store.businesses.some((b) => b.id === id)) throw Object.assign(new Error('gone'), { status: 404 });
      await loadBusiness(id);
    }
  } catch (err) {
    if (err.status === 404) {
      // We were removed from this business or it was deleted.
      store.biz = null;
      shell = null;
      localStorage.removeItem('bizId');
      const me = await api('/me').catch(() => null);
      if (me) store.businesses = me.businesses;
      toast('You no longer have access to that business.', { error: true });
      go(store.businesses.length ? '/home' : '/setup', { replace: true });
      return;
    }
    return;
  }
  // Someone made us a manager (or took it away): rebuild the menus and page for the new access.
  if (store.biz && accessBefore && store.biz.me.access !== accessBefore) {
    toast(isManager() ? 'You’re now a manager. You can edit the schedule.' : 'You’re no longer a manager.');
    shell = null;
    if (!isManager() && location.pathname.startsWith('/templates')) { go('/home', { replace: true }); return; }
    render({ quiet: true });
    return;
  }
  if (liveHandler) { liveHandler(types); return; }
  // Don't swap the page under an open form. Do it as soon as the form closes.
  if (sheetOpen()) { deferred = true; return; }
  render({ quiet: true });
}

window.addEventListener('app:sheetclosed', () => {
  if (deferred && !sheetOpen()) { deferred = false; if (!liveHandler) render({ quiet: true }); }
});

// Phones pause connections in the background. Catch up when the app comes back.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (store.user && hiddenAt && Date.now() - hiddenAt > 5000) { connectLive(); onLive({ type: 'all' }); lastStamp = null; checkStamp(); }
  swReg?.update().catch(() => {});
});

/* ---------- Global listeners ---------- */

window.addEventListener('popstate', render);
window.addEventListener('app:route', render);

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api') || url.pathname.startsWith('/cal')) return;
  e.preventDefault();
  if (url.pathname + url.search !== location.pathname + location.search) go(url.pathname + url.search);
});

window.addEventListener('scroll', () => {
  shell?.topbar.classList.toggle('scrolled', window.scrollY > 4);
}, { passive: true });

let offlineBar = null;
function syncOnline() {
  if (navigator.onLine) { offlineBar?.remove(); offlineBar = null; return; }
  if (!offlineBar) {
    offlineBar = h('div.offline-bar', 'You’re offline. Showing what was saved.');
    document.body.append(offlineBar);
  }
}
window.addEventListener('online', () => { syncOnline(); toast('Back online'); });
window.addEventListener('offline', syncOnline);

/* ---------- Start ---------- */

let swReg = null;
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('/sw.js').then((r) => { swReg = r; }).catch(() => {});
  // Installed apps can stay open for days, so look for a new version now and then.
  setInterval(() => swReg?.update().catch(() => {}), 15 * 60_000);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    // A new version was installed. Switch to it right away unless someone is in the middle of something.
    const typing = document.activeElement?.matches?.('input, textarea, select');
    if (document.hidden || (!sheetOpen() && !typing)) location.reload();
    else updateReady = true;
  });
}

async function boot() {
  try {
    const [me, config] = await Promise.all([api('/me'), api('/config')]);
    store.user = me.user;
    store.businesses = me.businesses;
    store.config = config;
    connectLive();
  } catch (err) {
    root.replaceChildren(errorView(err, () => { root.replaceChildren(); boot(); }));
    return;
  }
  syncOnline();
  render();
  if (store.user) { nativeFor = store.user.id; startNative(); }
}

boot();

window.addEventListener('app:signedout', () => connectLive());
// After signing in or signing up inside the iPhone app, set up notifications for this person.
let nativeFor = null;
window.addEventListener('app:route', () => {
  if (store.user && nativeFor !== store.user.id) { nativeFor = store.user.id; startNative(); }
});
if (isApp) document.documentElement.classList.add('in-app');
