import {
  h, icon, api, store, busy, errorBox, segmented, toast, loadBusiness, fmtDate, go, signOut, popMenu,
} from '../lib.js';
import { isApp, isAndroid, storeName, canBuyInApp, storePackages, storeBuy, storeRestore, storeManage } from '../native.js';

const dateOf = (ts) => fmtDate(new Date(ts).toISOString().slice(0, 10), 'md');
const STORE_NAMES = { apple: 'Apple', google: 'Google Play' };

// Plan and billing. The owner picks or changes the plan here (in the phone app). Everyone else can see what it is.
// Also shown in place of every page once the trial is over without a plan.
export async function billingView({ refresh, onLive }) {
  const bid = store.biz.business.id;
  const owner = store.biz.me.access === 'owner';
  const data = await api(`/b/${bid}/billing`);
  const plan = data.plan;
  onLive(async () => { await loadBusiness(bid).catch(() => {}); refresh(); });
  const tierName = (k) => data.tiers.find((t) => t.key === k)?.name || 'Your';
  const err = errorBox();

  /* Where things stand */
  let status;
  if (plan.kind === 'free' && plan.launch) {
    status = statusCard('sparkle', 'Free right now', 'Everything is free to use for now. Enjoy!', 'teal');
    return page(plan, status, null);
  } else if (plan.kind === 'free') {
    status = statusCard('sparkle', 'Free for this business', 'This business doesn’t need a plan. Enjoy!', 'teal');
  } else if (plan.kind === 'trial') {
    status = statusCard('sparkle', `Free trial: ${plan.days_left} ${plan.days_left === 1 ? 'day' : 'days'} left`,
      `Everything works during the trial. Pick a plan any time before ${dateOf(plan.trial_ends_at)} to keep going.`, 'sun');
  } else if (plan.kind === 'paid') {
    const when = plan.cancels ? `Ends ${dateOf(plan.ends_at)}` : `Renews ${dateOf(plan.ends_at)}`;
    status = statusCard('check', `${tierName(plan.tier)} plan, ${plan.period === 'yearly' ? 'yearly' : 'monthly'}`,
      `Paid through ${STORE_NAMES[plan.source] || 'the app store'} · ${when}${plan.late ? ' · There’s a problem with the last payment, please check it.' : ''}`,
      plan.late ? 'coral' : 'teal');
  } else {
    status = statusCard('lock', plan.kind === 'ended' ? 'Your plan has ended' : 'Your free trial is over',
      owner ? 'Pick a plan to keep using the schedule. Everything you set up is saved and comes right back.'
        : 'Your team’s schedule is saved, but it’s locked until the owner picks a plan.', 'coral');
  }
  const people = h('p.small.muted', `${data.people} ${data.people === 1 ? 'person' : 'people'} on your team right now.`);

  if (!owner) {
    const ownerName = store.biz.members.find((m) => m.access === 'owner')?.name;
    return page(plan, status, h('div.card', h('p', `Only the owner${ownerName ? `, ${ownerName},` : ''} can change the plan.`)));
  }
  // Plans are only bought in the phone apps.
  if (!isApp) return page(plan, status, getTheApp());
  if (!canBuyInApp() || !data.store) {
    return page(plan, status, h('div.card', h('p', 'Plans can’t be changed in the app right now. Please try again later.')));
  }
  // Bought in the other store: it has to be changed there.
  const here = isAndroid ? 'google' : 'apple';
  if (plan.kind === 'paid' && plan.source && plan.source !== here) {
    return page(plan, status, h('div.card.stack',
      h('p', `This plan was bought through ${STORE_NAMES[plan.source]}. To change or cancel it, use the ${plan.source === 'apple' ? 'iPhone' : 'Android phone'} it was bought on.`)));
  }

  /* Picking a plan */
  let period = plan.kind === 'paid' && plan.period ? plan.period : 'monthly';
  const grid = h('div.plan-grid');
  let packages = null; // package name -> store package
  const userId = data.store.userId;

  function drawGrid() {
    grid.replaceChildren(...data.tiers.map((t) => {
      const current = plan.kind === 'paid' && plan.tier === t.key && plan.period === period;
      const tooSmall = t.max !== null && data.people > t.max;
      const fits = data.fits === t.key;
      const pkg = packages?.get(t.packages[period]);
      const btn = h('button.btn.block', {
        type: 'button', class: fits && !current ? 'primary' : '', disabled: current || tooSmall || !pkg,
      }, current ? 'Your plan' : tooSmall ? 'Too small for your team' : plan.kind === 'paid' ? 'Switch to this' : 'Choose');
      btn.addEventListener('click', () => busy(btn, () => choose(t, pkg)));
      return h('div.plan-card', { class: [fits ? 'fits' : '', current ? 'current' : ''].join(' ') },
        fits ? h('div.plan-badge', 'Fits your team') : null,
        h('div.bold', t.name),
        h('div.small.muted', t.label),
        h('div.plan-price', h('span', pkg ? pkg.product.priceString : packages ? 'n/a' : '…'), h('span.per', period === 'yearly' ? '/year' : '/month')),
        h('div.tiny.muted.plan-note', ' '),
        btn);
    }));
  }

  async function choose(t, pkg) {
    err.clear();
    try {
      if (!(await storeBuy(userId, pkg))) return;
      await api(`/b/${bid}/billing/sync`, { method: 'POST', body: {} });
      await loadBusiness(bid);
      toast(`You’re all set on the ${t.name} plan. Thanks!`);
      go('/home');
    } catch (ex) { err.show(ex.message); }
  }

  const periodPick = segmented([['monthly', 'Monthly'], ['yearly', 'Yearly (save 5%)']], period, (v) => { period = v; drawGrid(); });
  drawGrid();
  storePackages(userId)
    .then((m) => { packages = m; drawGrid(); })
    .catch((ex) => { packages = new Map(); drawGrid(); err.show(`Couldn’t load the plans from ${storeName}. ${ex.message || ''}`); });

  /* Managing what they have */
  const manage = [h('button.btn.ghost.sm', {
    type: 'button',
    onclick: (e) => busy(e.currentTarget, async () => {
      try {
        await storeRestore(userId);
        const r = await api(`/b/${bid}/billing/sync`, { method: 'POST', body: {} });
        await loadBusiness(bid);
        toast(r.plan.kind === 'paid' ? 'Purchases restored' : 'No purchases found for this business');
        refresh();
      } catch (ex) { err.show(ex.message); }
    }),
  }, icon('refresh'), 'Restore purchases')];
  if (plan.kind === 'paid') {
    manage.push(h('button.btn.ghost.sm', { type: 'button', onclick: () => storeManage(userId) }, icon('settings'), 'Manage or cancel'));
  }

  const fine = h('p.tiny.muted.plan-fine',
    isAndroid
      ? 'Payment is charged to your Google Play account when you confirm. Plans renew on their own until you cancel. Manage or cancel any time in the Google Play Store app under Payments and subscriptions. '
      : 'Payment is charged to your Apple ID when you confirm. Plans renew on their own unless you turn it off at least 24 hours before the end of the current period. Manage or cancel any time in your iPhone’s Settings. ',
    h('a', { href: '/terms', target: '_blank' }, 'Terms of use'), ' · ', h('a', { href: '/privacy', target: '_blank' }, 'Privacy policy'));

  return page(plan, status, h('div.card.stack',
    h('div.row.between.wrap', h('h3', plan.kind === 'paid' ? 'Change your plan' : 'Pick a plan'), periodPick),
    people,
    err,
    grid,
    h('div.row.wrap', { style: { gap: '6px' } }, manage),
    fine));
}

