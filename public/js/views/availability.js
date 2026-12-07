import {
  h, icon, api, store, busy, errorBox, field, sheet, confirmDialog, toast, segmented, dayToggles, cvar, loadBusiness,
  fmtRange, fmtDate, todayKey, DAY_LONG, memberById, morph,
} from '../lib.js';
import { time12, whenText, dateLabel } from '../rules.js';

const tplName = (id) => store.biz.templates.find((t) => t.id === id)?.name;

const rangeText = (t) => (t.start_date === t.end_date ? fmtDate(t.start_date, 'long') : `${fmtDate(t.start_date)} to ${fmtDate(t.end_date)}`);

const STATUS = {
  pending: ['sun', 'Waiting for an answer'],
  approved: ['teal', 'Approved'],
  denied: ['coral', 'Not approved'],
};

/* ---------- The page ---------- */

export async function availabilityView({ refresh, onLive }) {
  const biz = store.biz;
  const me = biz.me;
  // Don't redraw while someone is typing in a box on this page.
  onLive((types) => {
    if (!(types.has('biz') || types.has('all') || types.has('me'))) return;
    if (document.activeElement?.closest?.('.avail-page') && document.activeElement.matches('input, textarea')) return;
    refresh();
  });
  const reload = async () => { await loadBusiness(biz.business.id); refresh(); };
  const mine = biz.availability.filter((r) => r.member_id === me.id);
  const ws = biz.business.week_start;
  const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (i + ws) % 7);
  const today = todayKey();

  /* Your week */
  const weekRows = order.map((d) => {
    const rules = mine.filter((r) => !r.on_date && r.days.includes(d));
    return h('div.avail-day',
      h('div.avail-dname', DAY_LONG[d]),
      h('div.avail-chips',
        rules.length ? rules.map((r) => ruleChip(r, () => availabilityEditor({ rule: r, onSaved: reload })))
          : h('span.small.muted', 'Free to work')));
  });
  const oneTime = mine.filter((r) => r.on_date && r.on_date >= today);
  const weekCard = h('div.card',
    h('div.card-title', h('h3', icon('calendar'), 'Your usual week')),
    h('p.small.muted', { style: { marginBottom: '10px' } }, 'These repeat every week. Tap one to change it.'),
    h('div.avail-week', weekRows),
    oneTime.length ? h('div', { style: { marginTop: '16px' } },
      h('div.label', 'Just once'),
      h('div.avail-chips', oneTime.map((r) => ruleChip(r, () => availabilityEditor({ rule: r, onSaved: reload }), true)))) : null,
    h('div.row.wrap', { style: { marginTop: '16px', gap: '8px' } },
      h('button.btn.soft.sm', { type: 'button', onclick: () => availabilityEditor({ kind: 'off', onSaved: reload }) }, icon('ban'), 'Add a time I’m unavailable'),
      h('button.btn.soft.sm', { type: 'button', onclick: () => availabilityEditor({ kind: 'prefer', onSaved: reload }) }, icon('heart'), 'Add a time I prefer')));

  /* Hours */
  const hoursIn = h('input.input', { type: 'number', inputmode: 'numeric', min: 0, max: 100, placeholder: 'Any', value: me.pref_hours ?? '', style: { width: '110px', textAlign: 'center', fontWeight: '800', fontSize: '18px' } });
  const hoursSave = h('button.btn.primary.sm', { type: 'button' }, 'Save');
  hoursSave.onclick = () => busy(hoursSave, async () => {
    try {
      await api(`/b/${biz.business.id}/prefs`, { method: 'PATCH', body: { pref_hours: hoursIn.value === '' ? null : Number(hoursIn.value) } });
      toast(hoursIn.value === '' ? 'Saved. No set number of hours.' : `Saved. You’d like about ${hoursIn.value} hours a week.`);
      await loadBusiness(biz.business.id);
    } catch (ex) { toast(ex.message, { error: true }); }
  });
  hoursIn.onkeydown = (e) => { if (e.key === 'Enter') hoursSave.click(); };
  const hoursCard = h('div.card',
    h('div.card-title', h('h3', icon('clock'), 'Hours I’d like')),
    h('div.row', { style: { gap: '12px' } }, hoursIn, h('span.bold', 'hours a week'), h('div.grow'), hoursSave),
    h('p.small.muted', { style: { marginTop: '8px' } }, 'Leave it empty if you don’t mind. Put 0 if you don’t want to be scheduled for now.'));

  /* Time off */
  const myOff = biz.timeoff.filter((t) => t.member_id === me.id && t.end_date >= today);
  const offCard = h('div.card',
    h('div.card-title', h('h3', icon('sun'), 'Time off'),
      h('button.btn.primary.sm', { type: 'button', onclick: () => timeOffSheet({ onSaved: reload }) }, icon('plus'), 'Ask for time off')),
    myOff.length ? h('div.list', myOff.map((t) => {
      const [c, label] = STATUS[t.status] || STATUS.pending;
      return h('div.list-item', { style: { padding: '12px 0' } },
        h('div.grow', h('div.bold', rangeText(t)), t.note ? h('div.small.muted', t.note) : null),
        h(`span.pill.${c}`, h('span.dot'), label),
        h('button.btn.icon.ghost.sm', {
          type: 'button', 'aria-label': 'Remove this request',
          onclick: async () => {
            if (!await confirmDialog({ title: 'Remove this time off?', text: t.status === 'approved' ? 'It was already approved. Removing it means you could be scheduled those days.' : 'Your manager won’t see this request anymore.', ok: 'Remove', danger: true })) return;
            try { await api(`/b/${biz.business.id}/timeoff/${t.id}`, { method: 'DELETE' }); toast('Removed'); await reload(); } catch (ex) { toast(ex.message, { error: true }); }
          },
        }, icon('trash')));
    })) : h('p.small.muted', 'Need a day or a vacation off? Ask here and your manager will get a heads up.'));

  /* Anything else */
  const notes = h('textarea.textarea', { placeholder: 'Like “I have class Tuesday nights” or “I’d rather not close two nights in a row”', maxlength: 1000, rows: 4 });
  notes.value = me.pref_notes || '';
  const notesSave = h('button.btn.primary.sm', { type: 'button' }, 'Save');
  notesSave.onclick = () => busy(notesSave, async () => {
    try {
      await api(`/b/${biz.business.id}/prefs`, { method: 'PATCH', body: { pref_notes: notes.value } });
      toast('Saved. Your manager can see it.');
      await loadBusiness(biz.business.id);
    } catch (ex) { toast(ex.message, { error: true }); }
  });
  const notesCard = h('div.card',
    h('div.card-title', h('h3', icon('edit'), 'Anything else?')),
    notes,
    h('div.row.end', { style: { marginTop: '10px' } }, notesSave));

  return h('div.avail-page',
    h('div.page-head', h('div', h('h1', 'Availability'), h('p', 'Let your manager know when you can work. They see this while making the schedule.'))),
    h('div.settings-grid',
      h('div.col.stagger', weekCard, notesCard),
      h('div.col.stagger', hoursCard, offCard)));
}

