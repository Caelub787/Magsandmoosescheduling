import {
  h, icon, api, store, busy, errorBox, field, toast, confirmDialog, empty, go, fmtDate,
} from '../lib.js';

// Only the site admin sees this page (the server also refuses everyone else).
export async function adminView({ refresh, onLive }) {
  if (!store.user.admin) { go('/home', { replace: true }); return h('div'); }
  onLive(() => {});
  const data = await api('/admin');

  const err = errorBox();
  const name = h('input.input', { placeholder: 'Their name (optional)', maxlength: 80, autocomplete: 'off' });
  const email = h('input.input', { type: 'email', inputmode: 'email', placeholder: 'name@example.com', autocomplete: 'off' });
  const add = h('button.btn.primary', { type: 'submit' }, icon('send'), 'Approve and email');
  const form = h('form.card', {
    onsubmit: (e) => {
      e.preventDefault();
      err.clear();
      busy(add, async () => {
        try {
          const res = await api('/admin/approvals', { method: 'POST', body: { name: name.value, email: email.value } });
          toast(res.emailed ? `Approved. ${email.value} got an email.` : `Approved. Email isn’t set up, so let them know yourself.`);
          refresh();
        } catch (ex) { err.show(ex.message); }
      });
    },
  },
  h('div.card-title', h('h3', icon('shield'), 'Approve someone')),
  h('p.small.muted', { style: { marginBottom: '14px' } }, 'They’ll get an email saying they can set up their business. They sign up with this email, then go straight to business setup.'),
  h('div.stack', err, h('div.grid-2.collapse', field('Name', name), field('Email', email)), h('div.row.end', add)));

  const status = (a) => (a.business ? h('span.pill.teal', h('span.dot'), `Set up ${a.business}`)
    : a.signed_up ? h('span.pill.sun', h('span.dot'), 'Signed up') : h('span.pill', 'Hasn’t signed up yet'));

  const approved = h('div.card.flush',
    h('div', { style: { padding: '18px 20px 6px' } }, h('h3', `Approved (${data.approved.length})`)),
    data.approved.length ? h('div.list', data.approved.map((a) => h('div.list-item',
      h('div.grow',
        h('div.title.ellipsis', a.name || a.email),
        h('div.sub.ellipsis', a.name ? a.email : `Approved ${fmtDate(a.added_at.slice(0, 10))}`)),
      status(a),
      h('div.row', { style: { gap: '2px' } },
        a.business ? null : h('button.btn.icon.ghost.sm', {
          type: 'button', 'aria-label': `Email ${a.email} again`, title: 'Send the email again',
          onclick: (e) => busy(e.currentTarget, async () => {
            try {
              const res = await api('/admin/approvals/resend', { method: 'POST', body: { email: a.email } });
              toast(res.emailed ? 'Email sent again' : 'Email isn’t set up on the server.', { error: !res.emailed });
            } catch (ex) { toast(ex.message, { error: true }); }
          }),
        }, icon('send')),
        h('button.btn.icon.ghost.sm', {
          type: 'button', 'aria-label': `Remove ${a.email}`, title: 'Remove approval',
          onclick: async () => {
            if (!await confirmDialog({ title: 'Remove this approval?', text: a.business ? 'Their business keeps working. They just can’t start another one.' : 'They won’t be able to set up a business unless you approve them again.', ok: 'Remove', danger: true })) return;
            try { await api('/admin/approvals/remove', { method: 'POST', body: { email: a.email } }); toast('Removed'); refresh(); } catch (ex) { toast(ex.message, { error: true }); }
          },
        }, icon('trash'))))))
      : h('div', { style: { padding: '0 20px 20px' } }, h('p.small.muted', 'Nobody yet. Add someone above.')));

  const businesses = h('div.card.flush',
    h('div', { style: { padding: '18px 20px 6px' } }, h('h3', `All businesses (${data.businesses.length})`)),
    data.businesses.length ? h('div.list', data.businesses.map((b) => h('div.list-item',
      h('div.grow',
        h('div.title.ellipsis', b.name),
        h('div.sub.ellipsis', `${b.owner || 'No owner'}${b.owner_email ? ` · ${b.owner_email}` : ''}`)),
      h('span.pill', `${b.people} ${b.people === 1 ? 'person' : 'people'}`),
      h('span.small.muted', { style: { whiteSpace: 'nowrap' } }, fmtDate(b.created_at.slice(0, 10))))))
      : h('div', empty({ pic: 'calendar', title: 'No businesses yet', text: '' })));

  return h('div',
    h('div.page-head', h('div', h('h1', 'Site admin'), h('p', 'Only you can see this page. New businesses need your approval.'))),
    h('div.stack.loose.stagger',
      !data.emailReady ? h('p.form-note', 'Email isn’t set up on the server, so approval emails won’t send.') : null,
      form, approved, businesses));
}