// In a web browser: plans are picked in the phone app.
function getTheApp() {
  const links = store.config.stores || {};
  return h('div.card.stack',
    h('h3', 'Pick a plan in the app'),
    h('p', 'Plans are bought in the ReedScheduling app on your phone. Open it, sign in, then go to Settings > Plan and billing.'),
    links.apple || links.google ? h('div.row.wrap', { style: { gap: '8px' } },
      links.apple ? h('a.btn', { href: links.apple, target: '_blank' }, 'Get it on the App Store') : null,
      links.google ? h('a.btn', { href: links.google, target: '_blank' }, 'Get it on Google Play') : null) : null);
}

function statusCard(ic, title, text, tone) {
  return h('div.card.plan-status', { class: `tone-${tone}` },
    h('div.row', { style: { gap: '14px', alignItems: 'flex-start' } },
      h('div.ico-round', icon(ic)),
      h('div.grow', h('h3', title), h('p.small', { style: { marginTop: '4px', color: 'var(--ink-2)' } }, text))));
}

function page(plan, status, body) {
  const locked = !plan.active;
  const extras = locked ? h('div.row.wrap', { style: { gap: '6px' } },
    store.businesses.length > 1 ? h('button.btn.ghost.sm', {
      type: 'button',
      onclick: (e) => popMenu(e.currentTarget, store.businesses.filter((b) => b.id !== store.biz.business.id).map((b) => ({
        icon: 'store', label: b.name, onClick: async () => { await loadBusiness(b.id); window.dispatchEvent(new Event('app:biz')); go('/home'); },
      }))),
    }, icon('swap'), 'Switch business') : null,
    h('a.btn.ghost.sm', { href: '/settings' }, icon('settings'), 'Settings'),
    h('button.btn.ghost.sm', { type: 'button', onclick: signOut }, icon('logout'), 'Sign out')) : null;
  return h('div.billing-page',
    h('div.page-head', h('div', h('h1', 'Plan and billing'), h('p', locked ? 'Pick up right where you left off.' : 'Your plan and how you pay.'))),
    h('div.stack.loose.stagger', status, body, extras));
}
