import {
  h, icon, api, store, busy, errorBox, field, segmented, loadBusiness, go, AUTO_COLORS, fmtTime, toast, signOut, browserZone, morph,
} from '../lib.js';

const ROLE_IDEAS = ['Cashier', 'Server', 'Cook', 'Barista', 'Front desk', 'Shift lead', 'Host', 'Stock', 'Cleaning', 'Manager'];
const TEMPLATE_IDEAS = [
  { name: 'Opening', start_time: '07:00', end_time: '15:00', break_minutes: 30, color: 'sun' },
  { name: 'Mid', start_time: '11:00', end_time: '19:00', break_minutes: 30, color: 'teal' },
  { name: 'Closing', start_time: '15:00', end_time: '23:00', break_minutes: 30, color: 'lavender' },
  { name: 'Full day', start_time: '09:00', end_time: '17:00', break_minutes: 60, color: 'sky' },
  { name: 'Morning', start_time: '08:00', end_time: '12:00', break_minutes: 0, color: 'coral' },
  { name: 'Afternoon', start_time: '12:00', end_time: '17:00', break_minutes: 0, color: 'leaf' },
];

export async function setupView({ query, onLive, refresh }) {
  const creatingAnother = query.get('new') === '1';
  const waiting = !store.user.can_create;
  // If a manager adds this person while they wait here, take them straight to their schedule.
  // If the site admin approves them, swap the waiting screen for setup.
  onLive(() => {
    if (!creatingAnother && store.businesses.length) go('/home');
    else if (waiting && store.user.can_create) refresh();
  });
  if (store.businesses.length && !creatingAnother) {
    go('/home', { replace: true });
    return h('div');
  }
  if (waiting) return waitingView(creatingAnother);

  const s = {
    step: 0,
    dir: 'fwd',
    bizId: null,
    name: '',
    weekStart: 0,
    roles: new Set(),
    customRoles: [],
    savedRoles: new Map(), // name -> id
    templates: new Set(),
    savedTemplates: false,
    invites: [{ name: '', email: '', role: '' }],
    sent: 0,
  };

  const STEPS = 4;
  const dots = h('div.dots');
  const card = h('div.wizard-card');
  const top = h('div.wizard-top',
    h('a.brand', { href: creatingAnother ? '/home' : '#', onclick: (e) => { if (!creatingAnother) e.preventDefault(); } },
      h('img', { src: '/icons/icon.svg', alt: '' }), store.config.appName),
    dots);
  const view = h('div.wizard', top, card);

  function draw() {
    dots.replaceChildren(...Array.from({ length: STEPS }, (_, i) => h('span', { class: i === s.step ? 'on' : i < s.step ? 'done' : '' })));
    dots.classList.toggle('hide', s.step >= STEPS);
    const steps = [stepBusiness, stepRoles, stepTemplates, stepInvite, stepDone];
    const content = steps[s.step]();
    content.classList.add(s.dir === 'fwd' ? 'step-fwd' : 'step-back');
    morph(card, () => card.replaceChildren(content));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  const next = () => { s.step++; s.dir = 'fwd'; draw(); };
  const back = () => { s.step--; s.dir = 'back'; draw(); };

  /* Step 1: the business */
  function stepBusiness() {
    const err = errorBox();
    const name = h('input.input', { value: s.name, placeholder: 'Like "Sunny Side Café"', required: true, maxlength: 80 });
    name.oninput = () => { s.name = name.value; };
    const ws = segmented([[0, 'Sunday'], [1, 'Monday']], s.weekStart, (v) => { s.weekStart = v; });
    const btn = h('button.btn.primary.lg', { type: 'submit' }, 'Next', icon('right'));
    const form = h('form', {
      onsubmit: (e) => {
        e.preventDefault();
        err.clear();
        busy(btn, async () => {
          try {
            const body = { name: s.name, week_start: s.weekStart, timezone: browserZone() };
            if (s.bizId) {
              await api(`/b/${s.bizId}`, { method: 'PATCH', body });
            } else {
              const res = await api('/businesses', { method: 'POST', body });
              s.bizId = res.business.id;
              store.businesses = res.businesses;
            }
            await loadBusiness(s.bizId);
            next();
          } catch (ex) { err.show(ex.message); }
        });
      },
    },
    h('h1', creatingAnother ? 'Let’s add another business' : `Hi ${store.user.name.split(' ')[0]}! What’s your business called?`),
    h('p.sub', 'This is what your team will see when they join.'),
    h('div.stack.loose',
      err,
      field('Business name', name),
      h('div.field', h('div.label', 'Your week starts on'), h('div', ws))),
    h('div.wizard-actions', creatingAnother ? h('a.btn.ghost', { href: '/home' }, 'Cancel') : h('span'), btn));

    if (creatingAnother) return form;
    return h('div', form,
      h('div.card', { style: { marginTop: '34px', background: 'var(--teal-50)', border: '0' } },
        h('div.stack.tight',
          h('h3', 'Here to join a team instead?'),
          h('p', { style: { color: 'var(--ink-2)' } }, 'Ask your manager to add ', h('b', store.user.email),
            '. Once they do, your schedule will show up here automatically.'),
          h('div.row.wrap', { style: { marginTop: '6px' } },
            h('button.btn.sm', {
              type: 'button',
              onclick: (e) => busy(e.currentTarget, async () => {
                const me = await api('/me');
                store.businesses = me.businesses;
                if (me.businesses.length) go('/home');
                else toast('No invite yet. Check back soon!');
              }),
            }, icon('refresh'), 'Check again'),
            h('button.btn.sm.ghost', { type: 'button', onclick: signOut }, 'Sign out')))));
  }

  /* Step 2: roles */
  function stepRoles() {
    const err = errorBox();
    const chips = h('div.row.wrap', { style: { gap: '8px' } });
    const drawChips = () => {
      const all = [...new Set([...ROLE_IDEAS, ...s.customRoles])];
      chips.replaceChildren(...all.map((r) => h('button.chip-choice', {
        type: 'button', class: s.roles.has(r) ? 'on' : '', 'aria-pressed': String(s.roles.has(r)),
        onclick: () => { s.roles.has(r) ? s.roles.delete(r) : s.roles.add(r); drawChips(); },
      }, icon(s.roles.has(r) ? 'check' : 'plus'), r)));
    };
    drawChips();
    const custom = h('input.input', { placeholder: 'Add your own…', maxlength: 40 });
    const addCustom = () => {
      const v = custom.value.trim();
      if (!v) return;
      if (!s.customRoles.includes(v) && !ROLE_IDEAS.includes(v)) s.customRoles.push(v);
      s.roles.add(v);
      custom.value = '';
      drawChips();
    };
    custom.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } };
    const btn = h('button.btn.primary.lg', { type: 'button' }, 'Next', icon('right'));
    btn.onclick = () => busy(btn, async () => {
      err.clear();
      try {
        let i = s.savedRoles.size;
        for (const r of s.roles) {
          if (s.savedRoles.has(r)) continue;
          const res = await api(`/b/${s.bizId}/roles`, { method: 'POST', body: { name: r, color: AUTO_COLORS[i++ % AUTO_COLORS.length] } });
          s.savedRoles.set(r, res.role.id);
        }
        await loadBusiness(s.bizId);
        next();
      } catch (ex) { err.show(ex.message); }
    });
    return h('div',
      h('h1', 'What jobs do people do?'),
      h('p.sub', 'Roles help everyone see who’s doing what. Pick a few, or add your own.'),
      h('div.stack.loose', err, chips,
        h('div.row', custom, h('button.btn', { type: 'button', onclick: addCustom }, 'Add'))),
      h('div.wizard-actions',
        h('button.btn.ghost', { type: 'button', onclick: back }, icon('left'), 'Back'),
        h('div.row', h('button.btn.ghost', { type: 'button', onclick: next }, 'Skip'), btn)));
  }

  /* Step 3: templates */
  function stepTemplates() {
    const err = errorBox();
    const grid = h('div.tpl-grid', { style: { gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' } });
    const drawGrid = () => grid.replaceChildren(...TEMPLATE_IDEAS.map((t, i) => {
      const on = s.templates.has(i);
      return h('button.card', {
        type: 'button', 'aria-pressed': String(on),
        style: {
          textAlign: 'left', padding: '14px 16px', cursor: 'pointer', transition: 'all .25s var(--ease)',
          borderColor: on ? `var(--c-${t.color})` : 'var(--line-2)', borderWidth: '2px', borderStyle: 'solid',
          background: on ? `color-mix(in srgb, var(--c-${t.color}) 10%, white)` : '#fff',
          transform: on ? 'translateY(-2px)' : 'none',
        },
        onclick: () => { on ? s.templates.delete(i) : s.templates.add(i); drawGrid(); },
      },
      h('div.row.between', h('div.bold', t.name),
        h('span', { style: { color: on ? `var(--c-${t.color})` : 'var(--line)', transition: 'color .2s' } }, icon(on ? 'check' : 'plus'))),
      h('div.small.muted.bold', `${fmtTime(t.start_time, true)} – ${fmtTime(t.end_time, true)}`));
    }));
    drawGrid();
    const btn = h('button.btn.primary.lg', { type: 'button' }, 'Next', icon('right'));
    btn.onclick = () => busy(btn, async () => {
      err.clear();
      try {
        if (!s.savedTemplates) {
          for (const i of s.templates) await api(`/b/${s.bizId}/templates`, { method: 'POST', body: TEMPLATE_IDEAS[i] });
          if (s.templates.size) s.savedTemplates = true;
        }
        await loadBusiness(s.bizId);
        next();
      } catch (ex) { err.show(ex.message); }
    });
    return h('div',
      h('h1', 'Pick some shift templates'),
      h('p.sub', 'Templates are shifts you use a lot. You can change the times or make your own later.'),
      h('div.stack', err, grid),
      h('div.wizard-actions',
        h('button.btn.ghost', { type: 'button', onclick: back }, icon('left'), 'Back'),
        h('div.row', h('button.btn.ghost', { type: 'button', onclick: next }, 'Skip'), btn)));
  }

  /* Step 4: invite the team */
  function stepInvite() {
    const err = errorBox();
    const rows = h('div.stack.tight');
    const drawRows = () => rows.replaceChildren(...s.invites.map((inv, i) => h('div.invite-row',
      h('input.input', { placeholder: 'Name', value: inv.name, autocomplete: 'off', oninput: (e) => { inv.name = e.target.value; } }),
      h('input.input', { placeholder: 'Email', type: 'email', inputmode: 'email', autocomplete: 'off', value: inv.email, oninput: (e) => { inv.email = e.target.value; } }),
      h('button.btn.icon.ghost', {
        type: 'button', 'aria-label': 'Remove',
        onclick: () => { s.invites.splice(i, 1); if (!s.invites.length) s.invites.push({ name: '', email: '' }); drawRows(); },
      }, icon('x')))));
    drawRows();
    const add = h('button.btn.soft.sm', { type: 'button', onclick: () => { s.invites.push({ name: '', email: '' }); drawRows(); rows.lastChild?.querySelector('input')?.focus(); } }, icon('plus'), 'Add another person');
    const btn = h('button.btn.primary.lg', { type: 'button' }, icon('send'), 'Send invites');
    btn.onclick = () => busy(btn, async () => {
      err.clear();
      const list = s.invites.filter((r) => r.name.trim() || r.email.trim());
      if (!list.length) { next(); return; }
      const failed = [];
      for (const r of list) {
        try {
          await api(`/b/${s.bizId}/members`, { method: 'POST', body: { name: r.name, email: r.email } });
          s.sent++;
        } catch (ex) {
          failed.push({ ...r, error: ex.message });
        }
      }
      if (failed.length) {
        s.invites = failed.map(({ name, email }) => ({ name, email }));
        drawRows();
        err.show(failed.map((f) => f.error).join(' '));
        return;
      }
      await loadBusiness(s.bizId);
      next();
    });
    return h('div',
      h('h1', 'Invite your team'),
      h('p.sub', 'Everyone gets an email to join. Once they’re in, they’ll see their own schedule.'),
      h('div.stack', err, rows, h('div', add)),
      !store.config.email ? h('p.form-note', { style: { marginTop: '16px' } },
        'Email isn’t hooked up yet, so invites won’t be emailed. You can copy each person’s invite link from the Team page.') : null,
      h('div.wizard-actions',
        h('button.btn.ghost', { type: 'button', onclick: back }, icon('left'), 'Back'),
        h('div.row', h('button.btn.ghost', { type: 'button', onclick: next }, 'Skip'), btn)));
  }

  /* Done */
  function stepDone() {
    return h('div.center',
      h('div', { html: '<svg class="done-check" viewBox="0 0 96 96"><circle cx="48" cy="48" r="46"/><path d="M30 49l12 12 25-26"/></svg>' }),
      h('h1', 'You’re all set!'),
      h('p.sub', { style: { marginTop: '8px' } }, s.sent
        ? `${s.sent} invite${s.sent === 1 ? '' : 's'} sent. Now let’s build your first schedule.`
        : 'Now let’s build your first schedule.'),
      h('div.row', { style: { justifyContent: 'center', marginTop: '10px' } },
        h('a.btn.primary.lg', { href: '/schedule' }, icon('calendar'), 'Open the schedule'),
        h('a.btn.lg', { href: '/home' }, 'Go home')));
  }

  draw();
  return view;
}

/* ---------- Not approved yet ---------- */

function waitingView(fromApp) {
  return h('div.wizard',
    h('div.wizard-top',
      h('a.brand', { href: fromApp ? '/home' : '#', onclick: (e) => { if (!fromApp) e.preventDefault(); } },
        h('img', { src: '/icons/icon.svg', alt: '' }), store.config.appName)),
    h('div.wizard-card',
      h('div.step-fwd',
        h('h1', `Thanks for signing up, ${store.user.name.split(' ')[0]}!`),
        h('p.sub', 'Right now, setting up a new business needs approval first.'),
        h('div.stack',
          h('div.card', { style: { background: 'var(--teal-50)', border: '0', boxShadow: 'none' } },
            h('div.bold', 'Joining your work’s schedule?'),
            h('p.small', { style: { color: 'var(--ink-2)', marginTop: '4px' } },
              `Ask your manager to add ${store.user.email} on their Team page, or use the link in your invite email. You’ll be taken to the schedule as soon as they do.`)),
          h('div.card', { style: { background: 'var(--sun-50)', border: '0', boxShadow: 'none' } },
            h('div.bold', 'Want to set up your own business?'),
            h('p.small', { style: { color: 'var(--ink-2)', marginTop: '4px' } },
              `Once you’re approved you’ll get an email, and this page will open business setup on its own.`))),
        h('div.wizard-actions',
          fromApp ? h('a.btn.ghost', { href: '/home' }, 'Back') : h('button.btn.ghost', { type: 'button', onclick: signOut }, 'Sign out'),
          h('span')))));
}
