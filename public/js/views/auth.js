import {
  h, icon, api, store, busy, errorBox, field, afterSignIn, go, install, runInstall, signOut,
} from '../lib.js';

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

function authLayout(children, { headline, sub }) {
  return h('div.auth-wrap',
    h('div.auth-art',
      h('div.blob', { style: { width: '420px', height: '420px', right: '-140px', bottom: '-160px' } }),
      h('div.blob', { style: { width: '180px', height: '180px', left: '-60px', top: '30%' } }),
      h('a.brand', { href: '/' }, h('img', { src: '/icons/icon-white.svg', alt: '' }), store.config.appName),
      h('div', { style: { position: 'relative' } }, h('h2', headline), h('p', sub)),
      h('div.small', { style: { opacity: '.8', position: 'relative' } }, 'Made for small teams who just want the schedule to make sense.')),
    h('div.auth-form', h('div.inner.stagger', brand('.auth-mobile-brand'), ...children)));
}

/* ---------- Landing ---------- */

export function landing() {
  const installBtn = h('button.btn.ghost', { type: 'button', onclick: runInstall }, icon('download'), 'Install app');
  const sync = () => installBtn.classList.toggle('hide', !install.available);
  install.listeners.add(sync);
  sync();

  const row = (c, day, time, role) => h('div.pp-row', h('div.bar', { style: { '--c': `var(--c-${c})` } }),
    h('div.grow', h('div.bold', day), h('div.small.muted', time)), h('span.role-tag', { style: { '--c': `var(--c-${c})` } }, role));

  const phone = h('div.preview-phone', { 'aria-hidden': 'true' },
    h('div.pp-head', h('div', h('div.tiny.muted.bold', 'THIS WEEK'), h('div.bold', 'Hi Sam!')), h('div.avatar.sm', { style: { '--c': 'var(--c-coral)' } }, 'S')),
    h('div.pp-next', h('div.small.bold', { style: { opacity: '.85' } }, 'Your next shift'), h('div.t', 'Tomorrow'), h('div.bold', '9am – 5pm · Front desk')),
    row('teal', 'Wednesday', '9am – 5pm', 'Front desk'),
    row('coral', 'Friday', '2pm – 10pm', 'Closing'),
    row('sun', 'Saturday', '10am – 4pm', 'Barista'));

  const feature = (ic, bg, fg, title, text) => h('div.feature',
    h('div.ico', { style: { background: bg, color: fg } }, icon(ic)), h('h3', title), h('p', text));

  return h('div.landing',
    h('div.landing-top', brand(), h('div.row', installBtn, h('a.btn.sm', { href: '/login' }, 'Sign in'))),
    h('section.landing-hero',
      h('div.stagger',
        h('h1', 'Schedules your team will ', h('em', 'actually', h('span', { html: '<svg viewBox="0 0 200 14" preserveAspectRatio="none"><path d="M3 10c40-6 120-9 194-4" fill="none" stroke="#ffc74a" stroke-width="5" stroke-linecap="round"/></svg>' })), ' check.'),
        h('p.lead', 'Set up your business, build shifts from simple templates, and send everyone their week by email. Works great on phones and computers.'),
        h('div.row.wrap', { style: { gap: '12px' } },
          h('a.btn.primary.lg', { href: '/signup' }, 'Get started free', icon('right')),
          h('a.btn.lg', { href: '/login' }, 'I have an account'))),
      phone),
    h('section.landing-features.stagger',
      feature('layers', 'var(--teal-50)', 'var(--teal-700)', 'Templates save time', 'Make an "Opening" or "Closing" shift once, then drop it on anyone, any day.'),
      feature('mail', 'var(--coral-50)', '#c4513a', 'Everyone gets the memo', 'Publish the week and each person gets their own schedule by email.'),
      feature('phone', 'var(--sun-50)', '#a06c00', 'On every device', 'Install it on a phone or computer like a regular app. No app store needed.')));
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
  ], { headline: 'Good to see you again.', sub: 'Your shifts are right where you left them.' });
}

/* ---------- Sign up ---------- */

export function signup({ query }) {
  const err = errorBox();
  const name = h('input.input', { autocomplete: 'name', required: true, placeholder: 'Your name' });
  const email = h('input.input', { type: 'email', autocomplete: 'email', required: true, inputmode: 'email', placeholder: 'you@example.com' });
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
    h('h1', 'Let’s get you set up'),
    h('p.sub', 'It’s free and takes about a minute.'),
    form,
    h('p.form-note', { style: { marginTop: '18px' } },
      h('b', 'Joining a team? '), 'Sign up with the same email your manager used and you’ll be added automatically.'),
    h('p.center.muted', { style: { marginTop: '18px' } }, 'Already have an account? ', h('a', { href: `/login${location.search}` }, 'Sign in')),
  ], { headline: 'Scheduling that feels easy.', sub: 'Set up your business, add your team, and get everyone on the same page.' });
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
    h('p.sub', 'No worries. We’ll email you a link to make a new one.'),
    box,
    h('p.center.muted', { style: { marginTop: '22px' } }, h('a', { href: '/login' }, 'Back to sign in')),
  ], { headline: 'It happens to everyone.', sub: 'We’ll get you back in quickly.' });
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

  return authLayout([h('h1', 'Choose a new password'), h('p.sub', 'Make it something you’ll remember.'), form],
    { headline: 'Almost there.', sub: 'Pick a new password and you’re back in.' });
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
    ], { headline: 'Hmm.', sub: 'That invite isn’t active anymore.' });
  }

  const art = { headline: `${invite.business} is waiting for you.`, sub: 'Join to see your shifts any time and get your schedule by email.' };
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
      ], art);
    }
    const btn = h('button.btn.primary.lg.block', { type: 'button', onclick: () => accept({}, btn) }, 'Join the team');
    return authLayout([title, h('p.sub', `You’re signed in as ${store.user.email}.`), err, btn], art);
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
    ], art);
  }

  const name = h('input.input', { autocomplete: 'name', required: true, value: invite.name });
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters' });
  const submit = h('button.btn.primary.lg.block', { type: 'submit' }, 'Create account and join');
  return authLayout([
    title,
    h('p.sub', 'Just pick a password and you’re in.'),
    h('form.stack', { onsubmit: (e) => { e.preventDefault(); accept({ name: name.value, password: pw.input.value }, submit); } },
      err, field('Your name', name), field('Email', emailBox), field('Create a password', pw), submit),
  ], art);
}
