import {
  h, icon, api, store, busy, errorBox, field, afterSignIn, go, install, runInstall, signOut,
} from '../lib.js';
import { isApp } from '../native.js';

const brand = (cls = '') => h(`a.brand${cls}`, { href: '/' }, h('img', { src: '/icons/icon.svg', alt: '' }), store.config.appName);

function passwordInput(attrs = {}) {
  const input = h('input.input', { type: 'password', autocomplete: 'current-password', required: true, minlength: 8, ...attrs, style: { paddingRight: '52px' } });
  const btn = h('button.btn.icon.ghost.sm', {
    type: 'button', 'aria-label': 'Show password',
    style: { position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' },
    onclick: () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.replaceChildren(icon(show ? 'eyeoff' : 'eye'));
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    },
  }, icon('eye'));
  const wrap = h('div', { style: { position: 'relative' } }, input, btn);
  wrap.input = input;
  return wrap;
}

function authLayout(children) {
  return h('div.auth-plain',
    h('header.auth-top', brand()),
    h('main.auth-box', ...children));
}

/* ---------- Landing ---------- */

export function landing() {
  const installLink = h('button.link-btn', { type: 'button', onclick: runInstall }, 'Install the app');
  const sync = () => installLink.classList.toggle('hide', isApp || !install.available);
  install.listeners.add(sync);
  sync();

  // A small, honest picture of the real schedule screen.
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
  const people = [
    ['Mia', 'blue', ['9 – 5', '9 – 5', null, '9 – 5', '12 – 8']],
    ['Jordan', 'coral', [null, '7 – 3', '7 – 3', '7 – 3', null]],
    ['Sam', 'leaf', ['3 – 11', null, '3 – 11', null, '3 – 11']],
  ];
  const demo = h('div.demo', { 'aria-hidden': 'true' },
    h('div.demo-head', h('span.bold', 'Week of Dec 7'), h('span.pill.teal', h('span.dot'), 'Published')),
    h('div.demo-grid',
      h('div'), days.map((d) => h('div.demo-day', d)),
      people.map(([name, c, shifts]) => [
        h('div.demo-name', h('span.avatar.sm', { style: { '--c': `var(--c-${c})` } }, name[0]), name),
        shifts.map((t) => h('div.demo-cell', t ? h('span.demo-chip', { style: { '--c': `var(--c-${c})` } }, t) : null)),
      ])));

  return h('div.landing2',
    h('header.landing2-top', brand(), h('a', { href: '/login' }, 'Sign in')),
    h('main.landing2-main',
      h('div.landing2-copy',
        h('h1', 'Work schedules for small teams'),
        h('p', 'Build the week from the shifts you use all the time, post it, and everyone gets their hours by email. They can check it on their phone whenever they need to.'),
        h('div.row.wrap', { style: { gap: '16px', marginTop: '26px' } },
          h('a.btn.primary', { href: '/signup' }, 'Create an account'),
          h('a', { href: '/login' }, 'Sign in')),
        // Prices only on the website (the iPhone app shows Apple's prices on its own plan page).
        isApp ? null : h('p.small', { style: { marginTop: '22px', color: 'var(--ink-2)' } },
          h('b', `Free for ${store.config.trialDays || 3} days`), ', no card needed. Then plans start at $25 a month.'),
        h('p.small.muted', { style: { marginTop: '14px' } },
          'Got an invite from your manager? Use the link in that email, or create an account with the same email address.')),
      demo),
    h('footer.landing2-foot', h('span', store.config.appName),
      h('span.row', { style: { gap: '14px' } }, h('a', { href: '/privacy', target: '_blank' }, 'Privacy'), h('a', { href: '/terms', target: '_blank' }, 'Terms'), h('a', { href: '/support', target: '_blank' }, 'Support'), installLink)));
}

/* ---------- Sign in ---------- */

export function login({ query }) {
  const err = errorBox();
  const email = h('input.input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email', placeholder: 'you@example.com' });
  const pw = passwordInput();
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Sign in');
  const form = h('form.stack', {
    onsubmit: (e) => {
      e.preventDefault();
      err.clear();
      busy(submit, async () => {
        try {
          const data = await api('/auth/login', { method: 'POST', body: { email: email.value, password: pw.input.value } });
          afterSignIn(data, query.get('next'));
        } catch (ex) { err.show(ex.message); }
      });
    },
  },
  err,
  field('Email', email),
  field('Password', pw),
  h('div.row.end', h('a.small', { href: '/forgot' }, 'Forgot your password?')),
  submit);

  return authLayout([
    h('h1', 'Welcome back'),
    h('p.sub', 'Sign in to see your schedule.'),
    form,
    h('p.center.muted', { style: { marginTop: '22px' } }, 'New here? ', h('a', { href: `/signup${location.search}` }, 'Create an account')),
  ]);
}

/* ---------- Sign up ---------- */