export function ruleChip(r, onClick, withDate = false) {
  const off = r.kind !== 'prefer';
  const tpl = r.template_id ? tplName(r.template_id) : null;
  const hours = r.start_time ? `${time12(r.start_time)} – ${time12(r.end_time)}` : null;
  const text = off
    ? (tpl ? `Unavailable ${tpl}` : hours ? `Unavailable ${hours}` : 'Unavailable All Day')
    : (tpl ? `Prefers ${tpl}` : hours ? `Prefers ${hours}` : 'Prefers All Day');
  return h(`button.avail-chip.${off ? 'off' : 'like'}`, { type: 'button', onclick: onClick },
    icon(off ? 'ban' : 'heart'),
    h('span', `${withDate ? `${dateLabel(r.on_date)} · ` : ''}${text}`));
}

/* ---------- Add or change a time ---------- */

export function availabilityEditor({ rule, kind = 'off', memberId, onSaved }) {
  const biz = store.biz;
  const editing = Boolean(rule);
  const forName = memberId && memberId !== biz.me.id ? memberById(memberId)?.name.split(' ')[0] : null;
  const v = {
    kind: rule?.kind || kind,
    repeat: rule ? (rule.on_date ? 'once' : 'weekly') : 'weekly',
    days: [...(rule?.days || [])],
    on_date: rule?.on_date || todayKey(),
    mode: rule ? (rule.template_id ? 'shift' : rule.start_time ? 'hours' : 'all') : (kind === 'prefer' && biz.templates.length ? 'shift' : 'all'),
    start: rule?.start_time || '09:00',
    end: rule?.end_time || '17:00',
    template_id: rule?.template_id || null,
  };
  const err = errorBox();

  const daysBox = dayToggles(v.days, (d) => { v.days = d; }, biz.business.week_start);
  const dateIn = h('input.input', { type: 'date', value: v.on_date, onchange: (e) => { v.on_date = e.target.value; } });
  const whenBox = h('div');
  const drawWhen = () => morph(whenBox, () => whenBox.replaceChildren(v.repeat === 'weekly' ? daysBox : dateIn));
  drawWhen();

  const startIn = h('input.input', { type: 'time', value: v.start, step: 300 });
  const endIn = h('input.input', { type: 'time', value: v.end, step: 300 });
  const tplPick = h('div.tpl-pick');
  const drawTpl = () => tplPick.replaceChildren(...biz.templates.map((t) => h('button', {
    type: 'button', class: v.template_id === t.id ? 'on' : '', style: { '--c': cvar(t.color) },
    onclick: () => { v.template_id = t.id; drawTpl(); },
  }, h('div.n', t.name), h('div.t', fmtRange(t)))));
  drawTpl();
  const timeBox = h('div');
  const drawTime = () => morph(timeBox, () => timeBox.replaceChildren(
    v.mode === 'hours' ? h('div.grid-2', field('From', startIn), field('Until', endIn))
      : v.mode === 'shift' ? tplPick
        : h('p.small.muted', v.kind === 'off' ? 'The whole day.' : 'Any time that day.')));
  drawTime();

  const timeModes = [['all', 'All day'], ['hours', 'Certain hours']];
  if (biz.templates.length) timeModes.push(['shift', 'A shift']);

  const save = h('button.btn.primary', { type: 'button' }, editing ? 'Save' : 'Add');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const del = editing ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Delete') : null;

  const s = sheet({
    title: editing ? 'Change this time' : v.kind === 'off' ? 'A time you’re unavailable' : 'A time you prefer',
    body: h('div.stack',
      err,
      forName ? h('p.form-note', `You’re changing ${forName}’s availability.`) : null,
      h('div.field', h('div.label', 'This is a time'),
        segmented([['off', 'Unavailable'], ['prefer', 'Prefer to work']], v.kind, (x) => { v.kind = x; drawTime(); })),
      h('div.field', h('div.label', 'When'),
        segmented([['weekly', 'Every week'], ['once', 'Just one day']], v.repeat, (x) => { v.repeat = x; drawWhen(); }),
        h('div', { style: { marginTop: '10px' } }, whenBox)),
      h('div.field', h('div.label', 'What time'),
        segmented(timeModes, v.mode, (x) => { v.mode = x; drawTime(); }),
        h('div', { style: { marginTop: '10px' } }, timeBox))),
    foot: [del, cancel, save],
  });
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    if (v.repeat === 'weekly' && !v.days.length) { err.show('Pick at least one day.'); return; }
    if (v.mode === 'shift' && !v.template_id) { err.show('Pick a shift.'); return; }
    const body = {
      member_id: memberId,
      kind: v.kind,
      days: v.repeat === 'weekly' ? v.days : [],
      on_date: v.repeat === 'once' ? dateIn.value : null,
      template_id: v.mode === 'shift' ? v.template_id : null,
      start_time: v.mode === 'hours' ? startIn.value : null,
      end_time: v.mode === 'hours' ? endIn.value : null,
    };
    try {
      if (editing) await api(`/b/${biz.business.id}/availability/${rule.id}`, { method: 'PATCH', body });
      else await api(`/b/${biz.business.id}/availability`, { method: 'POST', body });
      s.close();
      toast('Saved');
      await onSaved?.();
    } catch (ex) { err.show(ex.message); }
  });
  if (del) {
    del.onclick = () => busy(del, async () => {
      try {
        await api(`/b/${biz.business.id}/availability/${rule.id}`, { method: 'DELETE' });
        s.close();
        toast('Removed');
        await onSaved?.();
      } catch (ex) { err.show(ex.message); }
    });
  }
}

