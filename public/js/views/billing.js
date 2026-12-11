import {
  h, icon, api, store, busy, errorBox, segmented, toast, loadBusiness, fmtDate, go, signOut, popMenu,
} from '../lib.js';
import { isApp, appleProducts, appleBuy, appleRestore, appleManage } from '../native.js';

const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const dateOf = (ts) => fmtDate(new Date(ts).toISOString().slice(0, 10), 'md');

// Plan and billing. The owner picks or changes the plan here. Everyone else can see what it is.
// Also shown in place of every page once the trial is over without a plan.
export async function billingView({ query, refresh, onLive }) {
  const bid = store.biz.business.id;
  const owner = store.biz.me.access === 'owner';
  let data = await api(`/b/${bid}/billing`);
  const plan = data.plan;
  onLive(async () => { await loadBusiness(bid).catch(() => {}); refresh(); });

  // Back from paying on the website: wait a moment for the payment to be confirmed.
  if (query.get('paid') === '1' && plan.kind !== 'paid') {
    const wait = h('div.card.center.stack', h('div.spinner'), h('h3', 'Finishing up…'), h('p.small.muted', 'Confirming your payment. This only takes a few seconds.'));
    (async () => {
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const d = await api(`/b/${bid}/billing`).catch(() => null);
        if (d?.plan.kind === 'paid') break;
      }
      await loadBusiness(bid).catch(() => {});
      history.replaceState({}, '', '/billing');
      refresh();
    })();
    return h('div', h('div.page-head', h('div', h('h1', 'Plan and billing'))), wait);
  }
  if (query.get('paid') === '1') { history.replaceState({}, '', '/billing'); toast('You’re all set. Thanks!'); }

  const tierName = (k) => data.tiers.find((t) => t.key === k)?.name || 'Your';
  const err = errorBox();

  /* Where things stand */
  let status;
  if (plan.kind === 'free') {
    status = statusCard('sparkle', 'Free for this business', 'This business doesn’t need a plan. Enjoy!', 'teal');
  } else if (plan.kind === 'trial') {
    status = statusCard('sparkle', `Free trial: ${plan.days_left} ${plan.days_left === 1 ? 'day' : 'days'} left`,
      `Everything works during the trial. Pick a plan any time before ${dateOf(plan.trial_ends_at)} to keep going.`, 'sun');
  } else if (plan.kind === 'paid') {
    const how = plan.source === 'apple' ? 'Paid through Apple' : isApp ? 'Managed outside the app' : 'Paid by card';
    const when = plan.cancels ? `Ends ${dateOf(plan.ends_at)}` : `Renews ${dateOf(plan.ends_at)}`;
    status = statusCard('check', `${tierName(plan.tier)} plan, ${plan.period === 'yearly' ? 'yearly' : 'monthly'}`,
      `${how} · ${when}${plan.late ? ' · There’s a problem with the last payment, please check it.' : ''}`, plan.late ? 'coral' : 'teal');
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

  /* Picking a plan */
  let period = plan.kind === 'paid' && plan.period ? plan.period : 'monthly';
  const grid = h('div.plan-grid');
  const canAppleBuy = isApp && store.config.iap && data.apple;
  let apple = null; // product id -> Apple product

  if (isApp && !canAppleBuy) {
    return page(plan, status, h('div.card', h('p', 'Plans can’t be changed in the app right now. Please try again later.')));
  }
  if (!isApp && !data.stripe) {
    return page(plan, status, h('div.card', h('p', 'Card payments aren’t set up yet. Please check back soon.')));
  }

  function priceOf(t) {
    if (canAppleBuy) {
      const p = apple?.get(t.apple[period]);
      return p ? { main: p.priceString, per: period === 'yearly' ? '/year' : '/month' } : { main: '…', per: '' };
    }
    const cents = period === 'yearly' ? t.yearly : t.monthly;
    return { main: money(cents), per: period === 'yearly' ? '/year' : '/month', note: period === 'yearly' ? `That’s ${money(Math.round(t.yearly / 12))} a month` : null };
  }

  function drawGrid() {
    grid.replaceChildren(...data.tiers.map((t) => {
      const current = plan.kind === 'paid' && plan.tier === t.key && plan.period === period;
      const tooSmall = t.max !== null && data.people > t.max;
      const fits = data.fits === t.key;
      const price = priceOf(t);
      const btn = h('button.btn.block', {
        type: 'button',
        class: fits && !current ? 'primary' : '',
        disabled: current || tooSmall || (canAppleBuy && !apple?.get(t.apple[period])),
      }, current ? 'Your plan' : tooSmall ? 'Too small for your team' : plan.kind === 'paid' ? 'Switch to this' : 'Choose');
      btn.addEventListener('click', () => busy(btn, () => choose(t)));
      return h('div.plan-card', { class: [fits ? 'fits' : '', current ? 'current' : ''].join(' ') },
        fits ? h('div.plan-badge', 'Fits your team') : null,
        h('div.bold', t.name),
        h('div.small.muted', t.label),
        h('div.plan-price', h('span', price.main), h('span.per', price.per)),
        h('div.tiny.muted.plan-note', price.note || ' '),
        btn);
    }));
  }

  async function choose(t) {
    err.clear();
    try {
      if (canAppleBuy) {
        if (plan.kind === 'paid' && plan.source === 'stripe') throw new Error('This plan is managed outside the app. Cancel it there first to switch to paying through Apple.');
        const product = apple.get(t.apple[period]);
        if (!(await appleBuy(data.apple.userId, product))) return;
        await api(`/b/${bid}/billing/apple/sync`, { method: 'POST', body: {} });
        await loadBusiness(bid);
        toast('You’re all set. Thanks!');
        go('/home');
        return;
      }
      const res = await api(`/b/${bid}/billing/checkout`, { method: 'POST', body: { tier: t.key, period } });
      if (res.url) { location.href = res.url; return; }
      await loadBusiness(bid);
      toast(`Switched to ${t.name}`);
      refresh();
    } catch (ex) { err.show(ex.message); }
  }

  const periodPick = segmented([['monthly', 'Monthly'], ['yearly', 'Yearly (save 5%)']], period, (v) => { period = v; drawGrid(); });
  drawGrid();
  if (canAppleBuy) {
    appleProducts(data.apple.userId, data.tiers.flatMap((t) => [t.apple.monthly, t.apple.yearly]))
      .then((m) => { apple = m; drawGrid(); })
      .catch((ex) => err.show(`Couldn’t load prices from Apple. ${ex.message || ''}`));
  }

  /* Managing what they have */
  const manage = [];
  if (canAppleBuy) {
    manage.push(h('button.btn.ghost.sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
      try {
        await appleRestore(data.apple.userId);
        const r = await api(`/b/${bid}/billing/apple/sync`, { method: 'POST', body: {} });
        await loadBusiness(bid);
        toast(r.plan.kind === 'paid' ? 'Purchases restored' : 'No purchases found for this business');
        refresh();
      } catch (ex) { err.show(ex.message); }
    }) }, icon('refresh'), 'Restore purchases'));
    if (plan.kind === 'paid' && plan.source === 'apple') {
      manage.push(h('button.btn.ghost.sm', { type: 'button', onclick: () => appleManage(data.apple.userId) }, icon('settings'), 'Manage or cancel'));
    }
  } else if (data.hasStripe) {
    manage.push(h('button.btn.ghost.sm', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
      try { location.href = (await api(`/b/${bid}/billing/portal`, { method: 'POST', body: {} })).url; } catch (ex) { err.show(ex.message); }
    }) }, icon('card'), 'Change card, receipts or cancel'));
  }

  const fine = canAppleBuy
    ? h('p.tiny.muted.plan-fine',
      'Payment is charged to your Apple ID when you confirm. Plans renew on their own unless you turn it off at least 24 hours before the end of the current period. Manage or cancel any time in your iPhone’s Settings. ',
      h('a', { href: '/terms', target: '_blank' }, 'Terms of use'), ' · ', h('a', { href: '/privacy', target: '_blank' }, 'Privacy policy'))
    : h('p.tiny.muted.plan-fine',
      'Plans renew on their own until you cancel. Cancel any time and keep using it until the end of what you paid for. ',
      h('a', { href: '/terms', target: '_blank' }, 'Terms of use'), ' · ', h('a', { href: '/privacy', target: '_blank' }, 'Privacy policy'));

  const appleNote = !canAppleBuy && plan.kind === 'paid' && plan.source === 'apple'
    ? h('p.form-note', 'You pay through Apple, so you can change or cancel the plan in the iPhone app.') : null;

  return page(plan, status, h('div.card.stack',
    h('div.row.between.wrap', h('h3', plan.kind === 'paid' ? 'Change your plan' : 'Pick a plan'), periodPick),
    people,
    err,
    appleNote,
    grid,
    manage.length ? h('div.row.wrap', { style: { gap: '6px' } }, manage) : null,
    fine));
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
