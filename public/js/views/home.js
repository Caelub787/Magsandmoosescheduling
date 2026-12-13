import {
  h, icon, api, store, isManager, segmented, roleById, memberById, avatar, roleTag, cvar, copyText, loadBusiness, shiftColor,
  todayKey, addDays, weekStartOf, fmtDate, fmtWeek, fmtRange, fmtTime, fmtHours, shiftHours, parseKey, relativeDay, greeting, DAY_SHORT,
  noteButton,
} from '../lib.js';
import { shiftDetails, shiftEditor } from './schedule.js';
import { inviteSheet } from './team.js';
import { templateEditor } from './templates.js';
import { timeOffRequests } from './availability.js';

const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function startsIn(x) {
  const today = todayKey();
  if (x.day !== today) return relativeDay(x.day);
  const [hh, mm] = x.start_time.split(':').map(Number);
  const mins = hh * 60 + mm - (new Date().getHours() * 60 + new Date().getMinutes());
  if (mins <= 0) return 'Happening now';
  if (mins < 60) return `In ${mins} minutes`;
  const hrs = Math.round(mins / 60);
  return `In ${hrs} hour${hrs === 1 ? '' : 's'}`;
}

function shiftLine(x, { showPerson = false } = {}) {
  const role = roleById(x.role_id);
  const m = memberById(x.member_id);
  const d = parseKey(x.day);
  return h('div.shift-line', { class: x.day === todayKey() ? 'today' : x.day < todayKey() ? 'past' : '', style: { '--c': cvar(shiftColor(x)) } },
    showPerson ? avatar(m, 'sm') : h('div.date', h('div.d', DAY_SHORT[d.getDay()]), h('div.n', d.getDate())),
    h('div.bar'),
    h('div.grow',
      h('div.bold', showPerson ? m?.name : fmtRange(x, false)),
      h('div.small.muted', showPerson ? fmtRange(x) : [x.day < todayKey() ? 'Done' : null, role?.name, fmtHours(shiftHours(x))].filter(Boolean).join(' · '))),
    x.notes ? noteButton(x.notes) : null,
    showPerson ? roleTag(role) : h('button.btn.icon.ghost.sm', { type: 'button', 'aria-label': 'Details', onclick: () => shiftDetails(x) }, icon('right')));
}

function nextShiftCard(mine, past = []) {
  const now = nowHM();
  const today = todayKey();
  const next = mine.find((x) => x.day > today || (x.day === today && (x.end_time > now || x.end_time <= x.start_time)));
  if (!next) {
    const last = past.filter((x) => x.day < today || (x.day === today && x.end_time <= now)).at(-1);
    return h('div.next-shift.off', h('div.ring'),
      h('div.lbl.muted', 'Your next shift'),
      h('div.when', 'Nothing coming up yet'),
      h('div.muted', last
        ? `Your last shift was ${fmtDate(last.day, 'long')}. You’ll get an email as soon as your next shifts are posted.`
        : 'You’ll get an email as soon as your shifts are posted.'));
  }
  const role = roleById(next.role_id);
  return h('div.next-shift', h('div.ring'),
    h('div.lbl', 'Your next shift'),
    h('div.when', startsIn(next)),
    h('div.time', `${fmtDate(next.day, 'long')} · ${fmtTime(next.start_time)} – ${fmtTime(next.end_time)}`),
    h('div.meta',
      h('span', fmtHours(shiftHours(next))),
      role ? h('span', role.name) : null,
      next.break_minutes ? h('span', `${next.break_minutes} min break`) : null,
      next.notes ? noteButton(next.notes, { label: 'Note' }) : null));
}

function calendarCard() {
  const url = store.biz.me.calendar_url;
  if (!url) return null;
  const webcal = url.replace(/^https?:/, 'webcal:');
  return h('div.card',
    h('div.card-title', h('h3', icon('calendar'), 'Add to your calendar')),
    h('p.small.muted', { style: { marginBottom: '14px' } }, 'See your shifts in Google Calendar, Apple Calendar or Outlook. They’ll update on their own.'),
    h('div.row.wrap',
      h('a.btn.soft.sm', { href: webcal }, 'Open in calendar app'),
      h('button.btn.sm', { type: 'button', onclick: () => copyText(url, 'Calendar link copied. Paste it into “Add calendar from URL”.') }, icon('copy'), 'Copy link')));
}

function availabilityCard() {
  const biz = store.biz;
  const today = todayKey();
  const mine = biz.timeoff.filter((t) => t.member_id === biz.me.id && t.end_date >= today);
  const pending = mine.filter((t) => t.status === 'pending').length;
  const approved = mine.filter((t) => t.status === 'approved').length;
  const rules = biz.availability.filter((r) => r.member_id === biz.me.id).length;
  return h('a.card.link-card', { href: '/availability' },
    h('div.row', { style: { gap: '14px' } },
      h('div.ico-round', icon('clock')),
      h('div.grow',
        h('div.bold', 'Your availability'),
        h('div.small.muted', [
          rules ? `${rules} time${rules === 1 ? '' : 's'} set` : 'Tell your manager when you can work',
          biz.me.pref_hours != null ? `${biz.me.pref_hours} hrs a week` : null,
          pending ? `${pending} time off waiting` : approved ? `${approved} time off approved` : null,
        ].filter(Boolean).join(' · '))),
      h('span.muted', icon('right'))));
}