/* ---------- Ask for time off ---------- */

export function timeOffSheet({ memberId, onSaved } = {}) {
  const biz = store.biz;
  const forName = memberId && memberId !== biz.me.id ? memberById(memberId)?.name.split(' ')[0] : null;
  const err = errorBox();
  const first = h('input.input', { type: 'date', value: todayKey(), min: todayKey() });
  const last = h('input.input', { type: 'date', value: todayKey(), min: todayKey() });
  first.onchange = () => { if (!last.value || last.value < first.value) last.value = first.value; last.min = first.value; };
  const note = h('input.input', { placeholder: 'Optional, like “Family trip”', maxlength: 300 });
  const save = h('button.btn.primary', { type: 'button' }, forName ? 'Add time off' : 'Send request');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const s = sheet({
    title: forName ? `Time off for ${forName}` : 'Ask for time off',
    body: h('div.stack',
      err,
      h('div.grid-2', field('First day off', first), field('Last day off', last)),
      field('Reason', note),
      h('p.form-note', forName ? 'Since you’re adding it, it’s approved right away.' : 'Your manager gets a heads up and can approve it. You’ll get an email when they answer.')),
    foot: [cancel, save],
  });
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    try {
      await api(`/b/${biz.business.id}/timeoff`, { method: 'POST', body: { member_id: memberId, start_date: first.value, end_date: last.value, note: note.value } });
      s.close();
      toast(forName ? 'Time off added' : 'Request sent');
      await onSaved?.();
    } catch (ex) { err.show(ex.message); }
  });
}

