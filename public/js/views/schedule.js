import {
  h, icon, api, store, isManager, roleById, memberById, templateById, toast, busy, errorBox, field, sheet, confirmDialog,
  popMenu, avatar, roleTag, cvar, empty, toggle, segmented, shiftColor,
  todayKey, addDays, weekStartOf, fmtDate, fmtWeek, fmtRange, fmtTime, fmtHours, shiftHours, parseKey, DAY_SHORT,
} from '../lib.js';
import { applyTemplateSheet } from './templates.js';

const narrow = () => matchMedia('(max-width: 860px)').matches;

export async function scheduleView({ query, onCleanup, onLive }) {
  const biz = store.biz.business;
  const manager = isManager();
  const ws = biz.week_start;
  const today = todayKey();

  const s = {
    week: weekStartOf(query.get('week') && /^\d{4}-\d{2}-\d{2}$/.test(query.get('week')) ? query.get('week') : today, ws),
    day: null,
    shifts: [],
    weekInfo: null,
    onlyMe: !manager && localStorage.getItem('onlyMe') === '1',
    seen: new Set(),
    dir: 0,
    bannerKind: null,
    loadNo: 0,
  };
  s.day = today >= s.week && today < addDays(s.week, 7) ? today : s.week;

  const weekLabel = h('div.label');
  const banner = h('div');
  const body = h('div');

  async function load(dir = 0) {
    s.dir = dir;
    const no = ++s.loadNo;
    const data = await api(`/b/${biz.id}/shifts?from=${s.week}&to=${addDays(s.week, 6)}`);
    if (no !== s.loadNo) return;
    s.shifts = data.shifts;
    s.weekInfo = data.weeks.find((w) => w.week_start === s.week) || null;
    s.seen = new Set();
    draw();
    s.seen = new Set(s.shifts.map((x) => x.id));
  }

  // Quietly fetch the latest (after our own save, or when someone else changes something).
  async function reload() {
    const no = ++s.loadNo;
    const data = await api(`/b/${biz.id}/shifts?from=${s.week}&to=${addDays(s.week, 6)}`);
    if (no !== s.loadNo) return;
    s.shifts = data.shifts;
    s.weekInfo = data.weeks.find((w) => w.week_start === s.week) || null;
    s.dir = 0;
    draw();
    s.seen = new Set(s.shifts.map((x) => x.id));
  }

  // Show our own change instantly, then double check with the server in the background.
  function saved(change) {
    if (change?.action === 'delete') {
      s.shifts = s.shifts.filter((x) => x.id !== change.id);
    } else if (change?.shift) {
      const x = change.shift;
      s.shifts = s.shifts.filter((y) => y.id !== x.id);
      if (x.day >= s.week && x.day < addDays(s.week, 7)) s.shifts.push(x);
      s.shifts.sort((a, b) => (a.day + a.start_time).localeCompare(b.day + b.start_time));
    }
    s.dir = 0;
    draw();
    s.seen = new Set(s.shifts.map((y) => y.id));
    return reload().catch(() => {});
  }

  onLive(() => { reload().catch(() => {}); });

  function changeWeek(delta) {
    goToWeek(addDays(s.week, delta * 7), delta);
  }

  function goToWeek(week, delta) {
    if (week === s.week) return;
    const dir = delta || (week > s.week ? 1 : -1);
    s.week = week;
    s.day = today >= s.week && today < addDays(s.week, 7) ? today : s.week;
    const url = s.week === weekStartOf(today, ws) ? '/schedule' : `/schedule?week=${s.week}`;
    history.replaceState({}, '', url);
    body.style.opacity = '.4';
    load(dir).catch((err) => toast(err.message, { error: true })).finally(() => { body.style.opacity = ''; });
  }

  const days = () => Array.from({ length: 7 }, (_, i) => addDays(s.week, i));

  function people() {
    let list = store.biz.members;
    if (!manager) {
      const meId = store.biz.me.id;
      list = [...list].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : 0));
      if (s.onlyMe) list = list.filter((m) => m.id === meId);
      else list = list.filter((m) => m.id === meId || s.shifts.some((x) => x.member_id === m.id));
    }
    return list;
  }

  /* ---------- status banner ---------- */
  const changedSet = () => new Set(s.weekInfo?.changed || []);

  function drawBanner() {
    if (!manager) { banner.replaceChildren(); return; }
    const info = s.weekInfo;
    const count = s.shifts.length;
    const n = Number(info?.changes || 0);
    // Only slide the banner in when its message actually changes.
    const kind = `${info ? (n ? 'changes' : 'live') : 'draft'}|${count ? 1 : 0}|${n}`;
    const same = kind === s.bannerKind;
    s.bannerKind = kind;
    banner.replaceChildren();
    banner.classList.toggle('quiet', same);
    if (!info) {
      banner.append(h('div.status-banner.draft', icon('eyeoff'),
        h('div.grow', h('b', 'Draft. '), count ? 'Your team can’t see this week yet.' : 'Add some shifts, then publish when you’re ready.'),
        count ? h('button.btn.sm.primary', { type: 'button', onclick: () => publish() }, icon('send'), 'Publish') : null));
    } else if (n > 0) {
      banner.append(h('div.status-banner.changes', icon('bell'),
        h('div.grow', h('b', 'Changes not published. '),
          `Your team still sees the old version for ${n} ${n === 1 ? 'person' : 'people'}.`),
        h('div.row', { style: { gap: '8px' } },
          h('button.btn.sm.ghost', { type: 'button', onclick: discard }, 'Undo changes'),
          h('button.btn.sm.coral', { type: 'button', onclick: () => publish() }, icon('send'), 'Publish'))));
    } else {
      banner.append(h('div.status-banner.live', icon('eye'),
        h('div.grow', h('b', 'Published. '), 'Your team can see this week.')));
    }
  }

  /* ---------- desktop week grid ---------- */
  function chip(x) {
    const role = roleById(x.role_id);
    const tpl = templateById(x.template_id);
    const color = shiftColor(x);
    const content = [h('div.t', fmtRange(x)), role ? h('div.r.ellipsis', role.name) : tpl ? h('div.r.ellipsis', tpl.name) : null];
    const style = { '--c': cvar(color), ...(s.seen.has(x.id) ? { animation: 'none' } : {}) };
    return h('button.shift-chip', {
      type: 'button', style, title: x.notes || '',
      onclick: () => (manager ? shiftEditor({ shift: x, onSaved: saved }) : shiftDetails(x)),
    }, content);
  }

  function weekGrid() {
    const list = people();
    const changed = manager ? changedSet() : new Set();
    const ds = days();
    const byCell = new Map();
    for (const x of s.shifts) {
      const k = `${x.member_id}|${x.day}`;
      if (!byCell.has(k)) byCell.set(k, []);
      byCell.get(k).push(x);
    }
    const head = h('tr', h('th.person-h', h('span.small.muted', `${list.length} ${list.length === 1 ? 'person' : 'people'}`)),
      ds.map((d) => h('th', { class: d === today ? 'today' : '' },
        h('div.d', DAY_SHORT[parseKey(d).getDay()]), h('div.n', parseKey(d).getDate()))));

    const rows = list.map((m) => {
      const mine = s.shifts.filter((x) => x.member_id === m.id);
      const hrs = mine.reduce((a, x) => a + shiftHours(x), 0);
      return h('tr',
        h('td.person', h('div.row', avatar(m, 'sm'),
          h('div.grow', h('div.name.ellipsis', m.name, m.id === store.biz.me.id && !manager ? ' (you)' : '',
            changed.has(m.id) ? h('span.chg', { title: 'Changed since you last published' }) : null),
            h('div.hrs', mine.length ? fmtHours(hrs) : roleById(m.role_id)?.name || (m.joined ? 'No shifts' : 'Invited'))))),
        ds.map((d) => {
          const cell = byCell.get(`${m.id}|${d}`) || [];
          return h('td.cell', { class: [d === today ? 'today' : '', manager ? 'editable' : ''].join(' ') },
            cell.map(chip),
            manager ? h(`button.add${cell.length ? '.small' : ''}`, {
              type: 'button', 'aria-label': `Add a shift for ${m.name} on ${fmtDate(d)}`,
              onclick: () => shiftEditor({ memberId: m.id, day: d, onSaved: saved }),
            }, icon('plus')) : null);
        }));
    });

    const foot = h('tr', h('td', { style: { textAlign: 'left', paddingLeft: '14px' } }, 'Total'),
      ds.map((d) => {
        const list2 = s.shifts.filter((x) => x.day === d);
        const hrs = list2.reduce((a, x) => a + shiftHours(x), 0);
        return h('td', list2.length ? `${new Set(list2.map((x) => x.member_id)).size} on · ${Number(hrs.toFixed(1))}h` : '–');
      }));

    return h('div.card.flush.week-grid', h('table', h('thead', head), h('tbody', rows), manager ? h('tfoot', foot) : null));
  }

  /* ---------- phone day view ---------- */
  function dayView() {
    const ds = days();
    const strip = h('div.day-strip', ds.map((d) => {
      const has = s.shifts.some((x) => x.day === d && (!s.onlyMe || x.member_id === store.biz.me.id));
      return h('button', {
        type: 'button', class: [d === s.day ? 'on' : '', d === today ? 'today' : ''].join(' '), 'aria-label': fmtDate(d, 'long'),
        onclick: () => { s.day = d; draw(); },
      }, h('span.d', DAY_SHORT[parseKey(d).getDay()].slice(0, 3)), h('span.n', parseKey(d).getDate()), h(`span.dot${has ? '' : '.none'}`));
    }));

    const list = people();
    const changed = manager ? changedSet() : new Set();
    const working = list.filter((m) => s.shifts.some((x) => x.member_id === m.id && x.day === s.day));
    const off = list.filter((m) => !working.includes(m));
    const row = (m) => {
      const mine = s.shifts.filter((x) => x.member_id === m.id && x.day === s.day);
      return h('div.person-row', avatar(m),
        h('div.shifts',
          h('div.bold', m.name, m.id === store.biz.me.id && !manager ? ' (you)' : '',
            changed.has(m.id) ? h('span.chg', { title: 'Changed since you last published' }) : null),
          mine.length ? mine.map(chip) : h('div.off', 'Off'),
          manager && mine.length ? h('button.link-btn.small', { type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => shiftEditor({ memberId: m.id, day: s.day, onSaved: saved }) }, '+ Add another') : null),
        manager && !mine.length ? h('button.btn.icon.soft.sm', { type: 'button', 'aria-label': `Add shift for ${m.name}`, onclick: () => shiftEditor({ memberId: m.id, day: s.day, onSaved: saved }) }, icon('plus')) : null);
    };

    const listCard = h('div.card.flush.day-list',
      h('div', { style: { padding: '14px 16px 4px' } }, h('div.bold', fmtDate(s.day, 'long')),
        h('div.small.muted', working.length ? `${working.length} working` : 'Nobody is scheduled')),
      working.map(row),
      off.length && working.length ? h('div.tiny.muted.bold', { style: { padding: '12px 16px 0', letterSpacing: '.05em' } }, 'NOT WORKING') : null,
      off.map(row));

    // Swipe left or right to change the day.
    let sx = null;
    let sy = null;
    listCard.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    listCard.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2.5) return;
      const i = ds.indexOf(s.day) + (dx < 0 ? 1 : -1);
      if (i < 0) changeWeek(-1);
      else if (i > 6) changeWeek(1);
      else { s.day = ds[i]; s.dir = dx < 0 ? 1 : -1; draw(); }
    }, { passive: true });

    return h('div', strip, listCard);
  }

  /* ---------- draw ---------- */
  function draw() {
    weekLabel.textContent = fmtWeek(s.week);
    drawBanner();
    let content;
    if (!manager && !s.weekInfo) {
      content = h('div.card', empty({
        pic: 'rest', title: 'This week isn’t posted yet',
        text: 'Your manager hasn’t published this week. You’ll get an email as soon as they do.',
      }));
    } else if (!store.biz.members.length) {
      content = h('div.card', empty({ pic: 'people', title: 'Add your team first', text: 'Invite people on the Team page, then come back to schedule them.', action: h('a.btn.primary', { href: '/team' }, 'Go to Team') }));
    } else {
      content = narrow() ? dayView() : weekGrid();
    }
    if (s.dir) {
      content.style.animation = `${s.dir > 0 ? 'slide-l' : 'slide-r'} .4s var(--ease) both`;
      s.dir = 0;
    }
    body.replaceChildren(content);
    todayBtn.classList.toggle('hide', s.week === weekStartOf(today, ws));
  }

  /* ---------- actions ---------- */
  function publish() {
    const info = s.weekInfo;
    const update = Boolean(info);
    const people = update ? Number(info.changes || 0) : new Set(s.shifts.map((x) => x.member_id)).size;
    const who = `${people} ${people === 1 ? 'person' : 'people'}`;
    const canEmail = store.biz.emailReady && people > 0;
    const quietBtn = h(`button.btn${canEmail ? '' : '.primary'}`, { type: 'button' }, canEmail ? 'Don’t send emails' : 'Publish');
    const emailBtn = canEmail ? h('button.btn.primary', { type: 'button' }, icon('send'), 'Publish and email') : null;
    const cancel = h('button.btn.ghost', { type: 'button' }, 'Not yet');
    const sh = sheet({
      title: update ? 'Publish your changes?' : `Publish ${fmtWeek(s.week)}?`,
      body: h('div.stack',
        h('p', { style: { color: 'var(--ink-2)' } }, update
          ? 'Your team will see the new version right away.'
          : 'Your team will be able to see this week right away.'),
        canEmail ? h('p', { style: { color: 'var(--ink-2)' } }, update
          ? `You can also email the ${who} whose shifts changed, or publish without emailing anyone.`
          : `You can also email the ${who} on this week their shifts, or publish without emailing anyone.`) : null,
        !store.biz.emailReady ? h('p.form-note', 'Email isn’t set up on the server yet, so nobody will be emailed. The schedule still shows up in the app.') : null),
      foot: [cancel, quietBtn, emailBtn],
    });
    cancel.onclick = () => sh.close();
    const run = (send, btn) => busy(btn, async () => {
      try {
        const res = await api(`/b/${biz.id}/weeks/${s.week}/publish`, { method: 'POST', body: { send } });
        sh.close();
        await reload();
        if (send && res.emailed) toast(`Published! ${res.emailed} email${res.emailed === 1 ? '' : 's'} sent.`);
        else toast('Published! Your team can see it now.');
      } catch (err) { toast(err.message, { error: true }); }
    });
    quietBtn.onclick = () => run(false, quietBtn);
    if (emailBtn) emailBtn.onclick = () => run(true, emailBtn);
  }

  async function discard() {
    if (!await confirmDialog({ title: 'Undo your changes?', text: 'This week goes back to exactly what your team sees now. Nobody gets an email.', ok: 'Undo changes' })) return;
    try {
      await api(`/b/${biz.id}/weeks/${s.week}/discard`, { method: 'POST', body: {} });
      await reload();
      toast('Changes undone.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  function more(anchor) {
    const items = [
      { icon: 'plus', label: 'Add a shift', onClick: () => shiftEditor({ day: s.day || s.week, onSaved: saved }) },
      { icon: 'layers', label: 'Use a template', onClick: () => applyTemplateSheet({ from: s.week, to: addDays(s.week, 6), onDone: reload }) },
      { icon: 'copy', label: 'Copy last week', onClick: copyLastWeek },
      s.weekInfo && Number(s.weekInfo.changes) ? { icon: 'undo', label: 'Undo unpublished changes', onClick: discard } : null,
      s.weekInfo && !Number(s.weekInfo.changes) ? { icon: 'send', label: 'Email everyone again', onClick: () => resendAll() } : null,
      s.weekInfo ? { icon: 'eyeoff', label: 'Unpublish this week', onClick: unpublish } : null,
      s.shifts.length ? { icon: 'trash', label: 'Clear this week', danger: true, onClick: clearWeek } : null,
    ];
    popMenu(anchor, items);
  }

  async function resendAll() {
    if (!await confirmDialog({ title: 'Email everyone again?', text: 'Everyone on this week’s schedule will get their shifts by email again.', ok: 'Send emails' })) return;
    try {
      const res = await api(`/b/${biz.id}/weeks/${s.week}/publish`, { method: 'POST', body: { notify: 'all' } });
      await reload();
      toast(res.emailed ? `${res.emailed} email${res.emailed === 1 ? '' : 's'} sent.` : 'Done!');
    } catch (err) { toast(err.message, { error: true }); }
  }

  async function copyLastWeek() {
    try {
      const res = await api(`/b/${biz.id}/weeks/${s.week}/copy`, { method: 'POST', body: {} });
      await reload();
      toast(res.created ? `Copied ${res.created} shift${res.created === 1 ? '' : 's'} from last week.` : 'Nothing new to copy. Those days are already filled in.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  async function clearWeek() {
    if (!await confirmDialog({ title: 'Clear this week?', text: `All ${s.shifts.length} shifts for ${fmtWeek(s.week)} will be removed.`, ok: 'Clear week', danger: true })) return;
    try {
      await api(`/b/${biz.id}/weeks/${s.week}/clear`, { method: 'POST', body: {} });
      await reload();
      toast('Week cleared.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  async function unpublish() {
    if (!await confirmDialog({ title: 'Unpublish this week?', text: 'Your team won’t be able to see this week until you publish it again. Nobody gets an email about this.', ok: 'Unpublish' })) return;
    try {
      await api(`/b/${biz.id}/weeks/${s.week}/unpublish`, { method: 'POST', body: {} });
      await reload();
      toast('This week is a draft again.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  /* ---------- layout ---------- */
  const todayBtn = h('button.btn.sm', { type: 'button', onclick: () => goToWeek(weekStartOf(today, ws)) }, 'Today');
  const nav = h('div.week-nav',
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Previous week', onclick: () => changeWeek(-1) }, icon('left')),
    weekLabel,
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Next week', onclick: () => changeWeek(1) }, icon('right')),
    todayBtn);

  const actions = manager
    ? h('div.sched-actions',
      h('button.btn.primary.sm', { type: 'button', onclick: () => shiftEditor({ day: s.day || s.week, onSaved: saved }) }, icon('plus'), 'Add shift'),
      h('button.btn.icon.sm', { type: 'button', 'aria-label': 'More options', onclick: (e) => more(e.currentTarget) }, icon('more')))
    : h('div.sched-actions', segmented([[false, 'Everyone'], [true, 'Just me']], s.onlyMe, (v) => {
      s.onlyMe = v;
      localStorage.setItem('onlyMe', v ? '1' : '0');
      draw();
    }));

  const mq = matchMedia('(max-width: 860px)');
  const onMq = () => draw();
  mq.addEventListener('change', onMq);
  onCleanup(() => mq.removeEventListener('change', onMq));

  await load();

  return h('div',
    h('div.page-head', h('div', h('h1', 'Schedule'), h('p', manager ? 'Tap any day to add a shift.' : 'Here’s who’s working and when.'))),
    h('div.sched-bar', nav, actions),
    banner,
    body);
}

/* ---------- Shift details (read only) ---------- */

export function shiftDetails(x) {
  const m = memberById(x.member_id);
  const role = roleById(x.role_id);
  sheet({
    title: fmtDate(x.day, 'long'),
    body: h('div.stack',
      h('div.row', avatar(m), h('div', h('div.bold', m?.name || 'Someone'), role ? roleTag(role) : null)),
      h('div.card', { style: { background: 'var(--bg)', border: '0' } },
        h('div', { style: { fontSize: '24px', fontWeight: '900' } }, `${fmtTime(x.start_time)} – ${fmtTime(x.end_time)}`),
        h('div.muted.bold', `${fmtHours(shiftHours(x))}${x.break_minutes ? ` · ${x.break_minutes} min break` : ''}`)),
      x.notes ? h('div', h('div.label', 'Notes'), h('p', x.notes)) : null),
  });
}

/* ---------- Add / edit a shift ---------- */

export function shiftEditor({ shift, memberId, day, onSaved }) {
  const biz = store.biz.business;
  const editing = Boolean(shift);
  const v = {
    member_id: shift?.member_id ?? memberId ?? null,
    day: shift?.day ?? day ?? todayKey(),
    start_time: shift?.start_time ?? '09:00',
    end_time: shift?.end_time ?? '17:00',
    break_minutes: shift?.break_minutes ?? 0,
    role_id: shift?.role_id ?? (memberId ? memberById(memberId)?.role_id : null) ?? null,
    template_id: shift?.template_id ?? null,
    notes: shift?.notes ?? '',
  };
  const err = errorBox();

  const who = h('select.select', { onchange: (e) => { v.member_id = Number(e.target.value) || null; } },
    v.member_id ? null : h('option', { value: '', selected: true, disabled: true }, 'Pick a person'),
    store.biz.members.map((m) => h('option', { value: m.id, selected: m.id === v.member_id }, m.name)));
  const date = h('input.input', { type: 'date', value: v.day, required: true, onchange: (e) => { v.day = e.target.value; } });
  const start = h('input.input', { type: 'time', value: v.start_time, step: 300 });
  const end = h('input.input', { type: 'time', value: v.end_time, step: 300 });
  const brk = h('select.select', [0, 15, 30, 45, 60, 90].map((n) => h('option', { value: n, selected: n === v.break_minutes }, n ? `${n} minutes` : 'No break')));
  if (![0, 15, 30, 45, 60, 90].includes(v.break_minutes)) brk.prepend(h('option', { value: v.break_minutes, selected: true }, `${v.break_minutes} minutes`));
  const role = h('select.select', h('option', { value: '' }, 'No role'),
    store.biz.roles.map((r) => h('option', { value: r.id, selected: r.id === v.role_id }, r.name)));
  const notes = h('textarea.textarea', { placeholder: 'Anything they should know? (optional)', maxlength: 300 });
  notes.value = v.notes;
  const total = h('div.pill.teal');

  const updateTotal = () => {
    v.start_time = start.value || v.start_time;
    v.end_time = end.value || v.end_time;
    v.break_minutes = Number(brk.value);
    total.replaceChildren(icon('clock'), fmtHours(shiftHours(v)));
    total.querySelector('svg').style.cssText = 'width:14px;height:14px';
  };
  start.oninput = updateTotal;
  end.oninput = updateTotal;
  brk.onchange = updateTotal;
  role.onchange = () => { v.role_id = role.value ? Number(role.value) : null; };
  updateTotal();

  let tplPick = null;
  if (store.biz.templates.length) {
    tplPick = h('div.tpl-pick');
    const drawTpl = () => tplPick.replaceChildren(...store.biz.templates.map((t) => h('button', {
      type: 'button', class: v.template_id === t.id ? 'on' : '', style: { '--c': cvar(t.color) },
      onclick: () => {
        v.template_id = v.template_id === t.id ? null : t.id;
        if (v.template_id) {
          start.value = t.start_time;
          end.value = t.end_time;
          brk.value = String(t.break_minutes);
          if (![...brk.options].some((o) => o.value === String(t.break_minutes))) {
            brk.prepend(h('option', { value: t.break_minutes }, `${t.break_minutes} minutes`));
            brk.value = String(t.break_minutes);
          }
          if (t.role_id) { role.value = String(t.role_id); v.role_id = t.role_id; }
          if (t.notes && !notes.value) notes.value = t.notes;
          updateTotal();
        }
        drawTpl();
      },
    }, h('div.n', t.name), h('div.t', fmtRange(t)))));
    drawTpl();
  }

  const save = h('button.btn.primary', { type: 'button' }, editing ? 'Save' : 'Add shift');
  const del = editing ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Delete') : null;
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');

  const s = sheet({
    title: editing ? 'Edit shift' : 'New shift',
    body: h('div.stack',
      err,
      tplPick ? h('div.field', h('div.label', 'Start from a template'), tplPick) : null,
      h('div.grid-2.collapse', field('Who', who), field('Day', date)),
      h('div.grid-2', field('Starts', start), field('Ends', end)),
      h('div.grid-2', field('Break', brk), field('Role', role)),
      field('Notes', notes),
      h('div.row.between', h('span.small.muted', v.end_time <= v.start_time ? 'Ends the next day' : ''), total)),
    foot: [del, cancel, save],
  });

  cancel.onclick = () => s.close();
  save.onclick = () => busy(save, async () => {
    err.clear();
    if (!who.value) { err.show('Pick who is working this shift.'); return; }
    const body = { ...v, member_id: Number(who.value), day: date.value, start_time: start.value, end_time: end.value, break_minutes: Number(brk.value), role_id: role.value ? Number(role.value) : null, notes: notes.value };
    try {
      const res = editing
        ? await api(`/b/${biz.id}/shifts/${shift.id}`, { method: 'PATCH', body })
        : await api(`/b/${biz.id}/shifts`, { method: 'POST', body });
      s.close();
      toast(editing ? 'Shift updated' : 'Shift added');
      onSaved?.({ action: editing ? 'update' : 'add', shift: res.shift });
    } catch (ex) { err.show(ex.message); }
  });
  if (del) {
    del.onclick = () => busy(del, async () => {
      try {
        await api(`/b/${biz.id}/shifts/${shift.id}`, { method: 'DELETE' });
        s.close();
        toast('Shift removed');
        onSaved?.({ action: 'delete', id: shift.id });
      } catch (ex) { err.show(ex.message); }
    });
  }
}