export async function homeView() {
  const biz = store.biz;
  const manager = isManager();
  const today = todayKey();
  const ws = biz.business.week_start;
  const week = weekStartOf(today, ws);
  const data = await api(`/b/${biz.business.id}/shifts?from=${week}&to=${addDays(week, 34)}`);
  const all = data.shifts;
  const meId = biz.me.id;
  // Your own shifts always come from the published schedule, the same thing your team sees.
  const mine = (data.posted || all).filter((x) => x.member_id === meId);
  const thisWeek = all.filter((x) => x.day < addDays(week, 7));
  const todays = all.filter((x) => x.day === today).sort((a, b) => a.start_time.localeCompare(b.start_time));
  const first = store.user.name.split(' ')[0];

  const head = h('div.page-head',
    h('div', h('div.kicker', fmtDate(today, 'long')), h('h1', `${greeting()}, ${first}`), h('p.home-head-biz', biz.business.name)));

  const postedToday = (data.posted || all).filter((x) => x.day === today).sort((a, b) => a.start_time.localeCompare(b.start_time));
  const todayCard = (list, draft) => h('div.card',
    h('div.card-title', h('h3', 'Working today'), h('a.small', { href: '/schedule' }, 'Full schedule')),
    list.length ? h('div', list.map((x) => shiftLine(x, { showPerson: true })))
      : h('p.muted', { style: { padding: '6px 0' } }, draft ? 'Nobody is on the schedule today.' : 'Nobody is on the posted schedule today.'));

  // Managers can flip between their own shifts and the team view. Remembered per device.
  const VIEW_KEY = 'home-view';
  let view = localStorage.getItem(VIEW_KEY) === 'team' ? 'team' : 'me';
  const switchTo = (v) => {
    if (v === view) return;
    view = v;
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
    toggle?.set(v);
    const next = v === 'team' ? teamBody() : personal();
    const dir = v === 'team' ? 1 : -1;
    body.animate([{ opacity: 1, transform: 'translateX(0)' }, { opacity: 0, transform: `translateX(${-24 * dir}px)` }],
      { duration: 140, easing: 'ease-in' }).finished.catch(() => {}).then(() => {
      body.replaceChildren(next);
      body.animate([{ opacity: 0, transform: `translateX(${24 * dir}px)` }, { opacity: 1, transform: 'translateX(0)' }],
        { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  };
  const toggle = manager ? segmented([['me', 'My shifts'], ['team', 'Team']], view, switchTo) : null;
  if (toggle) toggle.classList.add('home-toggle');
  if (toggle) head.append(toggle);
  const body = h('div');

  // A small heads up on the personal view when the team side needs you.
  const teamNudge = () => {
    const asks = biz.timeoff.filter((t) => t.status === 'pending' && t.end_date >= today).length;
    const unpublished = data.weeks.filter((w) => Number(w.changes) && w.week_start >= week).length;
    const bits = [
      asks ? `${asks} time off ask${asks === 1 ? '' : 's'}` : null,
      unpublished ? `${unpublished === 1 ? 'A week has' : `${unpublished} weeks have`} changes not published` : null,
    ].filter(Boolean);
    if (!bits.length) return null;
    return h('button.card.link-card.nudge', { type: 'button', onclick: () => switchTo('team') },
      h('div.row', { style: { gap: '14px' } },
        h('div.ico-round.sun', icon('alert')),
        h('div.grow', h('div.bold', 'Your team needs you'), h('div.small.muted', bits.join(' · '))),
        h('span.muted', icon('right'))));
  };

  // Your own shifts, what's on today, and your availability. Everyone gets this; it's the default for managers too.
  const personal = () => {
    const upcoming = mine.filter((x) => x.day >= today);
    const thisWeekMine = mine.filter((x) => x.day < addDays(week, 7));
    const later = upcoming.filter((x) => x.day >= addDays(week, 7));
    const weekHours = thisWeekMine.reduce((a, x) => a + shiftHours(x), 0);
    return h('div.home-grid',
      h('div.col.stagger',
        nextShiftCard(upcoming, mine),
        h('div.card',
          h('div.card-title', h('h3', 'This week'), h('span.pill.teal', fmtHours(weekHours))),
          thisWeekMine.length ? h('div', thisWeekMine.map((x) => shiftLine(x)))
            : h('p.muted', 'You’re not on the schedule this week.')),
        later.length ? h('div.card', h('div.card-title', h('h3', 'Coming up')), h('div', later.map((x) => shiftLine(x)))) : null),
      h('div.col.stagger', manager ? teamNudge() : null, todayCard(postedToday, false), availabilityCard(), calendarCard()));
  };

  if (!manager) return h('div', head, personal());

  // During the free trial, a small reminder for managers (the owner can tap through to pick a plan).
  const plan = biz.plan;
  const trialStrip = plan && (plan.kind === 'trial' || plan.late) ? h(biz.me.access === 'owner' ? 'a.trial-strip' : 'div.trial-strip',
    biz.me.access === 'owner' ? { href: '/billing' } : {},
    icon(plan.late ? 'alert' : 'sparkle'),
    h('span.grow', plan.late ? 'There’s a problem with the last payment for your plan.'
      : `Free trial: ${plan.days_left} ${plan.days_left === 1 ? 'day' : 'days'} left.`),
    biz.me.access === 'owner' ? h('span.bold', plan.late ? 'Check it' : 'See plans') : null) : null;

  /* ---------- manager ---------- */
  const published = data.weeks.find((w) => w.week_start === week);
  const nextWeek = addDays(week, 7);
  const nextPublished = data.weeks.find((w) => w.week_start === nextWeek);
  const nextWeekCount = all.filter((x) => x.day >= nextWeek && x.day < addDays(nextWeek, 7)).length;
  const hours = thisWeek.reduce((a, x) => a + shiftHours(x), 0);
  const scheduledPeople = new Set(thisWeek.map((x) => x.member_id)).size;
  const pending = biz.members.filter((m) => !m.joined).length;

  const steps = [
    [biz.roles.length > 0, 'Add some roles', '/team'],
    [biz.templates.length > 0, 'Make a shift template', '/templates'],
    [biz.members.length > 1, 'Invite your team', '/team'],
    [thisWeek.length > 0 || all.length > 0, 'Put some shifts on the schedule', '/schedule'],
    [data.weeks.length > 0, 'Publish a week', '/schedule'],
  ];
  const done = steps.filter((x) => x[0]).length;
  const checklist = done < steps.length ? h('div.card.checklist',
    h('div.card-title', h('h3', 'Getting started'), h('span.small.muted.bold', `${done} of ${steps.length}`)),
    h('div.progress', { style: { marginBottom: '8px' } }, h('div', { style: { width: '0%' }, ref: (el) => requestAnimationFrame(() => requestAnimationFrame(() => { el.style.width = `${(done / steps.length) * 100}%`; })) })),
    steps.map(([ok, label, href]) => h('div.step', { class: ok ? 'done' : '' },
      h('span.tick', icon('check')),
      h('div.grow.txt', ok ? label : h('a', { href }, label))))) : null;

  const stat = (v, k) => h('div.stat', h('div.v', v), h('div.k', k));

  const weekCard = (start, info, count) => {
    const label = start === week ? 'This week' : 'Next week';
    let status;
    if (!count && !info) status = h('span.pill', 'Empty');
    else if (!info) status = h('span.pill.sun', h('span.dot'), 'Draft');
    else if (Number(info.changes)) status = h('span.pill.coral', h('span.dot'), 'Not published');
    else status = h('span.pill.teal', h('span.dot'), 'Published');
    return h('a.list-item.tap', { href: start === week ? '/schedule' : `/schedule?week=${start}`, style: { color: 'inherit', textDecoration: 'none' } },
      h('div.grow', h('div.title', label), h('div.sub', `${fmtWeek(start)} · ${count} shift${count === 1 ? '' : 's'}`)),
      status, h('span.muted', icon('right')));
  };

  const quick = h('div.card',
    h('div.card-title', h('h3', 'Quick actions')),
    h('div.stack.tight',
      h('button.btn.soft.block', { type: 'button', style: { justifyContent: 'flex-start' }, onclick: () => shiftEditor({ day: today, onSaved: () => window.dispatchEvent(new Event('app:refresh')) }) }, icon('plus'), 'Add a shift'),
      h('button.btn.soft.block', { type: 'button', style: { justifyContent: 'flex-start' }, onclick: () => inviteSheet(async () => { await loadBusiness(biz.business.id); window.dispatchEvent(new Event('app:refresh')); }) }, icon('mail'), 'Invite people'),
      h('button.btn.soft.block', { type: 'button', style: { justifyContent: 'flex-start' }, onclick: () => templateEditor({ onSaved: () => loadBusiness(biz.business.id) }) }, icon('layers'), 'New template')));

  const teamBody = () => h('div.stack.loose',
      checklist,
      h('div.stats.stagger',
        stat(thisWeek.length, 'Shifts this week'),
        stat(Number(hours.toFixed(1)), 'Hours scheduled'),
        stat(`${scheduledPeople}/${biz.members.length}`, 'People working'),
        stat(pending, pending === 1 ? 'Invite pending' : 'Invites pending')),
      timeOffRequests(async () => { await loadBusiness(biz.business.id); window.dispatchEvent(new Event('app:refresh')); }),
      h('div.home-grid',
        h('div.col.stagger',
          todayCard(todays, true),
          h('div.card.flush', h('div', { style: { padding: '18px 20px 6px' } }, h('h3', 'Your weeks')),
            h('div.list', weekCard(week, published, thisWeek.length), weekCard(nextWeek, nextPublished, nextWeekCount)))),
        h('div.col.stagger', quick)));

  body.append(view === 'team' ? teamBody() : personal());
  return h('div', head, trialStrip, body);
}
