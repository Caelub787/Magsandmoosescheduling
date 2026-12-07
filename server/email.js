// Email goes out through a web API (not SMTP) because Render's free plan blocks SMTP ports.
// Brevo: free 300 emails/day, only needs one verified sender address (no domain needed).
// Resend: free 3,000/month, needs your own domain to email other people.
// With neither set, emails are printed to the server log and the app shows invite links to copy.

import { APP_NAME } from './config.js';

const COLORS = {
  red: '#e5484d', coral: '#ff7f61', orange: '#f2801c', sun: '#f0a92a', lemon: '#cfae0b', lime: '#84b82b',
  leaf: '#4fae62', mint: '#2fbf8f', teal: '#17a597', cyan: '#18aec4', sky: '#4aa8e8', blue: '#3a6fe0',
  indigo: '#5b5bd6', lavender: '#9b87f5', purple: '#a24fc9', rose: '#ec6f9d', brown: '#a0704b', slate: '#6b7f8e',
};

function parseFrom() {
  const raw = (process.env.EMAIL_FROM || '').trim();
  const m = raw.match(/^(.*)<([^>]+)>$/);
  if (m) return { name: m[1].trim().replace(/^"|"$/g, '') || APP_NAME, email: m[2].trim() };
  return { name: APP_NAME, email: raw };
}

export function emailProvider() {
  if (process.env.BREVO_API_KEY) return 'brevo';
  if (process.env.RESEND_API_KEY) return 'resend';
  return null;
}

export async function sendEmail({ to, toName, subject, html, text }) {
  const provider = emailProvider();
  const from = parseFrom();
  try {
    if (provider === 'brevo') {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: from,
          to: [{ email: to, ...(toName ? { name: toName } : {}) }],
          subject, htmlContent: html, textContent: text,
        }),
      });
      if (!res.ok) throw new Error(`Brevo ${res.status}: ${await res.text()}`);
      return { sent: true };
    }
    if (provider === 'resend') {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: `${from.name} <${from.email}>`, to: [to], subject, html, text }),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
      return { sent: true };
    }
    console.log(`\n[email not sent, no provider set] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return { sent: false, reason: 'not_configured' };
  } catch (err) {
    console.error('Email failed:', err.message);
    return { sent: false, reason: 'error' };
  }
}

/* ---------- formatting ---------- */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtTime(t) {
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 || 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ampm}`;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDay(d, long = false) {
  const [y, m, day] = d.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, day));
  const name = DAYS[date.getUTCDay()];
  return `${long ? name : name.slice(0, 3)}, ${MONTHS[m - 1]} ${day}`;
}

export function shiftHours(s) {
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let mins = toMin(s.end_time) - toMin(s.start_time);
  if (mins <= 0) mins += 1440;
  return Math.max(0, mins - (s.break_minutes || 0)) / 60;
}

/* ---------- layout ---------- */

function layout({ preheader = '', heading, body, button }) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f4f1ea;font-family:'Nunito','Segoe UI',Helvetica,Arial,sans-serif;color:#1f2d2b;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f1ea;padding:28px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;">
    <tr><td style="padding:0 6px 14px;font-weight:800;font-size:18px;color:#0d6f67;">
      <span style="display:inline-block;width:26px;height:26px;border-radius:8px;background:#17a597;vertical-align:middle;margin-right:8px;"></span>${esc(APP_NAME)}
    </td></tr>
    <tr><td style="background:#ffffff;border-radius:20px;padding:30px 28px;box-shadow:0 2px 10px rgba(20,40,38,.06);">
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#1f2d2b;">${heading}</h1>
      <div style="font-size:16px;line-height:1.6;color:#3d4c49;">${body}</div>
      ${button ? `<div style="margin:26px 0 4px;"><a href="${esc(button.url)}" style="display:inline-block;background:#17a597;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:999px;font-size:16px;">${esc(button.label)}</a></div>
      <p style="font-size:13px;color:#7c8a87;margin:16px 0 0;">Button not working? Copy this link:<br><span style="word-break:break-all;color:#0d6f67;">${esc(button.url)}</span></p>` : ''}
    </td></tr>
    <tr><td style="padding:16px 6px;font-size:12px;color:#8b9794;text-align:center;">You got this email because you're on a team that uses ${esc(APP_NAME)}.</td></tr>
  </table>
