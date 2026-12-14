import {
  h, icon, api, store, isManager, roleById, memberById, templateById, toast, busy, errorBox, field, sheet, confirmDialog,
  popMenu, avatar, roleTag, cvar, empty, toggle, segmented, shiftColor, shiftCheck, availCtx, dayToggles, loadBusiness, morph,
  todayKey, addDays, weekStartOf, fmtDate, fmtWeek, fmtRange, fmtTime, fmtHours, shiftHours, parseKey, DAY_SHORT,
  noteButton,
} from '../lib.js';
import { applyTemplateSheet } from './templates.js';
import { dayNotes, openSlots } from '../rules.js';

const narrow = () => matchMedia('(max-width: 860px)').matches;

// Undo history per business. Kept while the app is open, so leaving the page and coming back keeps it.
const HISTORY = new Map();
const SNAP_KEYS = ['id', 'member_id', 'day', 'start_time', 'end_time', 'break_minutes', 'role_id', 'template_id', 'notes'];
function snapOf(week, data) {
  const to = addDays(week, 6);
  return {
    from: week, to,
    shifts: (data.shifts || []).filter((x) => x.id > 0 && x.day >= week && x.day <= to)
      .map((x) => Object.fromEntries(SNAP_KEYS.map((k) => [k, x[k] ?? null]))),
    skips: (data.skips || []).filter((k) => k.day >= week && k.day <= to).map((k) => ({ template_id: k.template_id, day: k.day, count: Number(k.count) })),
  };
}
const snapKey = (p) => JSON.stringify([
  [...p.shifts].sort((a, b) => a.id - b.id),
  [...p.skips].sort((a, b) => (a.day + a.template_id).localeCompare(b.day + b.template_id)),
]);
const sameSnap = (a, b) => snapKey(a) === snapKey(b);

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
    skips: [],
  };
  s.day = today >= s.week && today < addDays(s.week, 7) ? today : s.week;

  const weekLabel = h('div.label', { title: 'Back to this week', onclick: () => goToWeek(weekStartOf(today, ws)) });
  const banner = h('div');
  const body = h('div');

  // Weeks we've already fetched, so flipping back and forth is instant.
  const cache = new Map();
  const fetchWeek = (week) => api(`/b/${biz.id}/shifts?from=${week}&to=${addDays(week, 6)}`)
    .then((d) => { cache.set(week, d); return d; });
  const useData = (data) => {
    s.shifts = data.shifts;
    s.posted = data.posted || [];
    s.skips = data.skips || [];
    s.base = snapOf(s.week, data); // the last state the server confirmed, for undo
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
    s.fresh = true;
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
    if (viewKey() === s.drawnKey) return; // nothing changed, so leave the screen alone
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
    s.fresh = true;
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

  /* ---------- undo and redo ---------- */
  // Each step remembers how the week looked before and after, so it can be put back either way.
  if (!HISTORY.has(biz.id)) HISTORY.set(biz.id, { past: [], future: [], busy: false });
  const hist = HISTORY.get(biz.id);

  // Something changed in the shift editor (add, edit or delete).
  function edited(change) {
    const before = s.base;
    saved(change);
    const label = change?.action === 'delete' ? 'deleting a shift' : change?.action === 'add' ? 'adding a shift' : 'changing a shift';
    finish(label, before, change?.shift);
  }

  async function tracked(label, fn) {
    const before = s.base;
    const result = await fn();
    await finish(label, before);
    return result;
  }

  // Save a step once the server has the new version.
  async function finish(label, before, moved) {
    if (!before) return;
    try {
      const week = before.from;
      const parts = [{ before, after: snapOf(week, await fetchWeek(week)) }];
      // A shift moved into another week changes that week too.
      if (moved && (moved.day < week || moved.day > before.to)) {
        const w2 = weekStartOf(moved.day, ws);
        const after2 = snapOf(w2, await fetchWeek(w2));
        parts.push({ before: { ...after2, shifts: after2.shifts.filter((x) => x.id !== moved.id) }, after: after2 });
      }
      if (parts.every((x) => sameSnap(x.before, x.after))) return;
      hist.past.push({ label, week, parts });
      if (hist.past.length > 60) hist.past.shift();
      hist.future = [];
      drawHist();
    } catch { /* if this fails the step just isn't saved for undo */ }
  }

  async function travel(dir) {
    const from = dir < 0 ? hist.past : hist.future;
    const to = dir < 0 ? hist.future : hist.past;
    if (hist.busy || !from.length) return;
    const step = from.pop();
    hist.busy = true;
    drawHist();
    const parts = step.parts.map((x) => (dir < 0 ? x.before : x.after));
    // Show it right away when it's the week on screen.
    const here = parts.find((x) => x.from === s.week);
    if (here) {
      s.seen = new Set(s.shifts.map((x) => x.id));
      s.shifts = here.shifts.map((x) => ({ ...x }));
      s.skips = here.skips.map((x) => ({ ...x }));
      s.dir = 0;
      draw();
    }
    try {
      await api(`/b/${biz.id}/shifts/restore`, { method: 'POST', body: { parts } });
      to.push(step);
      cache.clear();
      if (step.week !== s.week) await goToWeek(step.week);
      else await reload();
      toast(`${dir < 0 ? 'Undid' : 'Redid'} ${step.label}`);
    } catch (err) {
      from.push(step);
      toast(err.message, { error: true });
      cache.clear();
      reload().catch(() => {});
    } finally {
      hist.busy = false;
      drawHist();
    }
  }

  const undoBtn = h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Undo', onclick: () => travel(-1) }, icon('undo'));
  const redoBtn = h('button.btn.icon.sm', { type: 'button', 'aria-label': 'Redo', onclick: () => travel(1) }, icon('redo'));
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  function drawHist() {
    const u = hist.past.at(-1);
    const r = hist.future.at(-1);
    undoBtn.disabled = !u || hist.busy;
    redoBtn.disabled = !r || hist.busy;
    undoBtn.title = u ? `Undo ${u.label} (${mac ? '⌘Z' : 'Ctrl+Z'})` : 'Nothing to undo';
    redoBtn.title = r ? `Redo ${r.label} (${mac ? '⇧⌘Z' : 'Ctrl+Y'})` : 'Nothing to redo';
  }
  drawHist();

  if (manager) {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const isUndo = k === 'z' && !e.shiftKey;
      const isRedo = k === 'y' || (k === 'z' && e.shiftKey);
      if (!isUndo && !isRedo) return;
      // Leave typing alone, and don't change things behind an open window.
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || document.querySelector('.backdrop')) return;
      e.preventDefault();
      travel(isUndo ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    onCleanup(() => window.removeEventListener('keydown', onKey));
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
    // Every version of the banner is exactly the same size, so nothing below it ever moves.
    const text = (bold, short, rest) => h('div.grow.banner-text', h('b.full', bold), h('b.short', short), h('span.detail', ` ${rest}`));
    if (!info) {
      banner.append(h('div.status-banner.draft', icon('eyeoff'),
        text('Draft.', 'Draft', count ? 'Your team can’t see this week yet.' : 'Add some shifts, then publish when you’re ready.'),
        h('div.banner-actions',
          count ? h('button.btn.sm.primary', { type: 'button', onclick: () => publish() }, icon('send'), 'Publish') : null)));
    } else if (n > 0) {
      banner.append(h('div.status-banner.changes', icon('bell'),
        text('Changes not published.', 'Not published', `Your team still sees the old version for ${n} ${n === 1 ? 'person' : 'people'}.`),
        h('div.banner-actions',
          h('button.btn.sm.ghost', { type: 'button', onclick: discard, title: 'Go back to what your team sees now' }, 'Discard'),
          h('button.btn.sm.coral', { type: 'button', onclick: () => publish() }, icon('send'), 'Publish'))));
    } else {
      banner.append(h('div.status-banner.live', icon('eye'),
        text('Published.', 'Published', 'Your team can see this week.'),
        h('div.banner-actions')));
    }
  }

  /* ---------- availability hints ---------- */
  function availNotes(memberId, day) {
    if (!manager) return null;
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
      x.notes ? noteButton(x.notes) : null,
    ];
    const style = { '--c': cvar(color), ...(s.seen.has(x.id) ? { animation: 'none' } : {}) };
    const el = h('button.shift-chip', {
      type: 'button', style, class: [level ? `flag-${level}` : '', x.id < 0 ? 'saving' : ''].join(' '),
      title: [...check.problems.map((p) => p.text), x.notes].filter(Boolean).join('\n'),
      onclick: () => (manager ? shiftEditor({ shift: x, shifts: s.shifts, onSaved: edited }) : shiftDetails(x)),
    }, content);
    if (manager && x.id > 0) dnd.source(el, { kind: 'shift', shift: x });
    return el;
  }

  /* ---------- open shifts (template spots nobody has yet) ---------- */
  const anyDayTemplates = () => store.biz.templates.filter((t) => !(t.days || []).length);
  const openFor = (ds) => openSlots({ templates: store.biz.templates, shifts: s.shifts, days: ds, skips: s.skips });

  function openChip(o) {
    const t = o.tpl;
    const el = h('button.open-chip', {
      type: 'button', style: { '--c': cvar(t.color) },
      title: `${t.name}: nobody has this yet. Tap to pick someone, or drag it onto a person.`,
      onclick: () => assignSheet(t, o.day, true),
    }, h('div.t', fmtRange(t)), h('div.r.ellipsis', t.name), o.n > 1 ? h('span.open-n', `×${o.n}`) : null);
    dnd.source(el, { kind: 'open', tpl: t, day: o.day });
    return el;
  }

  // Templates that don't have set days: drag them onto any day, or tap to pick a day and person.
  function tplPill(t, day) {
    const el = h('button.tpl-pill', {
      type: 'button', style: { '--c': cvar(t.color) }, title: `${t.name}, ${fmtRange(t)}`,
      onclick: () => (day ? assignSheet(t, day, false) : shiftEditor({ template: t, day: s.day || s.week, shifts: s.shifts, onSaved: edited })),
    }, h('span.sw'), t.name);
    dnd.source(el, { kind: 'tpl', tpl: t });
    return el;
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
          return h('td.cell', {
            class: [d === today ? 'today' : '', manager ? 'editable' : ''].join(' '),
            ...(manager ? { 'data-drop': 'cell', 'data-member': m.id, 'data-day': d } : {}),
          },
            cell.map(chip),
            availNotes(m.id, d),
            manager ? h(`button.add${cell.length ? '.small' : ''}`, {
              type: 'button', 'aria-label': `Add a shift for ${m.name} on ${fmtDate(d)}`,
              onclick: () => shiftEditor({ memberId: m.id, day: d, shifts: s.shifts, onSaved: edited }),
            }, icon('plus')) : null);
        }));
    });

    const foot = h('tr', h('td', { style: { textAlign: 'left', paddingLeft: '14px' } }, 'Total'),
      ds.map((d) => {
        const list2 = s.shifts.filter((x) => x.day === d);
        const hrs = list2.reduce((a, x) => a + shiftHours(x), 0);
        return h('td', list2.length ? `${new Set(list2.map((x) => x.member_id)).size} on · ${Number(hrs.toFixed(1))}h` : '–');
      }));

    let openRow = null;
    if (manager && store.biz.templates.length) {
      const opens = openFor(ds);
      const total = opens.reduce((a, o) => a + o.n, 0);
      const any = anyDayTemplates();
      openRow = h('tr.open-row',
        h('td.person', h('div.open-h',
          h('div.name', 'Open shifts'),
          h('div.hrs', total ? `${total} not taken yet` : 'Everything’s taken'),
          any.length ? h('div.any-day', any.map((t) => tplPill(t))) : null)),
        ds.map((d) => h('td.cell.open-cell', { class: d === today ? 'today' : '', 'data-drop': 'open', 'data-day': d },
          opens.filter((o) => o.day === d).map(openChip))));
    }

    return h('div.card.flush.week-grid', h('table', h('thead', head), h('tbody', openRow, rows), manager ? h('tfoot', foot) : null));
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
      return h('div.person-row', manager ? { 'data-drop': 'cell', 'data-member': m.id, 'data-day': s.day } : {}, avatar(m),
        h('div.shifts',
          h('div.bold', m.name, m.id === store.biz.me.id && !manager ? ' (you)' : '',
            changed.has(m.id) ? h('span.chg', { title: 'Changed since you last published' }) : null),
          mine.length ? mine.map(chip) : h('div.off', 'Off'),
          availNotes(m.id, s.day),
          manager && mine.length ? h('button.link-btn.small', { type: 'button', style: { alignSelf: 'flex-start' }, onclick: () => shiftEditor({ memberId: m.id, day: s.day, shifts: s.shifts, onSaved: edited }) }, '+ Add another') : null),
        manager && !mine.length ? h('button.btn.icon.soft.sm', { type: 'button', 'aria-label': `Add shift for ${m.name}`, onclick: () => shiftEditor({ memberId: m.id, day: s.day, shifts: s.shifts, onSaved: edited }) }, icon('plus')) : null);
    };

    let openBox = null;
    if (manager && store.biz.templates.length) {
      const opens = openFor([s.day]);
      const total = opens.reduce((a, o) => a + o.n, 0);
      const any = anyDayTemplates();
      openBox = h('div.open-box', { class: total ? '' : 'calm', 'data-drop': 'open', 'data-day': s.day },
        total ? h('div.row.between', h('div.bold.small', 'Open shifts'), h('span.tiny.muted.bold', `${total} not taken`))
          : h('div.small.muted.bold', { style: { marginRight: '4px' } }, 'Open shifts: all taken'),
        opens.length ? h('div.open-list', opens.map(openChip)) : null,
        any.length ? h('div.any-day', any.map((t) => tplPill(t, s.day))) : null,
        total ? h('div.tiny.muted', 'Tap to pick someone, or hold and drag onto a person.') : null);
    }

    return h('div.card.flush.day-list',
      h('div.row.between', { style: { padding: '14px 16px 4px', gap: '8px' } }, h('div.bold', fmtDate(s.day, 'long')),
        h('div.small.muted.bold', working.length ? `${working.length} working` : 'Nobody on yet')),
      openBox,
      working.map(row),
      off.length && working.length ? h('div.tiny.muted.bold', { style: { padding: '12px 16px 0', letterSpacing: '.05em' } }, 'NOT WORKING') : null,
      off.map(row));
  }

  /* ---------- draw ---------- */
  // Everything the week grid is drawn from, to skip redrawing when nothing changed.
  const viewKey = () => JSON.stringify([s.week, s.onlyMe, s.shifts, s.skips, s.weekInfo, store.biz.members, store.biz.templates,
    store.biz.availability, store.biz.timeoff]);

  function draw() {
    s.drawnKey = viewKey();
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
    // Only a new week animates in. Updates after that swap in instantly, with only brand new shifts popping in once.
    if (!s.fresh) {
      // Swap in without any hover fades replaying under the mouse.
      content.classList.add('calm', 'swapping');
      requestAnimationFrame(() => requestAnimationFrame(() => content.classList.remove('swapping')));
    }
    s.fresh = false;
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
    if (!await confirmDialog({ title: 'Discard your changes?', text: 'This week goes back to exactly what your team sees now. Nobody gets an email. You can still bring them back with Redo.', ok: 'Discard changes' })) return;
    try {
      await tracked('discarding changes', () => api(`/b/${biz.id}/weeks/${s.week}/discard`, { method: 'POST', body: {} }));
      await reload();
      toast('Changes discarded.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  function more(anchor) {
    const items = [
      { icon: 'plus', label: 'Add a shift', onClick: () => shiftEditor({ day: s.day || s.week, shifts: s.shifts, onSaved: edited }) },
      { icon: 'layers', label: 'Use a template', onClick: () => { const before = s.base; applyTemplateSheet({ from: s.week, to: addDays(s.week, 6), onDone: async () => { await reload(); await finish('using a template', before); } }); } },
      { icon: 'wand', label: 'Fill the week', onClick: fillWeekSheet },
      { icon: 'copy', label: 'Copy last week', onClick: copyLastWeek },
      s.skips.length ? { icon: 'refresh', label: 'Bring back removed open shifts', onClick: unskip } : null,
      s.weekInfo && Number(s.weekInfo.changes) ? { icon: 'undo', label: 'Discard unpublished changes', onClick: discard } : null,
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
      const res = await tracked('copying last week', () => api(`/b/${biz.id}/weeks/${s.week}/copy`, { method: 'POST', body: {} }));
      await reload();
      toast(res.created ? `Copied ${res.created} shift${res.created === 1 ? '' : 's'} from last week.` : 'Nothing new to copy. Those days are already filled in.');
    } catch (err) { toast(err.message, { error: true }); }
  }

  async function clearWeek() {
    if (!await confirmDialog({ title: 'Clear this week?', text: `All ${s.shifts.length} shifts for ${fmtWeek(s.week)} will be removed.`, ok: 'Clear week', danger: true })) return;
    try {
      await tracked('clearing the week', () => api(`/b/${biz.id}/weeks/${s.week}/clear`, { method: 'POST', body: {} }));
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
    let fillAnyway = false;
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
        h('p', { style: { color: 'var(--ink-2)' } }, 'Pick which days each shift runs and how many people it needs. We’ll make sure nobody gets a shift when they’re unavailable, cover as many shifts as possible, then go by priority people, what people like and the hours they asked for. Nothing is published until you say so.'),
        err,
        h('div.field', h('div.row.between', h('div.label', 'Shifts'), h('div.label', 'People')), rows),
        h('div.field', h('div.label', 'Who can get shifts'), who),
        h('div.setting-row', h('div', h('div.bold', 'Start over'), h('div.small.muted', 'Off keeps the shifts already on this week and fills in around them.')),
          toggle(false, (x) => { replace = x; }, 'Start over')),
        h('div.setting-row', h('div', h('div.bold', 'Fill shifts nobody is free for'),
          h('div.small.muted', 'Off leaves them in Open shifts at the top so you can decide. On gives them to the best fit anyway and marks them.')),
          toggle(false, (x) => { fillAnyway = x; }, 'Fill shifts nobody is free for')),
        count),
      foot: [cancel, go2],
    });
    updateCount();
    cancel.onclick = () => sh.close();
    go2.onclick = () => busy(go2, async () => {
      err.clear();
      if (!people.size) { err.show('Pick at least one person.'); return; }
      try {
        const res = await tracked('filling the week', () => api(`/b/${biz.id}/weeks/${s.week}/autofill`, {
          method: 'POST', body: { templates: plan, member_ids: [...people], replace, fill_anyway: fillAnyway },
        }));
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
    if (r.open) lines.push(h('div.warn-box.warn', icon('alert'), h('div.grow', `${r.open} shift${r.open === 1 ? '' : 's'} had nobody free, so ${r.open === 1 ? 'it’s' : 'they’re'} waiting in Open shifts at the top. Tap ${r.open === 1 ? 'it' : 'one'} to pick who comes in, or drag ${r.open === 1 ? 'it' : 'them'} onto someone.`)));
    if (r.regularSkipped) lines.push(h('p', `${r.regularSkipped} regular shift${r.regularSkipped === 1 ? ' was' : 's were'} skipped because the person is unavailable that day.`));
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

  /* ---------- open shifts: pick someone, drag and drop ---------- */
  const fromTemplate = (t, memberId, day) => ({
    member_id: memberId, day, start_time: t.start_time, end_time: t.end_time, break_minutes: t.break_minutes,
    role_id: t.role_id ?? memberById(memberId)?.role_id ?? null, template_id: t.id, notes: t.notes || '',
  });

  // Check availability first. If they can't work then, ask before going ahead.
  async function okFor(next) {
    const m = memberById(next.member_id);
    const bad = shiftCheck(next, s.shifts).problems.filter((p) => p.level === 'bad');
    if (!bad.length) return true;
    return confirmDialog({
      title: `${m?.name.split(' ')[0] || 'They'} ${m ? 'is' : 'are'} unavailable then`,
      text: `${bad.map((p) => p.text).join(' ')} You can still give it to them. It’ll be marked so you can sort it out later.`,
      ok: 'Give it to them anyway',
    });
  }

  // Show it right away, then save. If saving fails, put things back.
  async function placeShift(next, { moving } = {}) {
    const before = s.base;
    const temp = { ...next, id: moving ? next.id : -Date.now() };
    s.shifts = [...s.shifts.filter((x) => x.id !== temp.id), temp];
    s.seen.delete(temp.id);
    s.dir = 0;
    draw();
    s.seen.add(temp.id); // it popped in once, that's enough
    try {
      const res = moving
        ? await api(`/b/${biz.id}/shifts/${next.id}`, { method: 'PATCH', body: { member_id: next.member_id, day: next.day } })
        : await api(`/b/${biz.id}/shifts`, { method: 'POST', body: next });
      s.shifts = s.shifts.filter((x) => x.id !== temp.id);
      s.seen.add(res.shift.id); // the same shift, now with its real id: don't pop it again
      saved({ action: moving ? 'update' : 'add', shift: res.shift });
      finish(moving ? 'moving a shift' : 'giving out a shift', before);
      return true;
    } catch (err) {
      toast(err.message, { error: true });
      cache.clear();
      reload().catch(() => {});
      return false;
    }
  }

  async function onDrop(p, target) {
    if (target.drop === 'open') {
      const x = p.shift;
      const before = s.base;
      s.shifts = s.shifts.filter((y) => y.id !== x.id);
      draw();
      try {
        await api(`/b/${biz.id}/shifts/${x.id}`, { method: 'DELETE' });
        const nm = memberById(x.member_id)?.name.split(' ')[0];
        toast(nm ? `${nm}’s shift is open again` : 'That shift is open again');
        saved({ action: 'delete', id: x.id });
        finish('opening a shift', before);
      } catch (err) { toast(err.message, { error: true }); reload().catch(() => {}); }
      return;
    }
    const memberId = Number(target.member);
    const day = target.day;
    const next = p.kind === 'shift' ? { ...p.shift, member_id: memberId, day } : fromTemplate(p.tpl, memberId, day);
    if (!await okFor(next)) return;
    const ok = await placeShift(next, { moving: p.kind === 'shift' });
    if (ok && p.kind !== 'shift') toast(`${p.tpl.name} given to ${memberById(memberId)?.name.split(' ')[0]}`);
  }

  // Which drops make sense: shifts go to people, template shifts can go back to open.
  function canDrop(p, t) {
    if (t.drop === 'open') return p.kind === 'shift' && Boolean(p.shift.template_id);
    if (p.kind === 'shift') return !(Number(t.member) === p.shift.member_id && t.day === p.shift.day);
    return true;
  }

  const dnd = dragDrop({ canDrop, onDrop });
  onCleanup(() => dnd.stop());

  // Pick who takes an open shift, with who's free at the top.
  function assignSheet(t, day, isOpen) {
    const pr = t.priority || [];
    const people = store.biz.members.map((m) => {
      const next = fromTemplate(t, m.id, day);
      const c = shiftCheck(next, s.shifts);
      const bad = c.problems.find((x) => x.level === 'bad');
      const warn = c.problems.find((x) => x.level === 'warn');
      const rank = pr.indexOf(m.id);
      const hrs = s.shifts.filter((x) => x.member_id === m.id).reduce((a, x) => a + shiftHours(x), 0);
      const sort = (bad ? 1000 : 0) + (warn ? 500 : 0) - (rank >= 0 ? 100 - rank : 0) - (c.likes ? 20 : 0) + hrs / 100;
      return { m, next, bad, warn, rank, likes: c.likes, hrs, sort };
    }).sort((a, b) => a.sort - b.sort);

    const pick = async (x) => {
      sh.close();
      if (!await okFor(x.next)) return;
      if (await placeShift(x.next)) toast(`${t.name} given to ${x.m.name.split(' ')[0]}`);
    };
    const list = h('div.pick-list', people.map((x) => {
      const want = x.m.pref_hours != null ? ` / ${x.m.pref_hours}` : '';
      return h('button.pick-row', { type: 'button', class: x.bad ? 'no' : x.warn ? 'maybe' : '', onclick: () => pick(x) },
        avatar(x.m, 'sm'),
        h('div.grow',
          h('div.row', { style: { gap: '6px' } }, h('span.bold.ellipsis', x.m.name),
            x.rank >= 0 ? h('span.tag.sun', icon('star'), 'Priority') : null,
            x.likes && !x.bad ? h('span.tag.leaf', 'Prefers this') : null),
          h('div.small.muted.ellipsis', x.bad ? x.bad.text : x.warn ? x.warn.text : `Free · ${Number(x.hrs.toFixed(1))}${want} hrs this week`)),
        h(`span.pick-dot${x.bad ? '.no' : x.warn ? '.maybe' : ''}`));
    }));

    const skip = isOpen ? h('button.btn.ghost.left', { type: 'button' }, 'Not needed this day') : null;
    const cancel = h('button.btn.ghost', { type: 'button' }, 'Cancel');
    const sh = sheet({
      title: 'Who takes this shift?',
      body: h('div.stack',
        h('div.assign-head', { style: { '--c': cvar(t.color) } },
          h('div.bold', t.name), h('div.small.muted', `${fmtDate(day, 'long')} · ${fmtRange(t)}`)),
        list),
      foot: [skip, cancel],
    });
    cancel.onclick = () => sh.close();
    if (skip) {
      skip.onclick = () => busy(skip, async () => {
        try {
          await tracked('removing an open shift', () => api(`/b/${biz.id}/weeks/${s.week}/skip`, { method: 'POST', body: { template_id: t.id, day } }));
          sh.close();
          s.skips = [...s.skips, { template_id: t.id, day, count: 1 }];
          s.dir = 0;
          draw();
          toast('Removed for that day. You can bring it back from the ••• menu.');
          cache.clear();
        } catch (ex) { toast(ex.message, { error: true }); }
      });
    }
  }

  async function unskip() {
    try {
      await tracked('bringing back open shifts', () => api(`/b/${biz.id}/weeks/${s.week}/unskip`, { method: 'POST', body: {} }));
      cache.clear();
      await reload();
      toast('Open shifts are back.');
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
      h('div.undo-redo', undoBtn, redoBtn),
      h('button.btn.sm.fill-btn', { type: 'button', onclick: () => fillWeekSheet() }, icon('wand'), h('span.hide-sm', 'Fill the week')),
      h('button.btn.primary.sm', { type: 'button', onclick: () => shiftEditor({ day: s.day || s.week, shifts: s.shifts, onSaved: edited }) }, icon('plus'), h('span.lbl', 'Add shift')),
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

  return h('div.page-wide',
    h('div.page-head', h('div', h('h1', 'Schedule'), h('p', manager ? 'Drag shifts around, or tap any day to add one.' : 'Here’s who’s working and when.'))),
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

export function shiftEditor({ shift, memberId, day, template, shifts = [], onSaved }) {
  const biz = store.biz.business;
  const editing = Boolean(shift);
  const v = {
    member_id: shift?.member_id ?? memberId ?? null,
    day: shift?.day ?? day ?? todayKey(),
    start_time: shift?.start_time ?? '09:00',
    end_time: shift?.end_time ?? '17:00',
    break_minutes: shift?.break_minutes ?? 0,
    role_id: shift?.role_id ?? (memberId ? memberById(memberId)?.role_id : null) ?? null,
    template_id: shift?.template_id ?? template?.id ?? null,
    notes: shift?.notes ?? '',
  };
  if (template && !shift) {
    Object.assign(v, { start_time: template.start_time, end_time: template.end_time, break_minutes: template.break_minutes, notes: template.notes || '' });
    if (template.role_id) v.role_id = template.role_id;
  }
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
      const note = c.problems.some((p) => p.level === 'bad') ? ' · unavailable then' : c.problems.length ? ' · asked for time off' : c.likes ? ' · prefers this shift' : '';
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

/* ---------- Drag and drop that works with a mouse and with a finger ---------- */
// Mouse: just drag. Touch: press and hold for a moment, then drag (so normal scrolling still works).
function dragDrop({ canDrop, onDrop }) {
  let drag = null;
  let raf = 0;

  const targetAt = (x, y) => {
    // Look under anything floating on top (like a toast) for the spot being dropped on.
    for (const hit of document.elementsFromPoint(x, y)) {
      const el = hit.closest('[data-drop]');
      if (el) return canDrop(drag.payload, el.dataset) ? el : null;
    }
    return null;
  };
  const mark = (el) => {
    if (drag.target === el) return;
    drag.target?.classList.remove('drop-on');
    drag.target = el;
    el?.classList.add('drop-on');
  };
  const tick = () => {
    if (!drag) return;
    const y = drag.y;
    const edge = 90;
    let dy = 0;
    if (y < edge) dy = -Math.ceil((edge - y) / 6);
    else if (y > innerHeight - edge) dy = Math.ceil((y - (innerHeight - edge)) / 6);
    if (dy) { scrollBy(0, dy); mark(targetAt(drag.x, drag.y)); }
    raf = requestAnimationFrame(tick);
  };

  function begin(st) {
    const r = st.el.getBoundingClientRect();
    const ghost = st.el.cloneNode(true);
    ghost.classList.add('drag-ghost');
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    document.body.append(ghost);
    st.el.classList.add('drag-src');
    document.body.classList.add('dragging');
    navigator.vibrate?.(12);
    drag = { ...st, ghost, rect: r, target: null, x: st.x, y: st.y };
    st.started = true;
    raf = requestAnimationFrame(tick);
  }

  function move(x, y) {
    drag.x = x;
    drag.y = y;
    drag.ghost.style.transform = `translate(${x - drag.startX}px, ${y - drag.startY}px) scale(1.05) rotate(-1.5deg)`;
    mark(targetAt(x, y));
  }

  function end(drop) {
    const d = drag;
    drag = null;
    cancelAnimationFrame(raf);
    document.body.classList.remove('dragging');
    d.target?.classList.remove('drop-on');
    // A drag shouldn't also count as a tap.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 120);
    if (drop && d.target) {
      d.ghost.animate([{ opacity: 1 }, { opacity: 0, transform: `${d.ghost.style.transform} scale(.9)` }], { duration: 160, easing: 'ease-out' })
        .finished.then(() => d.ghost.remove(), () => d.ghost.remove());
      // Keep the original faded until the drop is handled, so it doesn't flash back in its old spot.
      Promise.resolve(onDrop(d.payload, { ...d.target.dataset })).finally(() => d.el.classList.remove('drag-src'));
    } else {
      d.el.classList.remove('drag-src');
      d.ghost.animate([{ transform: d.ghost.style.transform }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' })
        .finished.then(() => d.ghost.remove(), () => d.ghost.remove());
    }
  }

  function source(el, payload) {
    el.classList.add('draggable');
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || drag) return;
      const touch = e.pointerType !== 'mouse';
      const st = { el, payload, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, id: e.pointerId, started: false };
      let timer = 0;
      const stopAll = () => {
        clearTimeout(timer);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };
      const onMove = (ev) => {
        if (ev.pointerId !== st.id) return;
        if (!st.started) {
          const dist = Math.hypot(ev.clientX - st.startX, ev.clientY - st.startY);
          if (touch) { if (dist > 10) stopAll(); return; }
          if (dist < 6) return;
          begin(st);
        }
        move(ev.clientX, ev.clientY);
      };
      const onUp = (ev) => { if (ev.pointerId !== st.id) return; stopAll(); if (st.started) end(true); };
      const onCancel = () => { stopAll(); if (st.started) end(false); };
      if (touch) timer = setTimeout(() => { begin(st); move(st.x, st.y); }, 300);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    });
    // Once a touch drag starts, the page shouldn't scroll under the finger.
    el.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  return {
    source,
    stop: () => { if (drag) end(false); },
  };
}
