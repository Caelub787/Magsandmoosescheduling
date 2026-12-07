import {
  h, icon, api, store, isManager, busy, errorBox, field, sheet, confirmDialog, toast, avatar, roleTag, roleById, cvar,
  colorPicker, segmented, loadBusiness, copyText, empty, AUTO_COLORS, todayKey, morph,
} from '../lib.js';
import { timeOffRequests, personAvailability } from './availability.js';

const iAmOwner = () => store.biz.me.access === 'owner';
const accessLabel = (a) => (a === 'owner' ? 'Owner' : a === 'manager' ? 'Manager' : null);

export async function teamView({ refresh, onLive }) {
  const biz = store.biz;
  onLive((types) => { if (types.has('biz') || types.has('all') || types.has('me')) refresh(); });
  const manager = isManager();
  const meId = biz.me.id;
  const reload = async () => { await loadBusiness(biz.business.id); refresh(); };

  const personRow = (m) => {
    const role = roleById(m.role_id);
    const badge = accessLabel(m.access);
    const inner = [
      avatar(m),
      h('div.grow',
        h('div.title.ellipsis', m.name, m.id === meId ? h('span.muted', ' (you)') : null),
        manager ? h('div.sub.ellipsis', m.email) : role ? h('div.sub', role.name) : null),
      h('div.row', { style: { gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' } },
        manager && !m.joined ? h('span.pill.sun', h('span.dot'), 'Invited') : null,
        manager && m.pref_hours != null ? h('span.pill', `${m.pref_hours} hrs/wk`) : null,
        manager && biz.timeoff.some((t) => t.member_id === m.id && t.status === 'pending' && t.end_date >= todayKey()) ? h('span.pill.coral', 'Time off ask') : null,
        badge ? h('span.pill.teal', badge) : null,
        manager ? roleTag(role) : null),
    ];
    if (!manager) return h('div.list-item', inner);
    return h('button.list-item', { type: 'button', onclick: () => memberEditor(m, reload) }, inner, h('span.muted', icon('right')));
  };

  const people = h('div.card.flush.team-list',
    h('div.list.stagger', biz.members.map(personRow)));

  if (!manager) {
    return h('div',
      h('div.page-head', h('div', h('h1', 'Your team'), h('p', `Everyone at ${biz.business.name}.`))),
      people);
  }

  const pending = biz.members.filter((m) => !m.joined).length;
  const roles = h('div.card',
    h('div.card-title', h('h3', 'Roles'), h('span.small.muted', 'Tap one to change it')),
    h('div.roles-wrap',
      biz.roles.map((r) => h('button.role-btn', { type: 'button', style: { '--c': cvar(r.color) }, onclick: () => roleEditor({ role: r, onSaved: reload }) }, r.name)),
      h('button.role-btn.add', { type: 'button', onclick: () => roleEditor({ onSaved: reload }) }, '+ Add role')));

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Team'), h('p', `${biz.members.length} ${biz.members.length === 1 ? 'person' : 'people'}${pending ? ` · ${pending} still need to join` : ''}`)),
      h('button.btn.primary', { type: 'button', onclick: () => inviteSheet(reload) }, icon('mail'), 'Invite people')),
    h('div.stack.loose',
      timeOffRequests(reload),
      biz.members.length > 1 ? people : h('div.stack', people,
        h('div.card', empty({ pic: 'people', title: 'It’s just you so far', text: 'Invite your team by email. They’ll get a link to join and see their schedule.', action: h('button.btn.primary', { type: 'button', onclick: () => inviteSheet(reload) }, icon('mail'), 'Invite people') }))),
      roles));
}

/* ---------- Invite people (one or a whole list) ---------- */

const EMAIL_RE = /[^\s<>,;"'()]+@[^\s<>,;"'()]+\.[^\s<>,;"'()]+/g;

// "sam.lee@x.com" -> "Sam Lee", used when someone only pasted an email.
function nameFromEmail(mail) {
  return mail.split('@')[0].replace(/\d+/g, ' ').split(/[._\-+\s]+/).filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ') || mail.split('@')[0];
}