/* ---------- For managers: time off waiting for an answer ---------- */

export function timeOffRequests(onDone) {
  const biz = store.biz;
  const today = todayKey();
  const pending = biz.timeoff.filter((t) => t.status === 'pending' && t.end_date >= today);
  if (!pending.length) return null;
  return h('div.card.timeoff-card',
    h('div.card-title', h('h3', icon('sun'), `Time off requests`), h('span.pill.sun', String(pending.length))),
    h('div.list', pending.map((t) => {
      const m = memberById(t.member_id);
      const decide = (status) => async (e) => busy(e.currentTarget, async () => {
        try {
          await api(`/b/${biz.business.id}/timeoff/${t.id}/decide`, { method: 'POST', body: { status } });
          toast(status === 'approved' ? `Approved. ${m?.name.split(' ')[0] || 'They'} will get an email.` : 'Declined.');
          await onDone?.();
        } catch (ex) { toast(ex.message, { error: true }); }
      });
      return h('div.list-item.timeoff-row', { style: { padding: '12px 0' } },
        h('div.grow',
          h('div.bold', m?.name || 'Someone'),
          h('div.small', rangeText(t)),
          t.note ? h('div.small.muted', `“${t.note}”`) : null),
        h('div.row', { style: { gap: '6px' } },
          h('button.btn.sm.ghost', { type: 'button', onclick: decide('denied') }, 'Decline'),
          h('button.btn.sm.primary', { type: 'button', onclick: decide('approved') }, icon('check'), 'Approve')));
    })));
}

/* ---------- For managers: one person's availability, in their Team sheet ---------- */

