import {
  h, icon, api, store, isManager, roleById, memberById, templateById, toast, busy, errorBox, field, sheet, confirmDialog,
  popMenu, avatar, roleTag, cvar, empty, toggle, segmented, shiftColor, shiftCheck, availCtx, dayToggles, loadBusiness, morph,
  todayKey, addDays, weekStartOf, fmtDate, fmtWeek, fmtRange, fmtTime, fmtHours, shiftHours, parseKey, DAY_SHORT,
} from '../lib.js';
import { applyTemplateSheet } from './templates.js';
import { dayNotes } from '../rules.js';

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
    showAvail: localStorage.getItem('showAvail') !== '0',
  };
  s.day = today >= s.week && today < addDays(s.week, 7) ? today : s.week;

  const weekLabel = h('div.label');
  const banner = h('div');
  const body = h('div');

  // Weeks we've already fetched, so flipping back and forth is instant.
  const cache = new Map();
  const fetchWeek = (week) => api(`/b/${biz.id}/shifts?from=${week}&to=${addDays(week, 6)}`)
    .then((d) => { cache.set(week, d); return d; });
  const useData = (data) => {
    s.shifts = data.shifts;
    s.posted = data.posted || [];
    s.weekInfo = data.weeks.find((w) => w.week_start === s.week) || null;
  };
  // Quietly fetch the weeks on either side, so the arrows feel instant.
  const prefetch = () => {
    for (const w of [addDays(s.week, -7), addDays(s.week, 7)]) if (!cache.has(w)) fetchWeek(w).catch(() => {});
  };

  async function load() {
    const no = ++s.loadNo;
    const data = await fetchWeek(s.week);
    if (no !== s.loadNo) return;
    useData(data);
    s.seen = new Set();
    draw();
    s.seen = new Set(s.shifts.map((x) => x.id));
    prefetch();
  }

  // Quietly fetch the latest (after our own save, or when someone else changes something).
  async function reload() {
    const no = ++s.loadNo;
    const week = s.week;
    const data = await fetchWeek(week);
    if (no !== s.loadNo || week !== s.week) return;
    useData(data);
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
    cache.clear();
    return reload().catch(() => {});
  }

  onLive(() => { cache.clear(); reload().catch(() => {}); prefetch(); });

  function changeWeek(delta) {
    goToWeek(addDays(s.week, delta * 7), delta);
  }

  async function goToWeek(week, delta) {
    if (week === s.week) return;
    const dir = delta || (week > s.week ? 1 : -1);
    s.week = week;
    s.day = today >= s.week && today < addDays(s.week, 7) ? today : s.week;
    const url = s.week === weekStartOf(today, ws) ? '/schedule' : `/schedule?week=${s.week}`;
    history.replaceState({}, '', url);
    slideLabel(dir);
    const no = ++s.loadNo;
    const cached = cache.get(week);
    if (cached) {
      useData(cached);
      showWeek(dir);
      reload().catch(() => {}); // make sure it's up to date, without any flash
    } else {
      // Slide the old week out while the new one loads, then slide the new one in.
      const old = body.firstElementChild;
      old?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * 26}px)` }],
        { duration: 170, easing: 'cubic-bezier(.4, 0, 1, 1)', fill: 'forwards' });
      try {
        const [data] = await Promise.all([fetchWeek(week), new Promise((r) => setTimeout(r, 150))]);
        if (no !== s.loadNo) return;
        useData(data);
        showWeek(dir);
      } catch (err) {
        old?.getAnimations().forEach((a) => a.cancel());
        toast(err.message, { error: true });
      }
    }
    prefetch();
  }

  function showWeek(dir) {
    s.seen = new Set(s.shifts.map((x) => x.id)); // the whole week slides in, no popping on each shift
    s.dir = dir;
    draw();
  }

  function slideLabel(dir) {
    weekLabel.textContent = fmtWeek(s.week);
    weekLabel.animate([{ opacity: 0, transform: `translateX(${dir * 12}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' });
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

  /* ---------- availability hints ---------- */
  function availNotes(memberId, day) {
    if (!manager || !s.showAvail) return null;
    const notes = dayNotes(memberId, day, availCtx());
    if (!notes.length) return null;
    return h('div.avail-notes', notes.map((n) => h(`div.avail.${n.kind}`, n.text)));
  }

  function hoursLine(m, mine, hrs) {
    const want = manager ? m.pref_hours : null;
    const base = mine.length ? fmtHours(hrs) : roleById(m.role_id)?.name || (m.joined ? 'No shifts' : 'Invited');
    if (want == null) return h('div.hrs', base);
    const cls = hrs > want + 0.01 ? 'over' : hrs >= want - 0.01 && want > 0 ? 'met' : '';
    return h('div.hrs', h(`span.want${cls ? `.${cls}` : ''}`, { title: `Wants ${want} hours a week` }, `${Number(hrs.toFixed(1))} / ${want} hrs`));
  }

  /* ---------- desktop week grid ---------- */
  function chip(x) {
    const role = roleById(x.role_id);
    const tpl = templateById(x.template_id);
    const color = shiftColor(x);
    const check = manager ? shiftCheck(x, s.shifts) : { problems: [] };
    const level = check.problems.some((p) => p.level === 'bad') ? 'bad' : check.problems.length ? 'warn' : '';
    const content = [
      h('div.t', fmtRange(x)), role ? h('div.r.ellipsis', role.name) : tpl ? h('div.r.ellipsis', tpl.name) : null,
      level ? h('span.chip-flag', { 'aria-label': 'Problem with this shift' }, icon('alert')) : null,
    ];
    const style = { '--c': cvar(color), ...(s.seen.has(x.id) ? { animation: 'none' } : {}) };
    return h('button.shift-chip', {
      type: 'button', style, class: level ? `flag-${level}` : '',
      title: [...check.problems.map((p) => p.text), x.notes].filter(Boolean).join('\n'),
      onclick: () => (manager ? shiftEditor({ shift: x, shifts: s.shifts, onSaved: saved }) : shiftDetails(x)),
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
            hoursLine(m, mine, hrs)))),
        ds.map((d) => {
          const cell = byCell.get(`${m.id}|${d}`) || [];
          return h('td.cell', { class: [d === today ? 'today' : '', manager ? 'editable' : ''].join(' ') },
            cell.map(chip),
            availNotes(m.id, d),
            manager ? h(`button.add${cell.length ? '.small' : ''}`, {
              type: 'button', 'aria-label': `Add a shift for ${m.name} on ${fmtDate(d)}`,
              onclick: () => shiftEditor({ memberId: m.id, day: d, shifts: s.shifts, onSaved: saved }),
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
        'data-day': d,
      }, h('span.d', DAY_SHORT[parseKey(d).getDay()].slice(0, 3)), h('span.n', parseKey(d).getDate()), h(`span.dot${has ? '' : '.none'}`));
    }));

    const listWrap = h('div.day-list-wrap');
    const showDay = (d, dir = 0) => {
      if (d === s.day && listWrap.firstChild) return;
      const before = s.day;
      s.day = d;
      for (const btn of strip.children) btn.classList.toggle('on', btn.dataset.day === d);
      const card = dayList(ds);
      const moveDir = dir || (d > before ? 1 : -1);
      if (listWrap.firstChild) {
        card.style.animation = `${moveDir > 0 ? 'slide-l' : 'slide-r'} .32s var(--ease) both`;
      }
      listWrap.replaceChildren(card);
    };
    for (const btn of strip.children) btn.onclick = () => showDay(btn.dataset.day);
    listWrap.append(dayList(ds));

    // Swipe left or right to change the day.
    let sx = null;
    let sy = null;
    listWrap.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    listWrap.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      sx = null;
      if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2.5) return;
      const i = ds.indexOf(s.day) + (dx < 0 ? 1 : -1);
      if (i < 0) changeWeek(-1);
      else if (i > 6) changeWeek(1);
      else showDay(ds[i], dx < 0 ? 1 : -1);
    }, { passive: true });

    return h('div', strip, listWrap);
  }

  function dayList() {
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
          availNotes(m.id, s.day),
          manager && mine.length ? h('button.link-btn.small', { type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => shiftEditor({ memberId: m.id, day: s.day, shifts: s.shifts, onSaved: saved }) }, '+ Add another') : null),
        manager && !mine.length ? h('button.btn.icon.soft.sm', { type: 'button', 'aria-label': `Add shift for ${m.name}`, onclick: () => shiftEditor({ memberId: m.id, day: s.day, shifts: s.shifts, onSaved: saved }) }, icon('plus')) : null);
    };

    return h('div.card.flush.day-list',
      h('div', { style: { padding: '14px 16px 4px' } }, h('div.bold', fmtDate(s.day, 'long')),
        h('div.small.muted', working.length ? `${working.length} working` : 'Nobody is scheduled')),
      working.map(row),
      off.length && working.length ? h('div.tiny.muted.bold', { style: { padding: '12px 16px 0', letterSpacing: '.05em' } }, 'NOT WORKING') : null,
      off.map(row));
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
      content.style.animation = `${s.dir > 0 ? 'slide-l' : 'slide-r'} .34s var(--ease) both`;
      s.dir = 0;
      // Hold the page height for a moment so nothing below jumps while the new week slides in.
      body.style.minHeight = `${body.offsetHeight}px`;
      clearTimeout(s.heightTimer);
      s.heightTimer = setTimeout(() => { body.style.minHeight = ''; }, 380);
    } else if (s.fade) {
      content.style.animation = 'fade-in .25s var(--ease) both';
    }
    s.fade = false;
    body.replaceChildren(content);
    todayBtn.classList.toggle('hide', s.week === weekStartOf(today, ws));
  }

  /* ---------- actions ---------- */
  function publish() {
    const info = s.weekInfo;
    const update = Boolean(info);
    const changed = update ? (info.changed || []) : [...new Set(s.shifts.map((x) => x.member_id))];
    // People who had nothing on the posted week before and now have shifts.
    const hadShifts = new Set((s.posted || []).map((x) => x.member_id));
    const newPeople = update ? changed.filter((id) => !hadShifts.has(id) && s.shifts.some((x) => x.member_id === id)) : changed;
    const n = changed.length;
    const who = `${n} ${n === 1 ? 'person' : 'people'}`;
    // Emails start on for a first publish, or when someone new was added. Time changes for people
    // who were already on the schedule start with emails off.
    let send = !update || newPeople.length > 0;
    const canEmail = store.biz.emailReady && n > 0;
    const hint = h('div.small.muted');
    const setHint = () => {
      if (!update) hint.textContent = send ? `${who} will get their shifts by email.` : 'Nobody gets an email. They’ll still see it in the app.';
      else if (send) hint.textContent = newPeople.length ? `On because ${newPeople.map((id) => memberById(id)?.name.split(' ')[0]).filter(Boolean).join(', ')} ${newPeople.length === 1 ? 'is' : 'are'} new on this week.` : `${who} whose shifts changed will get an email.`;
      else hint.textContent = 'Off since only shifts for people already on the schedule changed. They’ll still see it in the app.';
    };
    setHint();
    const go2 = h('button.btn.primary', { type: 'button' }, icon('send'), 'Publish');
    const cancel = h('button.btn.ghost', { type: 'button' }, 'Not yet');
    const sh = sheet({
      title: update ? 'Publish your changes?' : `Publish ${fmtWeek(s.week)}?`,
      body: h('div.stack',
        h('p', { style: { color: 'var(--ink-2)' } }, update
          ? `Your team will see the new version right away. ${n ? `${who} ${n === 1 ? 'has' : 'have'} changes.` : ''}`
          : 'Your team will be able to see this week right away.'),
        canEmail ? h('div.setting-row',
          h('div', h('div.bold', update ? 'Email the people with changes' : 'Email everyone their shifts'), hint),
          toggle(send, (x) => { send = x; setHint(); }, 'Send emails')) : null,
        !store.biz.emailReady ? h('p.form-note', 'Email isn’t set up on the server yet, so nobody will be emailed. The schedule still shows up in the app.') : null),
      foot: [cancel, go2],
    });
    cancel.onclick = () => sh.close();
    go2.onclick = () => busy(go2, async () => {
      try {
        const res = await api(`/b/${biz.id}/weeks/${s.week}/publish`, { method: 'POST', body: { send: canEmail && send } });
        sh.close();
        await reload();
        if (canEmail && send && res.emailed) toast(`Published! ${res.emailed} email${res.emailed === 1 ? '' : 's'} sent.`);
        else toast('Published! Your team can see it now.');
      } catch (err) { toast(err.message, { error: true }); }
    });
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
      { icon: 'plus', label: 'Add a shift', onClick: () => shiftEditor({ day: s.day || s.week, shifts: s.shifts, onSaved: saved }) },
      { icon: 'layers', label: 'Use a template', onClick: () => applyTemplateSheet({ from: s.week, to: addDays(s.week, 6), onDone: reload }) },
      { icon: 'wand', label: 'Fill the week', onClick: fillWeekSheet },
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

  /* ---------- fill the week ---------- */
  function fillWeekSheet() {
    const b = store.biz;
    if (!b.templates.length) {
      toast('Make some shift templates first. Fill the week uses them.', { error: true });
      return;
    }
    const plan = b.templates.map((t) => ({ id: t.id, days: [...(t.days || [])], staff: t.staff || 1 }));
    const people = new Set(b.members.filter((m) => m.access !== 'owner' && m.pref_hours !== 0).map((m) => m.id));
    if (!people.size) b.members.forEach((m) => people.add(m.id));
    let replace = false;
    const err = errorBox();
    const count = h('div.form-note');
    const updateCount = () => {
      const n = plan.reduce((a, p) => a + p.days.length * p.staff, 0);
      count.textContent = n ? `That’s ${n} shift${n === 1 ? '' : 's'} to hand out to ${people.size} ${people.size === 1 ? 'person' : 'people'}.` : 'Pick the days each shift runs to get started.';
    };

    const rows = h('div.fill-plan', plan.map((p) => {
      const t = b.templates.find((x) => x.id === p.id);
      const num = h('span.num', String(p.staff));
      const step = (d) => { p.staff = Math.min(20, Math.max(1, p.staff + d)); num.textContent = String(p.staff); updateCount(); };
      return h('div.fill-row', { style: { '--c': cvar(t.color) } },
        h('div.fill-name', h('div.bold.ellipsis', t.name), h('div.small.muted', fmtRange(t))),
        dayToggles(p.days, (d) => { p.days = d; updateCount(); }, ws),
        h('div.stepper', { title: 'People needed' },
          h('button.btn.icon.sm.ghost', { type: 'button', 'aria-label': 'Fewer people', onclick: () => step(-1) }, '−'),
          num,
          h('button.btn.icon.sm.ghost', { type: 'button', 'aria-label': 'More people', onclick: () => step(1) }, '+')));
    }));

    const who = h('div.chip-row', b.members.map((m) => {
      const btn = h('button.chip-choice', { type: 'button', class: people.has(m.id) ? 'on' : '' }, m.name.split(' ')[0]);
      btn.onclick = () => { people.has(m.id) ? people.delete(m.id) : people.add(m.id); btn.classList.toggle('on', people.has(m.id)); updateCount(); };
      return btn;
    }));

    const go2 = h('button.btn.primary', { type: 'button' }, icon('wand'), 'Fill the week');
    const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
    const sh = sheet({
      title: `Fill ${fmtWeek(s.week)}`,
      body: h('div.stack',
        h('p', { style: { color: 'var(--ink-2)' } }, 'Pick which days each shift runs and how many people it needs. We’ll hand them out based on when people can work, the hours they asked for, and any regular shifts you set on the Team page. Nothing is published until you say so.'),
        err,
        h('div.field', h('div.row.between', h('div.label', 'Shifts'), h('div.label', 'People')), rows),
        h('div.field', h('div.label', 'Who can get shifts'), who),
        h('div.setting-row', h('div', h('div.bold', 'Start over'), h('div.small.muted', 'Off keeps the shifts already on this week and fills in around them.')),
          toggle(false, (x) => { replace = x; }, 'Start over')),
        count),
      foot: [cancel, go2],
    });
    updateCount();
    cancel.onclick = () => sh.close();
    go2.onclick = () => busy(go2, async () => {
      err.clear();
      if (!people.size) { err.show('Pick at least one person.'); return; }
      try {
        const res = await api(`/b/${biz.id}/weeks/${s.week}/autofill`, {
          method: 'POST', body: { templates: plan, member_ids: [...people], replace },
        });
        sh.close();
        await loadBusiness(biz.id);
        await reload();
        fillResult(res);
      } catch (ex) { err.show(ex.message); }
    });
  }

  function fillResult(r) {
    const lines = [];
    if (r.flagged) lines.push(h('p', `${r.flagged} shift${r.flagged === 1 ? '' : 's'} had nobody free, so ${r.flagged === 1 ? 'it went' : 'they went'} to the best fit and ${r.flagged === 1 ? 'is' : 'are'} marked with a red flag. Tap ${r.flagged === 1 ? 'it' : 'them'} to change.`));
    if (r.unfilled) lines.push(h('p', `${r.unfilled} shift${r.unfilled === 1 ? '' : 's'} couldn’t go to anyone because everyone was already working then.`));
    if (r.regularSkipped) lines.push(h('p', `${r.regularSkipped} regular shift${r.regularSkipped === 1 ? ' was' : 's were'} skipped because the person can’t work that day.`));
    const done = h('button.btn.primary', { type: 'button' }, 'Looks good');
    const sh = sheet({
      title: r.created ? `Added ${r.created} shift${r.created === 1 ? '' : 's'}` : 'Nothing to add',
      body: h('div.stack', { style: { color: 'var(--ink-2)' } },
        r.created ? h('p', 'Look it over, move anything you like, then publish when you’re ready.') : h('p', r.needed ? 'Everything was already filled in.' : 'None of your shifts are set to run this week. Pick some days for them and try again.'),
        ...lines),
      foot: [done],
    });
    done.onclick = () => sh.close();
  }

  /* ---------- layout ---------- */
  const availBtn = h('button.btn.sm', {
    type: 'button', 'aria-pressed': String(s.showAvail), title: 'Show when people can and can’t work',
    onclick: () => {
      s.showAvail = !s.showAvail;
      localStorage.setItem('showAvail', s.showAvail ? '1' : '0');
      availBtn.setAttribute('aria-pressed', String(s.showAvail));
      availBtn.classList.toggle('on', s.showAvail);
      s.fade = true;
      draw();
    },
  }, icon('eye'), h('span.hide-sm', 'Availability'));
  availBtn.classList.toggle('on', s.showAvail);
  const todayBtn = h('button.btn.sm', { type: 'button', onclick: () => goToWeek(weekStartOf(today, ws)) }, 'Today');
  const nav = h('div.week-nav',
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Previous week', onclick: () => changeWeek(-1) }, icon('left')),
    weekLabel,
    h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Next week', onclick: () => changeWeek(1) }, icon('right')),
    todayBtn);

  const actions = manager
    ? h('div.sched-actions',
      availBtn,
      h('button.btn.sm', { type: 'button', onclick: () => fillWeekSheet() }, icon('wand'), h('span.hide-sm', 'Fill the week')),
      h('button.btn.primary.sm', { type: 'button', onclick: () => shiftEditor({ day: s.day || s.week, shifts: s.shifts, onSaved: saved }) }, icon('plus'), 'Add shift'),
      h('button.btn.icon.sm', { type: 'button', 'aria-label': 'More options', onclick: (e) => more(e.currentTarget) }, icon('more')))
    : h('div.sched-actions', segmented([[false, 'Everyone'], [true, 'Just me']], s.onlyMe, (v) => {
      s.onlyMe = v;
      localStorage.setItem('onlyMe', v ? '1' : '0');
      s.fade = true;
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

export function shiftEditor({ shift, memberId, day, shifts = [], onSaved }) {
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

  const who = h('select.select', { onchange: (e) => { v.member_id = Number(e.target.value) || null; check(); } },
    v.member_id ? null : h('option', { value: '', selected: true, disabled: true }, 'Pick a person'),
    store.biz.members.map((m) => h('option', { value: m.id, selected: m.id === v.member_id }, m.name)));
  const date = h('input.input', { type: 'date', value: v.day, required: true, onchange: (e) => { v.day = e.target.value; check(); } });
  const warnBox = h('div');
  const start = h('input.input', { type: 'time', value: v.start_time, step: 300 });
  const end = h('input.input', { type: 'time', value: v.end_time, step: 300 });
  const brk = h('select.select', [0, 15, 30, 45, 60, 90].map((n) => h('option', { value: n, selected: n === v.break_minutes }, n ? `${n} minutes` : 'No break')));
  if (![0, 15, 30, 45, 60, 90].includes(v.break_minutes)) brk.prepend(h('option', { value: v.break_minutes, selected: true }, `${v.break_minutes} minutes`));
  const role = h('select.select', h('option', { value: '' }, 'No role'),
    store.biz.roles.map((r) => h('option', { value: r.id, selected: r.id === v.role_id }, r.name)));
  const notes = h('textarea.textarea', { placeholder: 'Anything they should know? (optional)', maxlength: 300 });
  notes.value = v.notes;
  const total = h('div.pill.teal');
  let save = null;

  const updateTotal = () => {
    v.start_time = start.value || v.start_time;
    v.end_time = end.value || v.end_time;
    v.break_minutes = Number(brk.value);
    total.replaceChildren(icon('clock'), fmtHours(shiftHours(v)));
    total.querySelector('svg').style.cssText = 'width:14px;height:14px';
    check();
  };

  // Warn (gently) when this shift clashes with someone's availability, and note it next to each name.
  let level = '';
  function check() {
    if (!save) return;
    const base = { id: shift?.id, day: date.value || v.day, start_time: start.value || v.start_time, end_time: end.value || v.end_time, template_id: v.template_id };
    for (const o of who.options) {
      const m = memberById(Number(o.value));
      if (!m) continue;
      const c = shiftCheck({ ...base, member_id: m.id }, shifts);
      const note = c.problems.some((p) => p.level === 'bad') ? ' · can’t work then' : c.problems.length ? ' · asked for time off' : c.likes ? ' · likes this shift' : '';
      o.textContent = m.name + note;
    }
    const id = Number(who.value);
    const c = id ? shiftCheck({ ...base, member_id: id }, shifts) : { problems: [] };
    level = c.problems.some((p) => p.level === 'bad') ? 'bad' : c.problems.length ? 'warn' : '';
    const key = c.problems.map((p) => p.text).join('|');
    if (warnBox.dataset.key !== key) {
      warnBox.dataset.key = key;
      morph(warnBox, () => warnBox.replaceChildren(...(c.problems.length ? [h(`div.warn-box.${level}`, icon('alert'),
        h('div.grow', c.problems.map((p) => h('div', p.text)),
          h('div.small', { style: { opacity: '.8', marginTop: '4px' } }, 'You can still add it. It’ll be marked on the schedule so you can fix it later.')))] : [])));
    }
    save.textContent = level === 'bad' ? (editing ? 'Save anyway' : 'Add anyway') : (editing ? 'Save' : 'Add shift');
    save.classList.toggle('coral', level === 'bad');
    save.classList.toggle('primary', level !== 'bad');
  }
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

  save = h('button.btn.primary', { type: 'button' }, editing ? 'Save' : 'Add shift');
  const del = editing ? h('button.btn.danger.left', { type: 'button' }, icon('trash'), 'Delete') : null;
  const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');

  const s = sheet({
    title: editing ? 'Edit shift' : 'New shift',
    body: h('div.stack',
      err,
      tplPick ? h('div.field', h('div.label', 'Start from a template'), tplPick) : null,
      h('div.grid-2.collapse', field('Who', who), field('Day', date)),
      h('div.grid-2', field('Starts', start), field('Ends', end)),
      warnBox,
      h('div.grid-2', field('Break', brk), field('Role', role)),
      field('Notes', notes),
      h('div.row.between', h('span.small.muted', v.end_time <= v.start_time ? 'Ends the next day' : ''), total)),
    foot: [del, cancel, save],
  });
  check();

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
      toast(level === 'bad' ? `${editing ? 'Saved' : 'Added'}. It’s marked so you can sort it out later.` : editing ? 'Shift updated' : 'Shift added');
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
