import {
  h, icon, api, store, isManager, busy, errorBox, field, sheet, confirmDialog, toast, avatar, roleTag, roleById, cvar,
  colorPicker, segmented, loadBusiness, copyText, empty, AUTO_COLORS, todayKey,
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
      h('button.btn.primary', { type: 'button', onclick: () => inviteSheet(reload) }, icon('mail'), 'Invite someone')),
    h('div.stack.loose',
      timeOffRequests(reload),
      biz.members.length > 1 ? people : h('div.stack', people,
        h('div.card', empty({ pic: 'people', title: 'It’s just you so far', text: 'Invite your team by email. They’ll get a link to join and see their schedule.', action: h('button.btn.primary', { type: 'button', onclick: () => inviteSheet(reload) }, icon('mail'), 'Invite someone') }))),
      roles));
}

/* ---------- Invite someone ---------- */

export function inviteSheet(onDone) {
  const biz = store.biz;
  const err = errorBox();
  const v = { access: 'employee', color: AUTO_COLORS[biz.members.length % AUTO_COLORS.length] };
  const name = h('input.input', { placeholder: 'Their name', autocomplete: 'off', maxlength: 80 });
  const email = h('input.input', { type: 'email', inputmode: 'email', placeholder: 'name@example.com', autocomplete: 'off' });
  const role = h('select.select', h('option', { value: '' }, 'No role'), biz.roles.map((r) => h('option', { value: r.id }, r.name)));
  const access = segmented([['employee', 'Team member'], ['manager', 'Manager']], v.access, (a) => { v.access = a; });

  const send = h('button.btn.primary', { type: 'button' }, icon('send'), 'Send invite');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const s = sheet({
    title: 'Invite someone',
    body: h('div.stack',
      err,
      field('Name', name),
      field('Email', email, 'We’ll send them a link to join.'),
      field('Role', role),
      iAmOwner() ? h('div.field', h('div.label', 'What can they do?'), access,
        h('div.hint', 'Managers can make, change and publish the schedule, and manage the team, roles and templates. Team members can only see the schedule.')) : null,
      h('div.field', h('div.label', 'Their color'), colorPicker(v.color, (c) => { v.color = c; })),
      !biz.emailReady ? h('p.form-note', 'Email isn’t set up on the server yet. You’ll get a link to send them yourself.') : null),
    foot: [cancel, send],
  });
  cancel.onclick = () => s.close();
  send.onclick = () => busy(send, async () => {
    err.clear();
    try {
      const res = await api(`/b/${biz.business.id}/members`, {
        method: 'POST',
        body: { name: name.value, email: email.value, role_id: role.value ? Number(role.value) : null, access: v.access, color: v.color },
      });
      s.close();
      if (res.emailed) toast(`Invite sent to ${res.member.email}`);
      else if (res.member.invite_url) showInviteLink(res.member);
      else toast(`${res.member.name} was added`);
      await onDone?.();
    } catch (ex) { err.show(ex.message); }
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