export function personAvailability(m, onChanged) {
  const box = h('div.stack');
  const today = todayKey();
  const draw = () => {
    const biz = store.biz; // reloaded after each change, so read it fresh
    const rules = biz.availability.filter((r) => r.member_id === m.id && (!r.on_date || r.on_date >= today));
    const off = biz.timeoff.filter((t) => t.member_id === m.id && t.end_date >= today && t.status !== 'denied');
    const regular = biz.regular.filter((r) => r.member_id === m.id);
    const fresh = memberById(m.id) || m;
    const done = async () => { await loadBusiness(biz.business.id); draw(); onChanged?.(); };
    box.replaceChildren(
      h('div.person-prefs',
        h('div', h('div.label', 'Hours they’d like'), h('div.bold', fresh.pref_hours == null ? 'No preference' : `${fresh.pref_hours} a week`)),
        fresh.pref_notes ? h('div', { style: { marginTop: '10px' } }, h('div.label', 'Their notes'), h('p.small', { style: { whiteSpace: 'pre-wrap' } }, fresh.pref_notes)) : null),
      h('div.field',
        h('div.row.between', h('div.label', 'When they can work'),
          h('button.link-btn.small', { type: 'button', onclick: () => availabilityEditor({ memberId: m.id, onSaved: done }) }, '+ Add')),
        rules.length ? h('div.avail-chips', rules.map((r) => h('div', { title: whenText(r, tplName(r.template_id)) },
          ruleChip(r, () => availabilityEditor({ rule: r, memberId: m.id, onSaved: done }), Boolean(r.on_date)),
          r.on_date ? null : h('span.tiny.muted', { style: { marginLeft: '6px' } }, daysShort(r.days)))))
          : h('p.small.muted', 'Nothing added. They’re free any time.')),
      h('div.field',
        h('div.row.between', h('div.label', 'Time off'),
          h('button.link-btn.small', { type: 'button', onclick: () => timeOffSheet({ memberId: m.id, onSaved: done }) }, '+ Add')),
        off.length ? h('div.stack.tight', off.map((t) => h('div.row.between',
          h('span.small', rangeText(t)), h(`span.pill.${STATUS[t.status][0]}`, STATUS[t.status][1]))))
          : h('p.small.muted', 'None coming up.')),
      h('div.field',
        h('div.row.between', h('div.label', 'Regular shifts'),
          h('button.link-btn.small', { type: 'button', onclick: () => regularSheet(m, done) }, '+ Add')),
        h('div.hint', { style: { marginTop: '0' } }, '“Fill the week” always gives them these first.'),
        regular.length ? h('div.stack.tight', { style: { marginTop: '6px' } }, regular.map((r) => h('div.row.between',
          h('span.small.bold', `${r.template_id && tplName(r.template_id) ? `${tplName(r.template_id)} · ` : ''}${time12(r.start_time)} – ${time12(r.end_time)} · ${daysShort(r.days)}`),
          h('button.btn.icon.ghost.sm', {
            type: 'button', 'aria-label': 'Remove regular shift',
            onclick: async () => {
              try { await api(`/b/${biz.business.id}/regular/${r.id}`, { method: 'DELETE' }); toast('Removed'); await done(); } catch (ex) { toast(ex.message, { error: true }); }
            },
          }, icon('trash'))))) : null));
  };
  draw();
  return box;
}

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function daysShort(days = []) {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 7) return 'Every day';
  if (d.join() === '1,2,3,4,5') return 'Weekdays';
  if (d.join() === '0,6') return 'Weekends';
  return d.map((x) => SHORT[x]).join(', ');
}

function regularSheet(m, onSaved) {
  const biz = store.biz;
  const err = errorBox();
  const v = { template_id: biz.templates[0]?.id || null, days: [] };
  const startIn = h('input.input', { type: 'time', value: '09:00', step: 300 });
  const endIn = h('input.input', { type: 'time', value: '17:00', step: 300 });
  const tplPick = h('div.tpl-pick');
  const custom = h('div.grid-2', field('From', startIn), field('Until', endIn));
  const drawTpl = () => {
    tplPick.replaceChildren(
      ...biz.templates.map((t) => h('button', {
        type: 'button', class: v.template_id === t.id ? 'on' : '', style: { '--c': cvar(t.color) },
        onclick: () => { v.template_id = t.id; drawTpl(); },
      }, h('div.n', t.name), h('div.t', fmtRange(t)))),
      h('button', { type: 'button', class: v.template_id ? '' : 'on', onclick: () => { v.template_id = null; drawTpl(); } },
        h('div.n', 'Other times'), h('div.t', 'Set your own')));
    custom.classList.toggle('hide', Boolean(v.template_id));
  };
  drawTpl();
  const save = h('button.btn.primary', { type: 'button' }, 'Add');
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
  const s = sheet({
    title: `Regular shift for ${m.name.split(' ')[0]}`,
    body: h('div.stack',
      err,
      h('div.field', h('div.label', 'Shift'), tplPick),
      custom,
      h('div.field', h('div.label', 'Every'), dayToggles([], (d) => { v.days = d; }, biz.business.week_start))),
    foot: [cancel, save],
  });
  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    try {
      await api(`/b/${biz.business.id}/regular`, {
        method: 'POST',
        body: { member_id: m.id, template_id: v.template_id, days: v.days, start_time: startIn.value, end_time: endIn.value },
      });
      s.close();
      toast('Regular shift added');
      await onSaved?.();
    } catch (ex) { err.show(ex.message); }
  });
}
