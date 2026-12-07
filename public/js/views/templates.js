import {
  h, icon, api, store, busy, errorBox, field, sheet, confirmDialog, toast, avatar, roleTag, roleById, cvar, colorPicker, empty,
  dayToggles, toggle, loadBusiness, fmtRange, fmtHours, shiftHours, todayKey, addDays, weekStartOf, parseKey, fmtTime,
} from '../lib.js';
import { daysText } from '../rules.js';

export async function templatesView({ refresh, onLive }) {
  const biz = store.biz;
  const reload = async () => { await loadBusiness(biz.business.id); refresh(); };
  onLive((types) => { if (types.has('biz') || types.has('all')) refresh(); });

  async function duplicate(t, btn) {
    const names = new Set(biz.templates.map((x) => x.name));
    let name = `${t.name} (copy)`;
    for (let n = 2; names.has(name); n++) name = `${t.name} (copy ${n})`;
    await busy(btn, async () => {
      try {
        await api(`/b/${biz.business.id}/templates`, {
          method: 'POST',
          body: { name: name.slice(0, 50), start_time: t.start_time, end_time: t.end_time, break_minutes: t.break_minutes, role_id: t.role_id, color: t.color, notes: t.notes, days: t.days, staff: t.staff, priority: t.priority || [] },
        });
        toast(`Made a copy: ${name}`);
        await reload();
      } catch (ex) { toast(ex.message, { error: true }); }
    });
  }

  const card = (t) => {
    const role = roleById(t.role_id);
    return h('div.card.tpl-card', { style: { '--c': cvar(t.color) } },
      h('div.band'),
      h('div.body',
        h('div.row.between', h('h3.ellipsis', t.name),
          h('div.row', { style: { gap: '2px' } },
            h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': `Duplicate ${t.name}`, title: 'Duplicate', onclick: (e) => duplicate(t, e.currentTarget) }, icon('copy')),
            h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': `Edit ${t.name}`, title: 'Edit', onclick: () => templateEditor({ template: t, onSaved: reload }) }, icon('edit')))),
        h('div.time', `${fmtTime(t.start_time, true)} – ${fmtTime(t.end_time, true)}`),
        h('div.row.wrap', { style: { gap: '6px' } },
          h('span.pill', fmtHours(shiftHours(t))),
          t.break_minutes ? h('span.pill', `${t.break_minutes} min break`) : null,
          roleTag(role),
          t.days?.length ? h('span.pill', `${daysText(t.days)}${t.staff > 1 ? ` · ${t.staff} people` : ''}`) : null,
          priorityNames(t) ? h('span.pill.sun', { title: 'Gets first pick when you fill the week' }, icon('star'), priorityNames(t)) : null),
        t.notes ? h('p.small.muted', { style: { marginTop: '10px' } }, t.notes) : null),
      h('div.foot',
        h('button.btn.soft.sm.block', { type: 'button', onclick: () => applyTemplateSheet({ template: t }) }, icon('users'), 'Add to people')));
  };

  const list = biz.templates.length
    ? h('div.tpl-grid.stagger', biz.templates.map(card),
      h('button.card.tpl-card.new', { type: 'button', onclick: () => templateEditor({ onSaved: reload }) }, icon('plus'), 'New template'))
    : h('div.card', empty({
      pic: 'layers',
      title: 'No templates yet',
      text: 'Templates are shifts you use a lot, like “Opening 7am – 3pm”. Make one once and drop it on anyone.',
      action: h('button.btn.primary', { type: 'button', onclick: () => templateEditor({ onSaved: reload }) }, icon('plus'), 'Make a template'),
    }));

  return h('div',
    h('div.page-head',
      h('div', h('h1', 'Templates'), h('p', 'Your everyday shifts. Make them once, then add them to anyone in a couple taps.')),
      biz.templates.length ? h('button.btn.primary', { type: 'button', onclick: () => templateEditor({ onSaved: reload }) }, icon('plus'), 'New template') : null),
    list);
}

const priorityNames = (t) => (t.priority || []).map((id) => store.biz.members.find((m) => m.id === id)?.name.split(' ')[0]).filter(Boolean).join(', ');

/* ---------- Make or edit a template ---------- */

export function templateEditor({ template, onSaved }) {
  const bizId = store.biz.business.id;
  const editing = Boolean(template);
  const v = {
    name: template?.name || '',
    start_time: template?.start_time || '09:00',
    end_time: template?.end_time || '17:00',
    break_minutes: template?.break_minutes ?? 30,
    role_id: template?.role_id ?? null,
    color: template?.color || 'teal',
    notes: template?.notes || '',
    days: [...(template?.days || [])],
    staff: template?.staff || 1,
    priority: [...(template?.priority || [])].filter((id) => store.biz.members.some((m) => m.id === id)),
  };
  const err = errorBox();
  const name = h('input.input', { value: v.name, placeholder: 'Like “Opening” or “Weekend close”', maxlength: 50 });
  const start = h('input.input', { type: 'time', value: v.start_time, step: 300 });
  const end = h('input.input', { type: 'time', value: v.end_time, step: 300 });
  const brk = h('select.select', [0, 15, 30, 45, 60, 90].map((n) => h('option', { value: n, selected: n === v.break_minutes }, n ? `${n} minutes` : 'No break')));
  const role = h('select.select', h('option', { value: '' }, 'No role'), store.biz.roles.map((r) => h('option', { value: r.id, selected: r.id === v.role_id }, r.name)));
  const notes = h('textarea.textarea', { placeholder: 'Optional, like “Count the drawer before leaving”', maxlength: 300 });
  notes.value = v.notes;
  const total = h('span.pill.teal');
  const upd = () => { total.textContent = fmtHours(shiftHours({ start_time: start.value || '00:00', end_time: end.value || '00:00', break_minutes: Number(brk.value) })); };
  start.oninput = upd; end.oninput = upd; brk.onchange = upd; upd();

  const staffNum = h('span.num', String(v.staff));
  const stepStaff = (d) => { v.staff = Math.min(20, Math.max(1, v.staff + d)); staffNum.textContent = String(v.staff); };
  const staffStep = h('div.stepper',
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Fewer people', onclick: () => stepStaff(-1) }, '−'),
    staffNum,
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'More people', onclick: () => stepStaff(1) }, '+'));

  // Priority people: tap in the order they should get first pick.
  const prio = h('div.chip-row');
  const drawPrio = () => prio.replaceChildren(...store.biz.members.map((m) => {
    const rank = v.priority.indexOf(m.id);
    return h('button.chip-choice', {
      type: 'button', class: rank >= 0 ? 'on' : '', 'aria-pressed': String(rank >= 0),
      onclick: () => { v.priority = rank >= 0 ? v.priority.filter((x) => x !== m.id) : [...v.priority, m.id]; drawPrio(); },
    }, rank >= 0 && v.priority.length > 1 ? h('span.rank', String(rank + 1)) : null, m.name.split(' ')[0]);
  }));
  drawPrio();

  const save = h('button.btn.primary', { type: 'button' }, editing ? 'Save' : 'Create template');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const del = editing ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Delete') : null;

  const s = sheet({
    title: editing ? 'Edit template' : 'New template',
    body: h('div.stack',
      err,
      field('Name', name),
      h('div.grid-2', field('Starts', start), field('Ends', end)),
      h('div.grid-2', field('Break', brk), field('Role', role)),
      h('div.field', h('div.label', 'Color'), colorPicker(v.color, (c) => { v.color = c; })),
      h('div.field', h('div.label', 'Usually runs on'),
        dayToggles(v.days, (d) => { v.days = d; }, store.biz.business.week_start),
        h('div.hint', 'Optional. Used by “Fill the week” on the Schedule page.')),
      h('div.field', h('div.label', 'People needed each time'), staffStep),
      h('div.field', h('div.label', 'Priority people'), prio,
        h('div.hint', 'Fill the week gives this shift to them first, as long as they can work it and every other shift still gets covered.')),
      field('Notes', notes),
      h('div.row.end', total)),
    foot: [del, cancel, save],
  });
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    const body = { name: name.value, start_time: start.value, end_time: end.value, break_minutes: Number(brk.value), role_id: role.value ? Number(role.value) : null, color: v.color, notes: notes.value, days: v.days, staff: v.staff, priority: v.priority };
    try {
      if (editing) await api(`/b/${bizId}/templates/${template.id}`, { method: 'PATCH', body });
      else await api(`/b/${bizId}/templates`, { method: 'POST', body });
      s.close();
      toast(editing ? 'Template saved' : 'Template created');
      await onSaved?.();
    } catch (ex) { err.show(ex.message); }
  });
  if (del) {
    del.onclick = async () => {
      if (!await confirmDialog({ title: `Delete “${template.name}”?`, text: 'Shifts already on the schedule stay where they are.', ok: 'Delete', danger: true })) return;
      try {
        await api(`/b/${bizId}/templates/${template.id}`, { method: 'DELETE' });
        s.close();
        toast('Template deleted');
        await onSaved?.();
      } catch (ex) { err.show(ex.message); }
    };
  }
}

