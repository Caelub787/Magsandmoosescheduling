// Emails people a reminder 12 or 24 hours before each published shift, if the business turned it on.
import { q } from './db.js';
import { sendEmail, messages } from './email.js';
import { appUrl } from './config.js';
import { pushLater } from './push.js';
import { fmtDay } from './email.js';

const fmt = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };

let running = false;
let lastRun = 0;

export async function sendReminders() {
  if (running) return;
  running = true;
  lastRun = Date.now();
  try {
    // Shifts starting between now and the business's reminder window, that haven't had a reminder yet.
    const due = await q(
      `SELECT p.id, p.day, p.start_time, p.end_time, p.break_minutes, p.notes, p.member_id,
              b.name AS business, b.reminder_hours, r.name AS role_name,
              m.name, m.email, m.user_id, u.email_notifications
         FROM posted_shifts p
         JOIN businesses b ON b.id = p.business_id
         JOIN members m ON m.id = p.member_id
         LEFT JOIN users u ON u.id = m.user_id
         LEFT JOIN roles r ON r.id = p.role_id
        WHERE b.reminder_hours IS NOT NULL AND b.timezone IS NOT NULL
          AND p.day BETWEEN current_date - 1 AND current_date + 2
          AND ((p.day + p.start_time::time) AT TIME ZONE b.timezone) > now()
          AND ((p.day + p.start_time::time) AT TIME ZONE b.timezone) <= now() + make_interval(hours => b.reminder_hours)
          AND NOT EXISTS (SELECT 1 FROM reminders_sent s WHERE s.shift_id = p.id AND s.day = p.day AND s.start_time = p.start_time)
        LIMIT 500`
    );
    for (const s of due) {
      // Claim it first so two runs never send the same reminder twice.
      const claimed = await q(
        'INSERT INTO reminders_sent (shift_id, day, start_time) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1',
        [s.id, s.day, s.start_time]
      );
      if (!claimed.length) continue;
      if (s.user_id) {
        pushLater([s.user_id], {
          title: 'Shift coming up',
          body: `${s.business}: ${fmtDay(s.day)}, ${fmt(s.start_time)} to ${fmt(s.end_time)}${s.role_name ? ` (${s.role_name})` : ''}`,
          url: '/home',
        });
      }
      if (s.email_notifications === false) continue;
      await sendEmail({ to: s.email, toName: s.name, ...messages.reminder({ ...s, url: appUrl() }) });
    }
    // Forget old reminders.
    await q('DELETE FROM reminders_sent WHERE day < current_date - 7');
  } catch (err) {
    console.warn('Reminder emails failed:', err.message);
  } finally {
    running = false;
  }
}

// Runs every 5 minutes while the server is awake, and also whenever someone pings /healthz.
export function startReminders() {
  setInterval(sendReminders, 5 * 60_000);
  setTimeout(sendReminders, 20_000);
}
export function maybeSendReminders() {
  if (Date.now() - lastRun > 4 * 60_000) sendReminders();
}
