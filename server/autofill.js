// "Fill the week": hands out the week's template shifts to the team.
// Regular shifts go in first. Then every template slot goes to the best person:
// someone who is free, has the right role, likes that shift, and is furthest under the hours they asked for.
// If nobody is free for a slot it still gets handed out, to whoever is least bad, and is counted as flagged
// so the manager can see it (it shows with a warning on the schedule).
import { checkShift, hoursOf, weekdayOf, span } from '../public/js/rules.js';

function addDays(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

const SHIFT_INSERT = `INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`;

export async function fillWeek(t, bizId, start, { replace = false, memberIds = null } = {}) {
  const end = addDays(start, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));

  if (replace) await t.q('DELETE FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [bizId, start, end]);

  const [templates, allMembers, availability, timeoff, regular, existing] = await Promise.all([
    t.q('SELECT * FROM templates WHERE business_id = $1 ORDER BY start_time, id', [bizId]),
    t.q('SELECT * FROM members WHERE business_id = $1 ORDER BY id', [bizId]),
    t.q('SELECT * FROM availability WHERE business_id = $1', [bizId]),
    t.q(`SELECT * FROM time_off WHERE business_id = $1 AND status <> 'denied' AND end_date >= $2 AND start_date < $3`, [bizId, start, end]),
    t.q('SELECT * FROM regular_shifts WHERE business_id = $1 ORDER BY id', [bizId]),
    t.q('SELECT * FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [bizId, start, end]),
  ]);
  // People who said 0 hours a week aren't handed shifts automatically.
  const members = allMembers.filter((m) => (!memberIds || memberIds.includes(m.id)) && m.pref_hours !== 0);
  const byId = new Map(allMembers.map((m) => [m.id, m]));

  const shifts = existing.map((s) => ({ ...s }));
  const ctx = { availability, timeoff, shifts, templates };
  const added = [];
  let flagged = 0;
  let unfilled = 0;
  let regularSkipped = 0;
  let tempId = -1;

  const hours = new Map();
  for (const s of shifts) hours.set(s.member_id, (hours.get(s.member_id) || 0) + hoursOf(s));
  const add = (s) => {
    const row = { ...s, id: tempId-- };
    shifts.push(row);
    added.push(row);
    hours.set(s.member_id, (hours.get(s.member_id) || 0) + hoursOf(s));
  };

  /* 1. Regular shifts the manager set up for specific people. */
  for (const r of regular) {
    const m = byId.get(r.member_id);
    if (!m) continue;
    const tpl = templates.find((x) => x.id === r.template_id);
    for (const day of days) {
      if (!r.days.includes(weekdayOf(day))) continue;
      const s = {
        member_id: m.id, day, start_time: r.start_time, end_time: r.end_time, break_minutes: r.break_minutes,
        role_id: r.role_id, template_id: r.template_id, notes: tpl?.notes || '',
      };
      const already = shifts.some((o) => o.member_id === m.id && o.day === day && o.start_time === s.start_time && o.end_time === s.end_time);
      if (already) continue;
      const { problems } = checkShift(s, { ...ctx, name: m.name });
      if (problems.some((p) => p.level === 'bad')) { regularSkipped++; continue; }
      add(s);
    }
  }

  /* 2. Work out how many people each template still needs on each day. */
  const matches = (s, tpl) => s.template_id === tpl.id
    || (s.start_time === tpl.start_time && s.end_time === tpl.end_time && (!tpl.role_id || s.role_id === tpl.role_id));
  const slots = [];
  days.forEach((day, di) => {
    for (const tpl of templates) {
      if (!(tpl.days || []).includes(weekdayOf(day))) continue;
      const have = shifts.filter((s) => s.day === day && matches(s, tpl)).length;
      for (let i = have; i < (tpl.staff || 1); i++) slots.push({ tpl, day, di });
    }
  });

  const shiftFor = (slot, m) => ({
    member_id: m.id, day: slot.day, start_time: slot.tpl.start_time, end_time: slot.tpl.end_time,
    break_minutes: slot.tpl.break_minutes, role_id: slot.tpl.role_id, template_id: slot.tpl.id, notes: slot.tpl.notes || '',
  });
  const overlapsExisting = (s) => shifts.some((o) => o.member_id === s.member_id && o.day === s.day
    && (() => { const a = span(o.start_time, o.end_time); const b = span(s.start_time, s.end_time); return a[0] < b[1] && b[0] < a[1]; })());
  const isFree = (slot, m) => {
    const s = shiftFor(slot, m);
    return !checkShift(s, { ...ctx, name: m.name }).problems.some((p) => p.level === 'bad');
  };

  // Hardest slots first: the ones the fewest people can take.
  for (const slot of slots) slot.free = members.filter((m) => isFree(slot, m)).length;
  slots.sort((a, b) => a.free - b.free || hoursOf(b.tpl) - hoursOf(a.tpl) || a.di - b.di);

  slots.forEach((slot, si) => {
    const scored = [];
    for (const m of members) {
      const s = shiftFor(slot, m);
      if (overlapsExisting(s)) continue; // never double book
      const { problems, likes } = checkShift(s, { ...ctx, name: m.name });
      const bad = problems.some((p) => p.level === 'bad');
      const warn = problems.some((p) => p.level === 'warn');
      const h = hours.get(m.id) || 0;
      const len = hoursOf(s);
      let score = 0;
      if (likes) score += 30;
      if (slot.tpl.role_id) score += m.role_id === slot.tpl.role_id ? 40 : m.role_id ? -40 : -5;
      if (m.pref_hours != null) {
        if (h + len <= m.pref_hours + 0.01) score += 20 + (m.pref_hours - h);
        else score -= 20 + (h + len - m.pref_hours) * 4;
      } else {
        score -= h * 1.5; // nobody said how many hours: spread it out evenly
      }
      if (shifts.some((o) => o.member_id === m.id && o.day === slot.day)) score -= 60; // already working that day
      if (warn) score -= 25;
      score += ((m.id * 7 + slot.di * 3 + si) % 5) * 0.1; // small tie breaker so it isn't always the same person
      scored.push({ m, s, bad, score });
    }
    const good = scored.filter((x) => !x.bad);
    const pool = good.length ? good : scored;
    if (!pool.length) { unfilled++; return; }
    pool.sort((a, b) => b.score - a.score);
    if (!good.length) flagged++;
    add(pool[0].s);
  });

  for (const s of added) {
    await t.q(SHIFT_INSERT, [bizId, s.member_id, s.day, s.start_time, s.end_time, s.break_minutes, s.role_id, s.template_id, s.notes]);
  }
  return { created: added.length, flagged, unfilled, regularSkipped, needed: slots.length };
}
