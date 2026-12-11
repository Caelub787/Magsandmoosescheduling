import {
  h, icon, api, store, isManager, busy, errorBox, field, toggle, segmented, toast, avatar, confirmDialog, copyText,
  install, runInstall, signOut, go, browserZone,
  sheet,
} from '../lib.js';
import { isApp, pushPermission, turnOnPush } from '../native.js';

export async function settingsView({ onLive }) {
  // Never redraw this page on its own, so nothing you're typing gets wiped out.
  onLive(() => {});
  const biz = store.biz;
  const manager = isManager();
  const owner = biz.me.access === 'owner';

  /* Profile */
  const pErr = errorBox();
  const name = h('input.input', { value: store.user.name, maxlength: 80, autocomplete: 'name' });
  const pSave = h('button.btn.primary.sm', { type: 'submit' }, 'Save');
  const profile = h('form.card', {
    onsubmit: (e) => {
      e.preventDefault();
      busy(pSave, async () => {
        pErr.clear();
        try {
          const res = await api('/me', { method: 'PATCH', body: { name: name.value } });
          store.user = res.user;
          toast('Saved');
          window.dispatchEvent(new Event('app:biz'));
        } catch (ex) { pErr.show(ex.message); }
      });
    },
  },
  h('div.card-title', h('h3', icon('user'), 'Your profile')),
  h('div.stack',
    h('div.row', avatar({ ...biz.me, name: store.user.name }, 'lg'), h('div.grow', h('div.bold', store.user.name), h('div.small.muted', store.user.email))),
    pErr,
    field('Your name', name),
    h('div.row.end', pSave)));

  /* Notifications */
  const notify = h('div.card',
    h('div.card-title', h('h3', icon('bell'), 'Notifications')),
    h('div.setting-row',
      h('div', h('div.bold', 'Email me my schedule'), h('div.small.muted', 'When a new week is posted or your shifts change.')),
      toggle(store.user.email_notifications, async (on) => {
        try {
          const res = await api('/me', { method: 'PATCH', body: { email_notifications: on } });
          store.user = res.user;
          toast(on ? 'You’ll get schedule emails' : 'Schedule emails turned off');
        } catch (ex) { toast(ex.message, { error: true }); }
      }, 'Email me my schedule')),
    isApp ? pushRow() : null);

  // Phone notifications, only in the iPhone app.
  function pushRow() {
    const note = h('div.small.muted', 'Schedule changes, time off answers and shift reminders.');
    const row = h('div.setting-row', h('div', h('div.bold', 'Phone notifications'), note));
    pushPermission().then((state) => {
      if (state === 'denied') {
        note.textContent = 'Turned off for this app in your iPhone’s Settings. Turn them on there first.';
        return;
      }
      row.append(toggle(store.user.push_notifications !== false && state === 'granted', async (on) => {
        try {
          if (on && (await turnOnPush()) !== 'granted') { toast('Notifications are off in your iPhone’s Settings.', { error: true }); return; }
          const res = await api('/me', { method: 'PATCH', body: { push_notifications: on } });
          store.user = res.user;
          toast(on ? 'Phone notifications on' : 'Phone notifications off');
        } catch (ex) { toast(ex.message, { error: true }); }
      }, 'Phone notifications'));
    });
    return row;
  }

  /* Password */
  const wErr = errorBox();
  const cur = h('input.input', { type: 'password', autocomplete: 'current-password' });
  const nxt = h('input.input', { type: 'password', autocomplete: 'new-password', minlength: 8, placeholder: 'At least 8 characters' });
  const wSave = h('button.btn.sm', { type: 'submit' }, 'Change password');
  const password = h('form.card', {
    onsubmit: (e) => {
      e.preventDefault();
      busy(wSave, async () => {
        wErr.clear();
        try {
          await api('/me/password', { method: 'POST', body: { current: cur.value, password: nxt.value } });
          cur.value = '';
          nxt.value = '';
          toast('Password changed');
        } catch (ex) { wErr.show(ex.message); }
      });
    },
  },
  h('div.card-title', h('h3', icon('lock'), 'Password')),
  h('div.stack', wErr, field('Current password', cur), field('New password', nxt), h('div.row.end', wSave)));

  /* Install */
  const installCard = h('div.card.install-card',
    h('div.row', { style: { alignItems: 'flex-start', gap: '14px' } },
      h('div.ico', h('img', { src: '/icons/icon.svg', alt: '' })),
      h('div.grow.stack.tight',
        h('h3', 'Get the app'),
        h('p.small', { style: { color: 'var(--ink-2)' } }, 'Install it on your phone or computer so it opens like a regular app, right from your home screen.'),
        h('div', h('button.btn.primary.sm', { type: 'button', onclick: runInstall }, icon('download'), 'Install')))));
  const syncInstall = () => installCard.classList.toggle('hide', isApp || !install.available);
  install.listeners.add(syncInstall);
  syncInstall();

  /* Calendar */
  const calUrl = biz.me.calendar_url;
  const calendar = calUrl ? h('div.card',
    h('div.card-title', h('h3', icon('calendar'), 'Calendar sync')),
    h('p.small.muted', { style: { marginBottom: '12px' } }, 'Add this link to Google Calendar (Other calendars → From URL), Apple Calendar or Outlook and your shifts will show up there too. Keep it private.'),
    h('div.copy-box', h('input.input', { value: calUrl, readonly: true, onfocus: (e) => e.target.select() }),
      h('button.btn.icon', { type: 'button', 'aria-label': 'Copy calendar link', onclick: () => copyText(calUrl, 'Calendar link copied') }, icon('copy')))) : null;

  /* Business */
  let business = null;
  if (manager) {
    const bErr = errorBox();
    const bName = h('input.input', { value: biz.business.name, maxlength: 80 });
    let weekStart = biz.business.week_start;
    let reminder = biz.business.reminder_hours || 0;
    const bSave = h('button.btn.primary.sm', { type: 'submit' }, 'Save');
    business = h('form.card', {
      onsubmit: (e) => {
        e.preventDefault();
        busy(bSave, async () => {
          bErr.clear();
          try {
            const res = await api(`/b/${biz.business.id}`, {
              method: 'PATCH',
              body: { name: bName.value, week_start: weekStart, reminder_hours: reminder || null, ...(biz.business.timezone ? {} : { timezone: browserZone() }) },
            });
            biz.business = res.business;
            const entry = store.businesses.find((b) => b.id === res.business.id);
            if (entry) entry.name = res.business.name;
            toast('Business saved');
            window.dispatchEvent(new Event('app:biz'));
          } catch (ex) { bErr.show(ex.message); }
        });
      },
    },
    h('div.card-title', h('h3', icon('store'), 'Your business')),
    h('div.stack',
      bErr,
      field('Business name', bName),
      h('div.field', h('div.label', 'Week starts on'), h('div', segmented([[0, 'Sunday'], [1, 'Monday']], weekStart, (v) => { weekStart = v; }))),
      h('div.field', h('div.label', 'Shift reminder emails'),
        h('div', segmented([[0, 'Off'], [12, '12 hours before'], [24, '24 hours before']], reminder, (v) => { reminder = v; })),
        h('div.hint', `Everyone gets an email before each published shift. People who turned off schedule emails won’t get them.${biz.business.timezone ? ` Times are in ${biz.business.timezone.replace(/_/g, ' ')}.` : ''}`))),
    h('div.row.between', { style: { marginTop: '16px' } },
      owner ? h('button.btn.danger.sm', {
        type: 'button',
        onclick: async () => {
          if (!await confirmDialog({ title: `Delete ${biz.business.name}?`, text: 'This deletes the whole business: every shift, template, role and team member. This can’t be undone.', ok: 'Delete everything', danger: true })) return;
          try {
            const res = await api(`/b/${biz.business.id}`, { method: 'DELETE' });
            store.businesses = res.businesses;
            store.biz = null;
            localStorage.removeItem('bizId');
            toast('Business deleted');
            go(store.businesses.length ? '/home' : '/setup', { replace: true });
          } catch (ex) { toast(ex.message, { error: true }); }
        },
      }, 'Delete business') : h('span'),
      bSave));
  }

  /* Email status (managers only) */
  const emailNote = manager && !biz.emailReady ? h('div.card', { style: { background: 'var(--sun-50)', border: '0' } },
    h('div.card-title', h('h3', icon('mail'), 'Email isn’t set up yet')),
    h('p.small', { style: { color: 'var(--ink-2)' } },
      'The app works fine, but nobody gets emails until a free Brevo key is added on the server. The README has step by step directions. Until then you can copy invite links from the Team page.')) : null;

  const leave = !owner ? h('button.btn.danger.sm', {
    type: 'button',
    onclick: async () => {
      if (!await confirmDialog({ title: `Leave ${biz.business.name}?`, text: 'You won’t see this schedule anymore. A manager can invite you again.', ok: 'Leave', danger: true })) return;
      try {
        const res = await api(`/b/${biz.business.id}/leave`, { method: 'POST', body: {} });
        store.businesses = res.businesses;
        store.biz = null;
        localStorage.removeItem('bizId');
        go(store.businesses.length ? '/home' : '/setup', { replace: true });
      } catch (ex) { toast(ex.message, { error: true }); }
    },
  }, 'Leave this business') : null;

  // Managers don't have Availability in the phone tab bar, so link it here.
  const myAvail = manager ? h('a.card.link-card', { href: '/availability' },
    h('div.row', { style: { gap: '14px' } },
      h('div.ico-round', icon('clock')),
      h('div.grow', h('div.bold', 'Your availability'), h('div.small.muted', 'When you can work, hours you’d like and time off.')),
      h('span.muted', icon('right')))) : null;

  // Plan and billing: the owner changes it, managers can see it.
  const plan = biz.plan;
  const planText = !plan ? '' : plan.kind === 'trial' ? `Free trial, ${plan.days_left} ${plan.days_left === 1 ? 'day' : 'days'} left`
    : plan.kind === 'paid' ? 'Your plan is active' : plan.kind === 'free' ? 'Free for this business' : 'Pick a plan to keep going';
  const planCard = manager && plan ? h('a.card.link-card', { href: '/billing' },
    h('div.row', { style: { gap: '14px' } },
      h('div.ico-round', icon('card')),
      h('div.grow', h('div.bold', 'Plan and billing'), h('div.small.muted', planText)),
      h('span.muted', icon('right')))) : null;

  const deleteBtn = h('button.btn.ghost.block.danger-text', { type: 'button', onclick: deleteAccount }, icon('trash'), 'Delete my account');

  const account = h('div.card',
    h('div.stack.tight',
      h('button.btn.block', { type: 'button', onclick: signOut }, icon('logout'), 'Sign out'),
      store.user.can_create ? h('a.btn.ghost.block', { href: '/setup?new=1' }, icon('plus'), 'Start another business') : null,
      store.user.admin ? h('a.btn.ghost.block', { href: '/admin' }, icon('shield'), 'Site admin') : null,
      leave,
      deleteBtn));

  return h('div',
    h('div.page-head', h('div', h('h1', manager ? 'Settings' : 'Me'), h('p', 'Your account and how the app works for you.'))),
    h('div.settings-grid',
      h('div.col.stagger', planCard, myAvail, profile, notify, password),
      h('div.col.stagger', installCard, emailNote, business, calendar, account)));
}

