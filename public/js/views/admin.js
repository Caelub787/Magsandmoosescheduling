import {
  h, icon, api, store, toast, empty, go, fmtDate, toggle, busy,
} from '../lib.js';

const PLAN_NAMES = { small: 'Small team', medium: 'Growing team', large: 'Large team', huge: 'Huge team' };

function planPill(p) {
  if (p.kind === 'free') return h('span.pill.teal', h('span.dot'), p.launch ? 'Free for now' : 'Free');
  if (p.kind === 'trial') return h('span.pill.sun', h('span.dot'), `Trial, ${p.days_left}d left`);
  if (p.kind === 'paid') {
    return h('span.pill.teal', h('span.dot'),
      `${PLAN_NAMES[p.tier] || 'Paid'}, ${p.period === 'yearly' ? 'yearly' : 'monthly'}${p.source === 'google' ? ' (Google Play)' : ' (Apple)'}`);
  }
  return h('span.pill.coral', h('span.dot'), p.kind === 'ended' ? 'Plan ended' : 'Trial over');
}

// Only the site admin sees this page (the server also refuses everyone else).
export async function adminView({ refresh, onLive }) {
  if (!store.user.admin) { go('/home', { replace: true }); return h('div'); }
  onLive(() => {});
  const data = await api('/admin');
  const s = data.setup;

  const counts = {
    paid: data.businesses.filter((b) => b.plan.kind === 'paid').length,
    trial: data.businesses.filter((b) => b.plan.kind === 'trial').length,
  };

  // What's connected on the server, so it's easy to see what still needs a key.
  const check = (ok, label) => h('div.row', { style: { gap: '8px' } },
    h('span', { style: { color: ok ? 'var(--teal-600)' : 'var(--coral-600, #c2410c)' } }, icon(ok ? 'check' : 'x')), label);
  const setup = h('div.card',
    h('div.card-title', h('h3', icon('settings'), 'What’s connected')),
    h('div.stack.tight.small',
      check(s.apple && s.storeServer, 'Payments in the iPhone app (RevenueCat + Apple)'),
      check(s.google && s.storeServer, 'Payments in the Android app (RevenueCat + Google Play)'),
      check(s.pushApple, 'iPhone notifications (Apple push key)'),
      check(s.pushGoogle, 'Android notifications (Firebase)'),
      check(s.email, 'Emails (Brevo)')));

  const list = h('div.card.flush',
    h('div', { style: { padding: '18px 20px 6px' } },
      h('h3', `All businesses (${data.businesses.length})`),
      store.config.plans
        ? h('p.small.muted', `${counts.paid} paying · ${counts.trial} on a trial. Turn on Free to let a business use the app without paying.`)
        : h('p.small.muted', 'Plans are off until the store payment keys are added in Render, so every business is free for now. Once they’re added, every business gets a fresh 3 day trial.')),
    data.businesses.length ? h('div.list', data.businesses.map((b) => h('div.list-item.admin-biz',
      h('div.grow',
        h('div.title.ellipsis', b.name),
        h('div.sub.ellipsis', `${b.owner || 'No owner'}${b.owner_email ? ` · ${b.owner_email}` : ''} · ${b.people} ${b.people === 1 ? 'person' : 'people'} · since ${fmtDate(b.created_at.slice(0, 10), 'md')}`)),
      planPill(b.plan),
      b.plan.kind === 'trial' || b.plan.kind === 'trial_over' ? h('button.btn.ghost.sm', {
        type: 'button', title: 'Add 14 days to the free trial',
        onclick: (e) => busy(e.currentTarget, async () => {
          try {
            await api(`/admin/businesses/${b.id}/trial`, { method: 'POST', body: { days: 14 } });
            toast(`${b.name} got 14 more trial days`);
            refresh();
          } catch (ex) { toast(ex.message, { error: true }); }
        }),
      }, icon('plus'), '14 days') : null,
      h('label.row.small', { style: { gap: '6px', whiteSpace: 'nowrap' } }, 'Free',
        toggle(b.free_forever, async (on) => {
          try {
            await api(`/admin/businesses/${b.id}/free`, { method: 'POST', body: { free: on } });
            toast(on ? `${b.name} is free now` : `${b.name} needs a plan again`);
            refresh();
          } catch (ex) { toast(ex.message, { error: true }); }
        }, `Free for ${b.name}`)))))
      : h('div', empty({ pic: 'calendar', title: 'No businesses yet', text: '' })));

  return h('div',
    h('div.page-head', h('div', h('h1', 'Site admin'), h('p', 'Only you can see this page. Anyone can sign up and start a free trial. Your own businesses are always free.'))),
    h('div.stack.loose.stagger', setup, list));
}