</td></tr></table></body></html>`;
}

function shiftTable(shifts, roles) {
  if (!shifts.length) {
    return `<p style="background:#effaf8;border-radius:14px;padding:16px;margin:16px 0;">You're not on the schedule this week. Enjoy the time off!</p>`;
  }
  const rows = shifts.map((s) => {
    const role = roles.get(s.role_id);
    const color = COLORS[s.template_color] || COLORS[role?.color] || COLORS.teal;
    return `<tr>
      <td style="padding:12px 0;border-bottom:1px solid #eee8de;vertical-align:top;width:6px;"><span style="display:block;width:5px;height:38px;border-radius:4px;background:${color};"></span></td>
      <td style="padding:12px 12px;border-bottom:1px solid #eee8de;vertical-align:top;">
        <div style="font-weight:700;">${esc(fmtDay(s.day))}</div>
        <div style="color:#5b6a67;font-size:14px;">${esc(fmtTime(s.start_time))} to ${esc(fmtTime(s.end_time))}${role ? ` · ${esc(role.name)}` : ''}</div>
        ${s.notes ? `<div style="color:#7c8a87;font-size:13px;margin-top:2px;">${esc(s.notes)}</div>` : ''}
      </td>
      <td style="padding:12px 0;border-bottom:1px solid #eee8de;vertical-align:top;text-align:right;color:#5b6a67;font-size:14px;white-space:nowrap;">${shiftHours(s).toFixed(1).replace(/\.0$/, '')} hrs</td>
    </tr>`;
  }).join('');
  const total = shifts.reduce((a, s) => a + shiftHours(s), 0);
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 6px;">${rows}</table>
  <p style="text-align:right;font-weight:700;margin:6px 0 0;">Total: ${total.toFixed(1).replace(/\.0$/, '')} hrs</p>`;
}

function shiftText(shifts, roles) {
  if (!shifts.length) return "You're not on the schedule this week.";
  return shifts.map((s) => {
    const role = roles.get(s.role_id);
    return `${fmtDay(s.day)}: ${fmtTime(s.start_time)} to ${fmtTime(s.end_time)}${role ? ` (${role.name})` : ''}${s.notes ? `, ${s.notes}` : ''}`;
  }).join('\n');
}

/* ---------- messages ---------- */

export const messages = {
  invite({ business, inviter, name, url }) {
    return {
      subject: `${inviter} invited you to join ${business}`,
      html: layout({
        preheader: `Join ${business} to see your schedule.`,
        heading: `Hi ${esc(name.split(' ')[0])}, you're invited!`,
        body: `<p style="margin:0 0 12px;"><strong>${esc(inviter)}</strong> added you to <strong>${esc(business)}</strong> on ${esc(APP_NAME)}.</p>
               <p style="margin:0;">Make your account and you'll be able to see your shifts any time, on your phone or computer. You'll also get an email whenever a new schedule is posted.</p>`,
        button: { label: 'Join the team', url },
      }),
      text: `${inviter} added you to ${business} on ${APP_NAME}.\n\nJoin here to see your schedule: ${url}`,
    };
  },

  added({ business, inviter, name, url }) {
    return {
      subject: `You've been added to ${business}`,
      html: layout({
        heading: `Hi ${esc(name.split(' ')[0])}!`,
        body: `<p style="margin:0;"><strong>${esc(inviter)}</strong> added you to <strong>${esc(business)}</strong>. Sign in with your usual account to see your schedule.</p>`,
        button: { label: 'Open my schedule', url },
      }),
      text: `${inviter} added you to ${business}. Sign in to see your schedule: ${url}`,
    };
  },

  schedule({ business, name, weekLabel, shifts, roles, url, updated, joinUrl }) {
    const first = esc(name.split(' ')[0]);
    const intro = updated
      ? `Your schedule for the week of <strong>${esc(weekLabel)}</strong> at ${esc(business)} was updated. Here's what it looks like now:`
      : `Your schedule for the week of <strong>${esc(weekLabel)}</strong> at ${esc(business)} is ready.`;
    return {
      subject: updated ? `Schedule update: week of ${weekLabel}` : `Your schedule for the week of ${weekLabel}`,
      html: layout({
        preheader: shifts.length ? `${shifts.length} shift${shifts.length === 1 ? '' : 's'} this week` : 'No shifts this week',
        heading: updated ? `Heads up, ${first}` : `Hey ${first}, here's your week`,
        body: `<p style="margin:0;">${intro}</p>${shiftTable(shifts, roles)}`,
        button: joinUrl ? { label: 'Join to see it in the app', url: joinUrl } : { label: 'Open the app', url },
      }),
      text: `${updated ? 'Your schedule was updated' : 'Your schedule is ready'} (week of ${weekLabel}, ${business}):\n\n${shiftText(shifts, roles)}\n\n${joinUrl || url}`,
    };
  },

  approved({ name, url, hasAccount }) {
    const hi = name ? `Hi ${esc(name.split(' ')[0])}, you're approved!` : "You're approved!";
    return {
      subject: `You're approved to set up your business on ${APP_NAME}`,
      html: layout({
        preheader: 'You can now set up your business schedule.',
        heading: hi,
        body: `<p style="margin:0 0 12px;">You can now set up your business on <strong>${esc(APP_NAME)}</strong>: add your team, make your shifts and post your schedule.</p>
               <p style="margin:0;">${hasAccount ? 'Just sign in and you’ll be taken to set up your business.' : 'Create your account with this email address and you’ll go straight to setting up your business.'}</p>`,
        button: { label: hasAccount ? 'Set up my business' : 'Create my account', url },
      }),
      text: `You're approved to set up your business on ${APP_NAME}. ${hasAccount ? 'Sign in' : 'Create your account with this email'} here: ${url}`,
    };
  },

  reminder({ business, name, day, start_time, end_time, role_name, notes, url }) {
    const when = `${fmtDay(day, true)}, ${fmtTime(start_time)} to ${fmtTime(end_time)}`;
    return {
      subject: `Reminder: you work ${fmtDay(day)} at ${fmtTime(start_time)}`,
      html: layout({
        preheader: when,
        heading: `See you soon, ${esc(name.split(' ')[0])}`,
        body: `<p style="margin:0 0 12px;">Just a reminder about your shift at ${esc(business)}:</p>
               <p style="margin:0;font-size:18px;"><strong>${esc(when)}</strong>${role_name ? `<br><span style="color:#5b6a67;">${esc(role_name)}</span>` : ''}</p>
               ${notes ? `<p style="margin:12px 0 0;color:#5b6a67;">${esc(notes)}</p>` : ''}`,
        button: { label: 'See my schedule', url },
      }),
      text: `Reminder: you work ${when} at ${business}.${notes ? ` ${notes}` : ''}\n\n${url}`,
    };
  },

  timeOffAsked({ business, name, start, end, note, url }) {
    const when = start === end ? fmtDay(start) : `${fmtDay(start)} to ${fmtDay(end)}`;
    return {
      subject: `${name} asked for time off`,
      html: layout({
        preheader: when,
        heading: `${esc(name.split(' ')[0])} asked for time off`,
        body: `<p style="margin:0 0 12px;"><strong>${esc(name)}</strong> at ${esc(business)} would like <strong>${esc(when)}</strong> off.</p>
               ${note ? `<p style="margin:0;color:#5b6a67;">“${esc(note)}”</p>` : ''}`,
        button: { label: 'Answer the request', url },
      }),
      text: `${name} asked for time off: ${when}.${note ? `\n\n"${note}"` : ''}\n\nAnswer it here: ${url}`,
    };
  },

  timeOffAnswer({ business, name, start, end, approved, url }) {
    const when = start === end ? fmtDay(start) : `${fmtDay(start)} to ${fmtDay(end)}`;
    return {
      subject: approved ? `Your time off was approved` : `About your time off request`,
      html: layout({
        heading: approved ? `You're all set, ${esc(name.split(' ')[0])}` : `Hi ${esc(name.split(' ')[0])}`,
        body: approved
          ? `<p style="margin:0;">Your time off for <strong>${esc(when)}</strong> at ${esc(business)} was approved.</p>`
          : `<p style="margin:0;">Your time off request for <strong>${esc(when)}</strong> at ${esc(business)} wasn't approved. Talk to your manager if you have questions.</p>`,
        button: { label: 'Open the app', url },
      }),
      text: approved ? `Your time off for ${when} was approved.` : `Your time off request for ${when} wasn't approved.`,
    };
  },

  reset({ name, url }) {
    return {
      subject: `Reset your ${APP_NAME} password`,
      html: layout({
        heading: `Hi ${esc(name.split(' ')[0])}`,
        body: `<p style="margin:0;">Someone (hopefully you) asked to reset your password. This link works for one hour. If it wasn't you, you can ignore this email.</p>`,
        button: { label: 'Choose a new password', url },
      }),
      text: `Reset your password here (works for one hour): ${url}`,
    };
  },
};