// Delete the account for good (Apple requires apps to offer this).
function deleteAccount() {
  const owned = store.businesses.filter((b) => b.access === 'owner');
  const err = errorBox();
  const pw = h('input.input', { type: 'password', autocomplete: 'current-password' });
  const go2 = h('button.btn.danger', { type: 'submit', form: 'delete-account' }, 'Delete my account');
  const s = sheet({
    title: 'Delete your account?',
    body: h('form.stack', {
      id: 'delete-account',
      onsubmit: (e) => {
        e.preventDefault();
        busy(go2, async () => {
          err.clear();
          try {
            await api('/me/delete', { method: 'POST', body: { password: pw.value } });
            s.close();
            localStorage.clear();
            store.user = null;
            store.businesses = [];
            store.biz = null;
            window.dispatchEvent(new Event('app:signedout'));
            toast('Your account was deleted');
            go('/', { replace: true });
          } catch (ex) { err.show(ex.message); }
        });
      },
    },
    h('p', 'This removes your account and everything in it right away. It can’t be undone.'),
    owned.length ? h('div.form-note.warn', `You own ${owned.map((b) => b.name).join(', ')}. ${owned.length === 1 ? 'That business' : 'Those businesses'} and ${owned.length === 1 ? 'its' : 'their'} whole schedule will be deleted too, for everyone. Any plan paid on the website is canceled. If you pay through Apple, also cancel in your iPhone’s Settings > your name > Subscriptions.`) : null,
    err,
    field('Type your password to confirm', pw)),
    foot: [h('button.btn.ghost', { type: 'button', onclick: () => s.close() }, 'Keep my account'), go2],
  });
}