// Turn pasted text (from a spreadsheet, an email, a list) into people.
// Works with "Name, email", "Name <email>", "Name	email" or just emails, one or many per line.
function parsePeople(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const mails = line.match(EMAIL_RE) || [];
    if (!mails.length) continue;
    if (mails.length === 1) {
      const name = line.replace(mails[0], ' ').replace(/[<>"'(),;\t|]+/g, ' ').replace(/\s+/g, ' ').trim();
      out.push({ name: name || nameFromEmail(mails[0]), email: mails[0] });
    } else {
      for (const m of mails) out.push({ name: nameFromEmail(m), email: m });
    }
  }
  return out;
}

export function inviteSheet(onDone) {
  const biz = store.biz;
  const err = errorBox();
  const v = { access: 'employee', color: AUTO_COLORS[biz.members.length % AUTO_COLORS.length] };
  const access = segmented([['employee', 'Team member'], ['manager', 'Manager']], v.access, (a) => { v.access = a; });
  const rowsBox = h('div.invite-rows');
  const rows = [];

  function addRow(p = {}, focus = false) {
    const name = h('input.input', { placeholder: 'Their name', autocomplete: 'off', maxlength: 80, value: p.name || '', 'aria-label': 'Name' });
    const mail = h('input.input', { type: 'email', inputmode: 'email', placeholder: 'name@example.com', autocomplete: 'off', value: p.email || '', 'aria-label': 'Email' });
    const role = h('select.select', { 'aria-label': 'Role' }, h('option', { value: '' }, 'No role'), biz.roles.map((r) => h('option', { value: r.id }, r.name)));
    const note = h('div.invite-err');
    const remove = h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': 'Remove this person', title: 'Remove' }, icon('x'));
    const el = h('div.invite-row', h('div.invite-fields', name, mail, role), remove, note);
    const row = { el, name, mail, role, note };
    remove.onclick = () => {
      if (rows.length === 1) { name.value = ''; mail.value = ''; note.textContent = ''; return; }
      rows.splice(rows.indexOf(row), 1);
      el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(12px)' }], { duration: 160, easing: 'ease-in' })
        .finished.then(() => { morph(rowsBox, () => el.remove()); update(); }, () => {});
    };
    // Pasting a list into any box spreads it out into rows.
    for (const input of [name, mail]) {
      input.addEventListener('paste', (e) => {
        const text = e.clipboardData?.getData('text') || '';
        const found = parsePeople(text);
        if (found.length < 2 && !(found.length === 1 && /\n|,|</.test(text.trim()))) return;
        e.preventDefault();
        fill(found, row);
      });
      input.addEventListener('input', () => { note.textContent = ''; el.classList.remove('bad'); update(); });
    }
    rows.push(row);
    morph(rowsBox, () => rowsBox.append(el));
    if (focus) name.focus();
    update();
    return row;
  }

  // Put pasted people into the rows, reusing an empty one first.
  function fill(found, start) {
    const have = new Set(rows.map((r) => r.mail.value.trim().toLowerCase()).filter(Boolean));
    let target = start && !start.name.value.trim() && !start.mail.value.trim() ? start : null;
    let added = 0;
    for (const p of found) {
      if (have.has(p.email.toLowerCase())) continue;
      have.add(p.email.toLowerCase());
      if (target) { target.name.value = p.name; target.mail.value = p.email; target = null; } else addRow(p);
      added++;
    }
    update();
    if (!added) toast('They’re already in the list');
  }

  const filled = () => rows.filter((r) => r.name.value.trim() || r.mail.value.trim());
  const colorField = h('div.field', h('div.label', 'Their color'), colorPicker(v.color, (c) => { v.color = c; }));
  const send = h('button.btn.primary', { type: 'button' }, icon('send'), 'Send invite');
  function update() {
    const n = filled().length;
    send.replaceChildren(icon('send'), n > 1 ? `Send ${n} invites` : 'Send invite');
    // One person: pick their color. Several: everyone gets their own color automatically.
    const one = rows.length === 1;
    if (colorField.hidden === one) morph(colorField.parentElement || colorField, () => { colorField.hidden = !one; });
  }

  // Paste a whole list at once.
  const pasteBox = h('textarea.textarea', { rows: 5, placeholder: 'Sam Lee, sam@example.com\nJordan Diaz <jordan@example.com>\nmia@example.com' });
  const pasteWrap = h('div.paste-wrap', { hidden: true },
    h('div.label', 'Paste names and emails'),
    pasteBox,
    h('div.hint', 'One person per line. Copying straight from a spreadsheet or an email works too.'),
    h('div.row.end', { style: { marginTop: '8px', gap: '8px' } },
      h('button.btn.ghost.sm', { type: 'button', onclick: () => morph(pasteWrap.parentElement, () => { pasteWrap.hidden = true; }) }, 'Cancel'),
      h('button.btn.soft.sm', {
        type: 'button',
        onclick: () => {
          const found = parsePeople(pasteBox.value);
          if (!found.length) { toast('No email addresses found in that.', { error: true }); return; }
          fill(found, rows.find((r) => !r.name.value.trim() && !r.mail.value.trim()));
          pasteBox.value = '';
          morph(pasteWrap.parentElement, () => { pasteWrap.hidden = true; });
        },
      }, icon('plus'), 'Add to the list')));

  const tools = h('div.row.wrap', { style: { gap: '8px' } },
    h('button.btn.soft.sm', { type: 'button', onclick: () => addRow({}, true) }, icon('plus'), 'Add another person'),
    h('button.btn.ghost.sm', {
      type: 'button',
      onclick: () => { morph(pasteWrap.parentElement, () => { pasteWrap.hidden = false; }); pasteBox.focus(); },
    }, icon('copy'), 'Paste a list'));

  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  // Join links to hand out (when email isn't set up), shown once this window closes.
  const links = [];
  const s = sheet({
    title: 'Invite people',
    onClose: () => { if (links.length) setTimeout(() => showInviteLinks(links), 280); },
    body: h('div.stack',
      err,
      h('p.small.muted', 'We’ll email each person a link to join. Add as many as you like.'),
      h('div', rowsBox, pasteWrap),
      tools,
      iAmOwner() ? h('div.field', h('div.label', 'What can they do?'), access,
        h('div.hint', 'Applies to everyone in this list. Managers can make, change and publish the schedule, and manage the team, roles and templates. Team members can only see the schedule.')) : null,
      colorField,
      !biz.emailReady ? h('p.form-note', 'Email isn’t set up on the server yet. You’ll get links to send them yourself.') : null),
    foot: [cancel, send],
  });
  addRow({}, false);
  setTimeout(() => rows[0]?.name.focus(), 250);

  cancel.onclick = () => s.close();
  send.onclick = () => busy(send, async () => {
    err.clear();
    const list = filled();
    if (!list.length) { err.show('Add at least one person.'); return; }
    // Fill in a name from the email when only an email was given.
    for (const r of list) if (!r.name.value.trim() && r.mail.value.includes('@')) r.name.value = nameFromEmail(r.mail.value.trim());
    // Spread colors out so everyone in the list looks different.
    const used = biz.members.length;
    const people = list.map((r, i) => ({
      name: r.name.value, email: r.mail.value, role_id: r.role.value ? Number(r.role.value) : null,
      color: list.length === 1 ? v.color : AUTO_COLORS[(used + i * 5) % AUTO_COLORS.length],
    }));
    try {
      const res = await api(`/b/${biz.business.id}/members/bulk`, { method: 'POST', body: { people, access: v.access } });
      const done = [];
      res.results.forEach((x, i) => {
        const r = list[i];
        if (x.ok) { done.push(x); rows.splice(rows.indexOf(r), 1); r.el.remove(); } else { r.note.textContent = x.error; r.el.classList.add('bad'); }
      });
      if (done.length) await onDone?.();
      const failed = res.results.length - done.length;
      const emailed = done.filter((x) => x.emailed).length;
      const newLinks = done.filter((x) => !x.emailed && x.member.invite_url).map((x) => x.member);
      links.push(...newLinks);
      if (failed) {
        if (!rows.length) addRow();
        update();
        err.show(done.length
          ? `Added ${done.length}. ${failed} still need${failed === 1 ? 's' : ''} fixing below.${links.length ? ' You’ll get their join links when you close this.' : ''}`
          : 'Please fix the ones marked below.');
        return;
      }
      s.close();
      if (newLinks.length) return;
      if (emailed) toast(done.length === 1 ? `Invite sent to ${done[0].member.email}` : `Invites sent to ${emailed} ${emailed === 1 ? 'person' : 'people'}`);
      else toast(done.length === 1 ? `${done[0].member.name} was added` : `${done.length} people were added`);
    } catch (ex) { err.show(ex.message); }
  });
}

// Email isn't set up: give the manager each person's join link to send themselves.
function showInviteLinks(list) {
  if (list.length === 1) { showInviteLink(list[0]); return; }
  const name = store.biz.business.name;
  sheet({
    title: 'Send them their links',
    body: h('div.stack',
      h('p', { style: { color: 'var(--ink-2)' } }, `${list.length} people were added! Since email isn’t set up yet, send each of them their link by text or however you like.`),
      h('div.list', list.map((m) => h('div.list-item',
        h('div.grow', h('div.title.ellipsis', m.name), h('div.sub.ellipsis', m.email)),
        navigator.share ? h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': `Share ${m.name}'s link`, onclick: () => navigator.share({ title: `Join ${name}`, text: `Join ${name} to see your schedule:`, url: m.invite_url }).catch(() => {}) }, icon('share')) : null,
        h('button.btn.sm', { type: 'button', onclick: () => copyText(m.invite_url, `${m.name.split(' ')[0]}’s link copied`) }, icon('copy'), 'Copy link'))))),
  });
}

function showInviteLink(m) {
  const input = h('input.input', { value: m.invite_url, readonly: true, onfocus: (e) => e.target.select() });
  const copy = h('button.btn.primary', { type: 'button', onclick: () => copyText(m.invite_url, 'Invite link copied') }, icon('copy'), 'Copy link');
  const shareBtn = navigator.share ? h('button.btn', { type: 'button', onclick: () => navigator.share({ title: `Join ${store.biz.business.name}`, text: `Join ${store.biz.business.name} to see your schedule:`, url: m.invite_url }).catch(() => {}) }, icon('share'), 'Share') : null;
  sheet({
    title: `Send ${m.name.split(' ')[0]} their link`,
    body: h('div.stack',
      h('p', { style: { color: 'var(--ink-2)' } }, `${m.name} was added! Since email isn’t set up yet, send them this link by text or however you like. It lets them make their account and join.`),
      h('div.copy-box', input),
      h('div.row', copy, shareBtn)),
  });
}

/* ---------- Edit a person ---------- */

function memberEditor(m, onDone) {
  const biz = store.biz;
  const isOwner = m.access === 'owner';
  const isMe = m.id === biz.me.id;
  const err = errorBox();
  const v = { access: m.access, color: m.color };
  const name = h('input.input', { value: m.name, maxlength: 80 });
  const role = h('select.select', h('option', { value: '' }, 'No role'), biz.roles.map((r) => h('option', { value: r.id, selected: r.id === m.role_id }, r.name)));

  const inviteBox = !m.joined ? h('div.card', { style: { background: 'var(--sun-50)', border: '0', boxShadow: 'none' } },
    h('div.stack.tight',
      h('div.bold', 'Hasn’t joined yet'),
      h('p.small', { style: { color: 'var(--ink-2)' } }, `Invited ${m.invited_at ? new Date(m.invited_at).toLocaleDateString() : ''}. They can join with the link in their email, or by signing up with ${m.email}.`),
      h('div.row.wrap',
        h('button.btn.sm', {
          type: 'button',
          onclick: (e) => busy(e.currentTarget, async () => {
            try {
              const res = await api(`/b/${biz.business.id}/members/${m.id}/invite`, { method: 'POST', body: {} });
              toast(res.emailed ? 'Invite sent again' : 'Email isn’t set up. Copy the link instead.', { error: !res.emailed });
            } catch (ex) { toast(ex.message, { error: true }); }
          }),
        }, icon('send'), 'Resend email'),
        m.invite_url ? h('button.btn.sm', { type: 'button', onclick: () => copyText(m.invite_url, 'Invite link copied') }, icon('link'), 'Copy invite link') : null))) : null;

  const save = h('button.btn.primary', { type: 'button' }, 'Save');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  // Managers can look after team members, but only the owner can change or remove a manager.
  const canTouch = !isOwner && !isMe && (iAmOwner() || m.access !== 'manager');
  const remove = canTouch ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Remove') : null;

  const s = sheet({
    title: m.name,
    body: h('div.stack',
      h('div.row', avatar(m, 'lg'), h('div.grow', h('div.bold', m.email), h('div.small.muted', m.joined ? 'Joined' : 'Invite sent'))),
      inviteBox,
      err,
      field('Name', name),
      field('Role', role),
      !isOwner && !isMe && iAmOwner() ? h('div.field', h('div.label', 'What can they do?'),
        segmented([['employee', 'Team member'], ['manager', 'Manager']], v.access, (a) => { v.access = a; }),
        h('div.hint', 'Managers can make, change and publish the schedule, and manage the team, roles and templates. Team members can only see the schedule.')) : null,
      !isOwner && !isMe && !iAmOwner() && m.access === 'manager'
        ? h('p.small.muted', 'They’re a manager. Only the owner can change that or remove them.') : null,
      h('div.field', h('div.label', 'Their color'), colorPicker(v.color, (c) => { v.color = c; })),
      h('div.sheet-section', h('h3', 'Availability'), personAvailability(m, onDone))),
    foot: [remove, cancel, save],
  });
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    try {
      await api(`/b/${biz.business.id}/members/${m.id}`, {
        method: 'PATCH',
        body: { name: name.value, role_id: role.value ? Number(role.value) : null, access: iAmOwner() ? v.access : undefined, color: v.color },
      });
      s.close();
      toast('Saved');
      if (isMe) window.dispatchEvent(new Event('app:biz'));
      await onDone?.();
    } catch (ex) { err.show(ex.message); }
  });
  if (remove) {
    remove.onclick = async () => {
      if (!await confirmDialog({ title: `Remove ${m.name}?`, text: 'They’ll lose access and all of their shifts will be deleted. You can always invite them again.', ok: 'Remove', danger: true })) return;
      try {
        await api(`/b/${biz.business.id}/members/${m.id}`, { method: 'DELETE' });
        s.close();
        toast(`${m.name} was removed`);
        await onDone?.();
      } catch (ex) { err.show(ex.message); }
    };
  }
}

/* ---------- Roles ---------- */

export function roleEditor({ role, onSaved }) {
  const bizId = store.biz.business.id;
  const editing = Boolean(role);
  const err = errorBox();
  const v = { color: role?.color || AUTO_COLORS[store.biz.roles.length % AUTO_COLORS.length] };
  const name = h('input.input', { value: role?.name || '', placeholder: 'Like “Cashier” or “Cook”', maxlength: 40 });
  const save = h('button.btn.primary', { type: 'button' }, editing ? 'Save' : 'Add role');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const del = editing ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Delete') : null;
  const s = sheet({
    title: editing ? 'Edit role' : 'New role',
    body: h('div.stack', err, field('Role name', name), h('div.field', h('div.label', 'Color'), colorPicker(v.color, (c) => { v.color = c; }))),
    foot: [del, cancel, save],
  });
  name.onkeydown = (e) => { if (e.key === 'Enter') save.click(); };
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    try {
      if (editing) await api(`/b/${bizId}/roles/${role.id}`, { method: 'PATCH', body: { name: name.value, color: v.color } });
      else await api(`/b/${bizId}/roles`, { method: 'POST', body: { name: name.value, color: v.color } });
      s.close();
      toast(editing ? 'Role saved' : 'Role added');
      await onSaved?.();
    } catch (ex) { err.show(ex.message); }
  });
  if (del) {
    del.onclick = async () => {
      if (!await confirmDialog({ title: `Delete “${role.name}”?`, text: 'People and shifts with this role will just have no role.', ok: 'Delete', danger: true })) return;
      try {
        await api(`/b/${bizId}/roles/${role.id}`, { method: 'DELETE' });
        s.close();
        toast('Role deleted');
        await onSaved?.();
      } catch (ex) { err.show(ex.message); }
    };
  }
}
