import {
  h, icon, api, store, loadBusiness, isManager, install, runInstall, popMenu, avatar, go, toast,
} from './lib.js';
import * as auth from './views/auth.js';
import { setupView } from './views/setup.js';
import { homeView } from './views/home.js';
import { scheduleView } from './views/schedule.js';
import { teamView } from './views/team.js';
import { templatesView } from './views/templates.js';
import { settingsView } from './views/settings.js';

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
  ['/team', teamView, { shell: true }],
  ['/templates', templatesView, { shell: true, manager: true }],
  ['/settings', settingsView, { shell: true }],
];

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

function navItems() {
  const items = [
    ['/home', 'home', 'Home'],
    ['/schedule', 'calendar', 'Schedule'],
    ['/team', 'users', 'Team'],
  ];
  if (isManager()) items.push(['/templates', 'layers', 'Templates']);
  items.push(['/settings', 'settings', isManager() ? 'Settings' : 'Me']);
  return items;
}

function buildShell() {
  const biz = store.biz.business;
  const me = store.biz.me;
  const items = navItems();
  const pill = h('div.nav-pill');
  const sideLinks = items.map(([href, ic, label]) => h('a', { href, 'data-path': href }, icon(ic), label));
  const tabLinks = items.map(([href, ic, label]) => h('a', { href, 'data-path': href }, icon(ic), label));
  const main = h('main.main', { id: 'main' });

  const installBtn = h('button.btn.soft.block', { type: 'button', onclick: runInstall }, icon('download'), 'Install the app');
  const syncInstall = () => installBtn.classList.toggle('hide', !install.available);
  install.listeners.add(syncInstall);
  syncInstall();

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
  items.push({ icon: 'plus', label: 'Start another business', onClick: () => go('/setup?new=1') });
  popMenu(anchor, items);
}

async function ensureBusiness() {
  const saved = Number(localStorage.getItem('bizId'));
  const pick = store.businesses.find((b) => b.id === saved) || store.businesses[0];
  if (!store.biz || store.biz.business.id !== pick.id || !store.businesses.some((b) => b.id === store.biz.business.id)) {
    await loadBusiness(pick.id);
  }
}

window.addEventListener('app:biz', () => { shell = null; render(); });

/* ---------- Rendering ---------- */

let renderId = 0;
let cleanup = null;

function errorView(err, retry) {
  return h('div.page', { style: { maxWidth: '460px', margin: '12vh auto', padding: '0 20px' } },
    h('div.card.pad-lg.center.stack',
      h('h2', 'Hmm, that didn’t load'),
      h('p.muted', err.message || 'Something went wrong.'),
      h('div.row', { style: { justifyContent: 'center' } },
        h('button.btn.primary', { type: 'button', onclick: retry }, icon('refresh'), 'Try again'))));
}

function skeleton() {
  return h('div.stack', { style: { paddingTop: '8px' } },
    h('div.skeleton', { style: { height: '34px', width: '40%' } }),
    h('div.skeleton', { style: { height: '18px', width: '60%' } }),
    h('div.skeleton', { style: { height: '160px', marginTop: '10px' } }),
    h('div.skeleton', { style: { height: '120px' } }));
}

async function render() {
  if (updateReady && !document.querySelector('.backdrop')) { location.reload(); return; }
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
    if (!shell || shell.bizId !== store.biz.business.id || shell.access !== store.biz.me.access || !root.contains(shell.el)) {
      shell = buildShell();
      root.replaceChildren(shell.el);
    }
    shell.setActive(path);
  } else {
    shell = null;
  }

  cleanup?.();
  cleanup = null;
  const ctx = {
    params,
    query: new URLSearchParams(location.search),
    onCleanup: (fn) => { cleanup = fn; },
    refresh: render,
  };

  const slot = opts.shell ? shell.main : root;
  const slow = setTimeout(() => { if (id === renderId && opts.shell) slot.replaceChildren(skeleton()); }, 160);
  let el;
  try {
    el = await view(ctx);
  } catch (err) {
    if (err.status === 401) { store.user = null; clearTimeout(slow); return go('/login', { replace: true }); }
    el = errorView(err, render);
  }
  clearTimeout(slow);
  if (id !== renderId) return;
  el.classList.add('page');
  slot.replaceChildren(el);
  window.scrollTo({ top: 0 });
  const title = document.querySelector('.page h1')?.textContent;
  document.title = title && opts.shell ? `${title} · ${store.config.appName}` : store.config.appName;
}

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

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // A new version was installed. Reload quietly at the next page change.
    if (hadController) updateReady = true;
  });
}

async function boot() {
  try {
    const [me, config] = await Promise.all([api('/me'), api('/config')]);
    store.user = me.user;
    store.businesses = me.businesses;
    store.config = config;
  } catch (err) {
    root.replaceChildren(errorView(err, () => { root.replaceChildren(); boot(); }));
    return;
  }
  syncOnline();
  render();
}

boot();
