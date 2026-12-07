// Availability checks shared by the browser and the server (no DOM in here).

const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const toMins = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

// Minutes from midnight; a shift that ends at or before it starts runs past midnight.
export function span(start, end) {
  const a = toMins(start);
  let b = toMins(end);
  if (b <= a) b += 1440;
  return [a, b];
}
const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1];

export function weekdayOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function hoursOf(s) {
  const [a, b] = span(s.start_time, s.end_time);
  return Math.max(0, (b - a - (Number(s.break_minutes) || 0)) / 60);
}

export function time12(t) {
  const [h, m] = String(t).split(':').map(Number);
  const hr = h % 12 || 12;
  return `${hr}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
export const dateLabel = (k) => { const [, m, d] = k.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; };
const rangeLabel = (a, b) => (a === b ? dateLabel(a) : `${dateLabel(a)} to ${dateLabel(b)}`);

export function ruleOnDay(rule, day) {
  return rule.on_date ? rule.on_date === day : (rule.days || []).includes(weekdayOf(day));
}

// Does this availability rule cover (part of) this shift?
export function ruleHits(rule, shift) {
  if (!ruleOnDay(rule, shift.day)) return false;
  if (rule.kind === 'prefer' && rule.template_id && shift.template_id === rule.template_id) return true;
  if (!rule.start_time || !rule.end_time) return true;
  return overlaps(span(rule.start_time, rule.end_time), span(shift.start_time, shift.end_time));
}

export function whenText(rule, templateName) {
  const when = rule.on_date ? dateLabel(rule.on_date) : daysText(rule.days);
  if (templateName) return `${templateName} on ${when}`;
  if (!rule.start_time) return `${when}, all day`;
  return `${when}, ${time12(rule.start_time)} to ${time12(rule.end_time)}`;
}

export function daysText(days = []) {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 7) return 'every day';
  if (d.join() === '1,2,3,4,5') return 'weekdays';
  if (d.join() === '0,6') return 'weekends';
  return d.map((x) => DAYS[x]).join(', ').replace(/, ([^,]*)$/, ' and $1');
}

/**
 * Everything worth knowing about putting this shift on this person.
 * Returns { problems: [{ level: 'bad' | 'warn', text }], likes: boolean }.
 *   bad  = they said they can't work then, have approved time off, or already work then
 *   warn = they asked for time off that hasn't been answered yet
 */
export function checkShift(shift, { availability = [], timeoff = [], shifts = [], templates = [], name = 'They' }) {
  const first = String(name).split(' ')[0];
  const problems = [];
  let likes = false;
  const tplName = (id) => templates.find((t) => t.id === id)?.name;

  for (const r of availability) {
    if (r.member_id !== shift.member_id || !ruleHits(r, shift)) continue;
    if (r.kind === 'prefer') { likes = true; continue; }
    problems.push({ level: 'bad', text: `${first} is unavailable ${r.template_id && tplName(r.template_id) ? 'for ' : ''}${whenText(r, tplName(r.template_id))}.` });
  }
  for (const t of timeoff) {
    if (t.member_id !== shift.member_id || t.status === 'denied') continue;
    if (shift.day < t.start_date || shift.day > t.end_date) continue;
    problems.push(t.status === 'approved'
      ? { level: 'bad', text: `${first} has time off ${rangeLabel(t.start_date, t.end_date)}.` }
      : { level: 'warn', text: `${first} asked for time off ${rangeLabel(t.start_date, t.end_date)}. You haven’t answered yet.` });
  }
  const mine = span(shift.start_time, shift.end_time);
  for (const o of shifts) {
    if (o.id === shift.id || o.member_id !== shift.member_id || o.day !== shift.day) continue;
    if (overlaps(mine, span(o.start_time, o.end_time))) {
      problems.push({ level: 'bad', text: `${first} already works ${time12(o.start_time)} to ${time12(o.end_time)} that day.` });
    }
  }
  return { problems, likes };
}

// What to show in a person's cell on a given day: times they can't work, time off, and times they'd like.
export function dayNotes(memberId, day, { availability = [], timeoff = [], templates = [] }) {
  const out = [];
  for (const t of timeoff) {
    if (t.member_id !== memberId || t.status === 'denied' || day < t.start_date || day > t.end_date) continue;
    out.push({ kind: t.status === 'approved' ? 'off' : 'ask', text: t.status === 'approved' ? 'Time off' : 'Asked off' });
  }
  for (const r of availability) {
    if (r.member_id !== memberId || !ruleOnDay(r, day)) continue;
    const tpl = r.template_id ? templates.find((x) => x.id === r.template_id)?.name : null;
    const hours = r.start_time ? `${time12(r.start_time)}–${time12(r.end_time)}` : null;
    if (r.kind === 'prefer') out.push({ kind: 'like', text: tpl ? `Prefers ${tpl}` : hours ? `Prefers ${hours}` : 'Prefers All Day' });
    else out.push({ kind: 'off', text: tpl ? `Unavailable ${tpl}` : hours ? `Unavailable ${hours}` : 'Unavailable All Day' });
  }
  return out;
}

// Does this shift fill one of a template's spots? (Made from it, or a hand made shift with the same hours.)
export function templateCovers(s, tpl) {
  if (s.template_id) return s.template_id === tpl.id;
  return s.start_time === tpl.start_time && s.end_time === tpl.end_time && (!tpl.role_id || s.role_id === tpl.role_id);
}

/**
 * Template shifts nobody has yet: every template runs on its days with `staff` people.
 * Returns [{ tpl, day, n }] where n is how many spots are still open. Skips are spots the
 * manager said aren't needed that day.
 */
export function openSlots({ templates = [], shifts = [], days = [], skips = [] }) {
  const out = [];
  for (const day of days) {
    const wd = weekdayOf(day);
    for (const tpl of templates) {
      if (!(tpl.days || []).includes(wd)) continue;
      const have = shifts.filter((s) => s.day === day && templateCovers(s, tpl)).length;
      const skipped = skips.filter((k) => k.template_id === tpl.id && k.day === day).reduce((a, k) => a + Number(k.count || 1), 0);
      const n = (tpl.staff || 1) - have - skipped;
      if (n > 0) out.push({ tpl, day, n });
    }
  }
  return out;
}