export function signup({ query }) {
  const err = errorBox();
  const name = h('input.input', { autocomplete: 'name', required: true, placeholder: 'Your name' });
  const email = h('input.input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email', placeholder: 'you@example.com', value: query.get('email') || '' });
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters' });
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Create my account');
  const form = h('form.stack', {
    onsubmit: (e) => {
      e.preventDefault();
      err.clear();
      busy(submit, async () => {
        try {
          const data = await api('/auth/signup', { method: 'POST', body: { name: name.value, email: email.value, password: pw.input.value } });
          afterSignIn(data, query.get('next'));
        } catch (ex) { err.show(ex.message); }
      });
    },
  },
  err,
  field('Your name', name),
  field('Email', email),
  field('Password', pw),
  submit);

  return authLayout([
    h('h1', 'Create your account'),
    h('p.sub', `If you were invited to a team, you’ll go straight to it. Setting up your own business? You’ll do that next, with a free ${store.config.trialDays || 3} day trial.`),
    form,
    h('p.form-note', { style: { marginTop: '18px' } },
      h('b', 'Joining a team? '), 'Sign up with the same email your manager used and you’ll be added automatically.'),
    h('p.center.muted', { style: { marginTop: '18px' } }, 'Already have an account? ', h('a', { href: `/login${location.search}` }, 'Sign in')),
  ]);
}

/* ---------- Forgot / reset password ---------- */

export function forgot() {
  const err = errorBox();
  const email = h('input.input', { type: 'email', autocomplete: 'email', required: true, placeholder: 'you@example.com' });
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Send me a reset link');
  const box = h('div.stack');
  const form = h('form.stack', {
    onsubmit: (e) => {
      e.preventDefault();
      err.clear();
      busy(submit, async () => {
        try {
          await api('/auth/forgot', { method: 'POST', body: { email: email.value } });
          box.replaceChildren(h('div.card.center.stack', { style: { animation: 'pop .4s var(--ease)' } },
            h('div', { style: { color: 'var(--teal-500)', margin: '0 auto' } }, icon('mail')),
            h('h3', 'Check your email'),
            h('p.muted', `If there’s an account for ${email.value}, a reset link is on its way. It works for one hour.`)));
        } catch (ex) { err.show(ex.message); }
      });
    },
  }, err, field('Email', email), submit);
  box.append(form);

  return authLayout([
    h('h1', 'Forgot your password?'),
    h('p.sub', 'Enter your email and we’ll send you a link to make a new one.'),
    box,
    h('p.center.muted', { style: { marginTop: '22px' } }, h('a', { href: '/login' }, 'Back to sign in')),
  ]);
}

export function reset({ params }) {
  const err = errorBox();
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters' });
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Save new password');
  const form = h('form.stack', {
    onsubmit: (e) => {
      e.preventDefault();
      err.clear();
      busy(submit, async () => {
        try {
          await api('/auth/reset', { method: 'POST', body: { token: params.token, password: pw.input.value } });
          const me = await api('/me');
          afterSignIn(me);
        } catch (ex) { err.show(ex.message); }
      });
    },
  }, err, field('New password', pw), submit);

  return authLayout([h('h1', 'Choose a new password'), h('p.sub', 'At least 8 characters.'), form]);
}

/* ---------- Accept an invite ---------- */

export async function join({ params }) {
  let invite;
  try {
    invite = await api(`/invites/${encodeURIComponent(params.token)}`);
  } catch (ex) {
    return authLayout([
      h('h1', 'This link has expired'),
      h('p.sub', ex.message),
      h('div.stack',
        h('a.btn.primary.lg.block', { href: '/login' }, 'Sign in'),
        h('p.muted.small.center', 'If you already joined, just sign in with the same email.')),
    ]);
  }

  const title = h('h1', `Join ${invite.business}`);
  const err = errorBox();

  const accept = async (body, btn) => busy(btn, async () => {
    err.clear();
    try {
      await api(`/invites/${encodeURIComponent(params.token)}/accept`, { method: 'POST', body });
      const me = await api('/me');
      afterSignIn(me, '/home');
    } catch (ex) { err.show(ex.message); }
  });

  if (store.user) {
    if (store.user.email !== invite.email) {
      return authLayout([
        title,
        h('p.sub', `This invite is for ${invite.email}, but you’re signed in as ${store.user.email}.`),
        h('button.btn.primary.lg.block', { type: 'button', onclick: async () => { await signOut(); go(`/join/${params.token}`); } }, 'Sign out and continue'),
      ]);
    }
    const btn = h('button.btn.primary.lg.block', { type: 'button', onclick: () => accept({}, btn) }, 'Join the team');
    return authLayout([title, h('p.sub', `You’re signed in as ${store.user.email}.`), err, btn]);
  }

  const emailBox = h('input.input', { type: 'email', value: invite.email, readonly: true, style: { background: 'var(--bg)' } });
  if (invite.hasAccount) {
    const pw = passwordInput();
    const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Sign in and join');
    return authLayout([
      title,
      h('p.sub', 'You already have an account. Sign in to join the team.'),
      h('form.stack', { onsubmit: (e) => { e.preventDefault(); accept({ password: pw.input.value }, submit); } },
        err, field('Email', emailBox), field('Password', pw),
        h('div.row.end', h('a.small', { href: '/forgot' }, 'Forgot your password?')), submit),
    ]);
  }

  const name = h('input.input', { autocomplete: 'name', required: true, value: invite.name });
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters' });
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Create account and join');
  return authLayout([
    title,
    h('p.sub', 'Just pick a password and you’re in.'),
    h('form.stack', { onsubmit: (e) => { e.preventDefault(); accept({ name: name.value, password: pw.input.value }, submit); } },
      err, field('Your name', name), field('Email', emailBox), field('Create a password', pw), submit),
  ]);
}
