// A private calendar feed (.ics) so people can see shifts in Google Calendar, Apple Calendar or Outlook.
import { q, one } from './db.js';

const esc = (s) => String(s || '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const stamp = (d, t) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;

function addDays(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

export async function calendarFeed(req, res, next) {
  try {
    const token = String(req.params.token || '').replace(/\.ics$/, '');
    const member = await one(
      `SELECT m.*, b.name AS business FROM members m JOIN businesses b ON b.id = m.business_id WHERE m.cal_token = $1`,
      [token]
    );
    if (!member) return res.status(404).send('Calendar not found');
    const shifts = await q(
      `SELECT s.*, r.name AS role_name FROM shifts s LEFT JOIN roles r ON r.id = s.role_id
        WHERE s.member_id = $1 AND s.day >= current_date - 60 AND s.day <= current_date + 180
          AND EXISTS (SELECT 1 FROM weeks w WHERE w.business_id = s.business_id AND s.day >= w.week_start AND s.day < w.week_start + 7)
        ORDER BY s.day`,
      [member.id]
    );
    const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Scheduling//EN', 'CALSCALE:GREGORIAN',
      `X-WR-CALNAME:${esc(`${member.business} shifts`)}`, 'X-PUBLISHED-TTL:PT1H',
    ];
    for (const s of shifts) {
      const endDay = s.end_time <= s.start_time ? addDays(s.day, 1) : s.day;
      lines.push(
        'BEGIN:VEVENT',
        `UID:shift-${s.id}@scheduling`,
        `DTSTAMP:${now}`,
        `DTSTART:${stamp(s.day, s.start_time)}`,
        `DTEND:${stamp(endDay, s.end_time)}`,
        `SUMMARY:${esc(`${member.business}${s.role_name ? `: ${s.role_name}` : ' shift'}`)}`,
        ...(s.notes ? [`DESCRIPTION:${esc(s.notes)}`] : []),
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    res.set('content-type', 'text/calendar; charset=utf-8');
    res.set('cache-control', 'no-cache');
    res.send(lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
}
