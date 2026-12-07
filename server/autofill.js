// "Fill the week": hands out the week's open template shifts to the team.
//
// The order of what matters:
//   1. Never give someone a shift when they said they can't work, have approved time off, or already work then.
//   2. Cover as many shifts as possible. If giving someone the shift they'd like means another shift ends up
//      with nobody, they get the other one instead (it moves people around to make room, not just first come).
//   3. Only then: priority people for a template, shifts people like, the right role, the hours people asked for,
//      and not stacking two shifts on one day.
// Shifts nobody can take stay open (they show at the top of the schedule) unless the manager asks to fill them
// anyway, in which case they go to the best fit and are flagged.
import { checkShift, hoursOf, span, openSlots, weekdayOf } from '../public/js/rules.js';

function addDays(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

const SHIFT_INSERT = `INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`;

const clash = (a, b) => {
  if (a.day !== b.day) return false;
  const x = span(a.start_time, a.end_time);
  const y = span(b.start_time, b.end_time);
  return x[0] < y[1] && y[0] < x[1];
};

export async function fillWeek(t, bizId, start, { replace = false, memberIds = null, fillAnyway = false } = {}) {
  const end = addDays(start, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));

  if (replace) await t.q('DELETE FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [bizId, start, end]);

  const [templates, allMembers, availability, timeoff, regular, existing, skips] = await Promise.all([
    t.q('SELECT * FROM templates WHERE business_id = $1 ORDER BY start_time, id', [bizId]),
    t.q('SELECT * FROM members WHERE business_id = $1 ORDER BY id', [bizId]),
    t.q('SELECT * FROM availability WHERE business_id = $1', [bizId]),
    t.q(`SELECT * FROM time_off WHERE business_id = $1 AND status <> 'denied' AND end_date >= $2 AND start_date < $3`, [bizId, start, end]),
    t.q('SELECT * FROM regular_shifts WHERE business_id = $1 ORDER BY id', [bizId]),
    t.q('SELECT * FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [bizId, start, end]),
    t.q('SELECT template_id, day, count FROM open_skips WHERE business_id = $1 AND day >= $2 AND day < $3', [bizId, start, end]),
  ]);
  const members = allMembers.filter((m) => !memberIds || memberIds.includes(m.id));
  const byId = new Map(allMembers.map((m) => [m.id, m]));

  // Shifts that are already decided: the ones on the week now, plus regular shifts added below.
  const fixed = existing.map((s) => ({ ...s }));
  const ctx = { availability, timeoff, shifts: fixed, templates };
  const added = [];
  let regularSkipped = 0;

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
      if (fixed.some((o) => o.member_id === m.id && o.day === day && o.start_time === s.start_time && o.end_time === s.end_time)) continue;
      const { problems } = checkShift(s, { ...ctx, name: m.name });
      if (problems.some((p) => p.level === 'bad')) { regularSkipped++; continue; }
      fixed.push(s);
      added.push(s);
    }
  }

  /* 2. Every open spot left on the week. */
  const slots = [];
  for (const o of openSlots({ templates, shifts: fixed, days, skips })) {
    for (let i = 0; i < o.n; i++) {
      const tpl = o.tpl;
      slots.push({
        key: slots.length, tpl, day: o.day, start_time: tpl.start_time, end_time: tpl.end_time, hours: hoursOf(tpl), m: null,
      });
    }
  }

  const fixedHours = new Map();
  const fixedDays = new Map();
  for (const s of fixed) {
    fixedHours.set(s.member_id, (fixedHours.get(s.member_id) || 0) + hoursOf(s));
    if (!fixedDays.has(s.member_id)) fixedDays.set(s.member_id, new Set());
    fixedDays.get(s.member_id).add(s.day);
  }

  // Who could take each spot at all, and how much it suits them.
  for (const slot of slots) {
    slot.options = new Map();
    for (const m of members) {
      const s = { member_id: m.id, day: slot.day, start_time: slot.start_time, end_time: slot.end_time, template_id: slot.tpl.id };
      const { problems, likes } = checkShift(s, { ...ctx, name: m.name });
      if (problems.some((p) => p.level === 'bad')) continue;
      let score = 0;
      const rank = (slot.tpl.priority || []).indexOf(m.id);
      if (rank >= 0) score += 200 - rank * 10;
      if (likes) score += 30;
      if (slot.tpl.role_id) score += m.role_id === slot.tpl.role_id ? 40 : m.role_id ? -40 : -5;
      if (problems.length) score -= 80; // asked for time off that hasn't been answered
      if (m.pref_hours === 0) score -= 150; // said they don't want hours
      score += ((m.id * 7 + slot.key * 3) % 5) * 0.1; // tiny tie breaker
      slot.options.set(m.id, score);
    }
  }

  /* 3. Hand them out. */
  const mine = new Map(members.map((m) => [m.id, []]));
  const assign = (slot, id) => { slot.m = id; mine.get(id).push(slot); };
  const unassign = (slot) => { const l = mine.get(slot.m); l.splice(l.indexOf(slot), 1); slot.m = null; };

  // How good a person's week looks with these spots.
  function fit(id, list) {
    const m = byId.get(id);
    let total = 0;
    let hrs = fixedHours.get(id) || 0;
    const seen = new Set(fixedDays.get(id) || []);
    for (const slot of list) {
      total += slot.options.get(id) ?? -300;
      hrs += slot.hours;
      if (seen.has(slot.day)) total -= 60; else seen.add(slot.day);
    }
    if (m.pref_hours != null) {
      total -= hrs > m.pref_hours ? (hrs - m.pref_hours) * 6 : (m.pref_hours - hrs) * 1.5;
    } else {
      total -= hrs * hrs * 0.08; // nobody said: spread hours out evenly
    }
    return total;
  }
  const gain = (slot, id) => fit(id, [...mine.get(id), slot]) - fit(id, mine.get(id));

  // Step one is purely about covering shifts: try the best fit first, and if they're busy then,
  // see whether the shift they're on could go to someone else instead.
  function place(slot, visited) {
    const order = [...slot.options.keys()].sort((a, b) => gain(slot, b) - gain(slot, a));
    for (const id of order) {
      if (visited.has(id)) continue;
      visited.add(id);
      const busy = mine.get(id).filter((o) => clash(o, slot));
      if (!busy.length) { assign(slot, id); return true; }
      if (busy.length === 1) {
        const other = busy[0];
        unassign(other);
        assign(slot, id);
        if (place(other, visited)) return true;
        unassign(slot);
        assign(other, id);
      }
    }
    return false;
  }
  // Hardest first: spots the fewest people can take.
  const order = [...slots].sort((a, b) => a.options.size - b.options.size || b.hours - a.hours || a.day.localeCompare(b.day));
  for (const slot of order) place(slot, new Set());

  // Step two: now that coverage is settled, shuffle who has what to suit people better.
  // Only moves and swaps between people, so nothing that was covered ever ends up open.
  const free = (id, slot, without) => !mine.get(id).some((o) => o !== without && clash(o, slot));
  for (let pass = 0; pass < 12; pass++) {
    let better = false;
    for (const slot of slots) {
      if (slot.m == null) continue;
      const a = slot.m;
      for (const b of slot.options.keys()) {
        if (b === a || !free(b, slot)) continue;
        const without = mine.get(a).filter((o) => o !== slot);
        const delta = fit(a, without) + fit(b, [...mine.get(b), slot]) - fit(a, mine.get(a)) - fit(b, mine.get(b));
        if (delta > 0.5) { unassign(slot); assign(slot, b); better = true; break; }
      }
    }
    const taken = slots.filter((x) => x.m != null);
    for (let i = 0; i < taken.length; i++) {
      for (let j = i + 1; j < taken.length; j++) {
        const x = taken[i];
        const y = taken[j];
        const a = x.m;
        const b = y.m;
        if (a === b || !x.options.has(b) || !y.options.has(a)) continue;
        if (!free(a, y, x) || !free(b, x, y)) continue;
        const aNow = mine.get(a);
        const bNow = mine.get(b);
        const aNext = [...aNow.filter((o) => o !== x), y];
        const bNext = [...bNow.filter((o) => o !== y), x];
        const delta = fit(a, aNext) + fit(b, bNext) - fit(a, aNow) - fit(b, bNow);
        if (delta > 0.5) {
          unassign(x); unassign(y); assign(x, b); assign(y, a);
          better = true;
        }
      }
    }
    if (!better) break;
  }

  // Shifts nobody can take: leave them open, or (if asked) give them to the best fit and flag them.
  let flagged = 0;
  if (fillAnyway) {
    for (const slot of slots) {
      if (slot.m != null) continue;
      let best = null;
      for (const m of members) {
        const s = { day: slot.day, start_time: slot.start_time, end_time: slot.end_time };
        if (fixed.some((o) => o.member_id === m.id && clash(o, s)) || !free(m.id, slot)) continue; // never double book
        const g = fit(m.id, [...mine.get(m.id), slot]) - fit(m.id, mine.get(m.id))
          + (slot.tpl.role_id && m.role_id === slot.tpl.role_id ? 40 : 0);
        if (!best || g > best.g) best = { id: m.id, g };
      }
      if (best) { slot.options.set(best.id, -300); assign(slot, best.id); flagged++; }
    }
  }

  for (const slot of slots) {
    if (slot.m == null) continue;
    added.push({
      member_id: slot.m, day: slot.day, start_time: slot.tpl.start_time, end_time: slot.tpl.end_time,
      break_minutes: slot.tpl.break_minutes, role_id: slot.tpl.role_id, template_id: slot.tpl.id, notes: slot.tpl.notes || '',
    });
  }
  for (const s of added) {
    await t.q(SHIFT_INSERT, [bizId, s.member_id, s.day, s.start_time, s.end_time, s.break_minutes, s.role_id, s.template_id, s.notes]);
  }
  const open = slots.filter((x) => x.m == null).length;
  return { created: added.length, flagged, open, unfilled: open, regularSkipped, needed: slots.length };
}