/* ---------- Put a template on people ---------- */

export function applyTemplateSheet({ template, from, to, onDone } = {}) {
  const biz = store.biz;
  if (!biz.templates.length) {
    toast('Make a template first on the Templates page.', { error: true });
    return;
  }
  if (!biz.members.length) {
    toast('Invite your team first on the Team page.', { error: true });
    return;
  }
  const ws = biz.business.week_start;
  const thisWeek = weekStartOf(todayKey(), ws);
  const v = {
    templateId: template?.id || biz.templates[0].id,
    people: new Set(),
    from: from || thisWeek,
    to: to || addDays(thisWeek, 13),
    weekdays: [1, 2, 3, 4, 5],
    replace: false,
  };
  const err = errorBox();

  const tplPick = h('div.tpl-pick');
  const drawTpl = () => tplPick.replaceChildren(...biz.templates.map((t) => h('button', {
    type: 'button', class: v.templateId === t.id ? 'on' : '', style: { '--c': cvar(t.color) },
    onclick: () => { v.templateId = t.id; drawTpl(); },
  }, h('div.n', t.name), h('div.t', fmtRange(t)))));
  drawTpl();

  const peopleBox = h('div.card.flush', { style: { boxShadow: 'none' } });
  const allBtn = h('button.link-btn.small', { type: 'button' });
  const drawPeople = () => {
    allBtn.textContent = v.people.size === biz.members.length ? 'Clear' : 'Select everyone';
    peopleBox.replaceChildren(...biz.members.map((m) => {
      const on = v.people.has(m.id);
      return h('label.list-item.tap', { style: { padding: '10px 14px' } },
        h('input', { type: 'checkbox', checked: on, style: { width: '20px', height: '20px', accentColor: 'var(--teal-500)' }, onchange: () => { on ? v.people.delete(m.id) : v.people.add(m.id); drawPeople(); } }),
        avatar(m, 'sm'),
        h('div.grow', h('div.bold', m.name)),
        roleTag(roleById(m.role_id)));
    }));
    updateCount();
  };
  allBtn.onclick = () => {
    if (v.people.size === biz.members.length) v.people.clear();
    else biz.members.forEach((m) => v.people.add(m.id));
    drawPeople();
  };

  const fromIn = h('input.input', { type: 'date', value: v.from, onchange: (e) => { v.from = e.target.value; updateCount(); } });
  const toIn = h('input.input', { type: 'date', value: v.to, onchange: (e) => { v.to = e.target.value; updateCount(); } });
  const days = dayToggles(v.weekdays, (d) => { v.weekdays = d; updateCount(); }, ws);
  const count = h('div.form-note');

  function updateCount() {
    if (!v.from || !v.to || v.to < v.from) { count.textContent = 'Pick a start and end date.'; return; }
    let n = 0;
    for (let d = v.from; d <= v.to && n < 2000; d = addDays(d, 1)) if (v.weekdays.includes(parseKey(d).getDay())) n++;
    const total = n * v.people.size;
    count.textContent = total
      ? `This adds up to ${total} shift${total === 1 ? '' : 's'} (${n} day${n === 1 ? '' : 's'} × ${v.people.size} ${v.people.size === 1 ? 'person' : 'people'}).`
      : 'Pick at least one person and one day.';
  }

  const apply = h('button.btn.primary', { type: 'button' }, icon('check'), 'Add shifts');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const s = sheet({
    title: 'Add a template to people',
    body: h('div.stack',
      err,
      h('div.field', h('div.label', 'Template'), tplPick),
      h('div.field', h('div.row.between', h('div.label', 'Who'), allBtn), peopleBox),
      h('div.grid-2', field('From', fromIn), field('Until', toIn)),
      h('div.field', h('div.label', 'On these days'), days),
      h('div.setting-row', h('div', h('div.bold', 'Replace existing shifts'), h('div.small.muted', 'Off means days that already have a shift are skipped.')),
        toggle(false, (x) => { v.replace = x; }, 'Replace existing shifts')),
      count),
    foot: [cancel, apply],
  });
  drawPeople();
  cancel.onclick = () => s.close();
  apply.onclick = () => busy(apply, async () => {
    err.clear();
    try {
      const res = await api(`/b/${biz.business.id}/templates/${v.templateId}/apply`, {
        method: 'POST',
        body: { member_ids: [...v.people], from: v.from, to: v.to, weekdays: v.weekdays, replace: v.replace },
      });
      s.close();
      toast(res.created ? `Added ${res.created} shift${res.created === 1 ? '' : 's'}. Don’t forget to publish!` : 'Those days already had shifts, so nothing changed.');
      await onDone?.();
    } catch (ex) { err.show(ex.message); }
  });
}
