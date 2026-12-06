import express from 'express';
import { q, one, tx } from './db.js';
import {
  hashPassword, verifyPassword, startSession, endSession, loadUser, rateLimit, randomToken, sha256,
} from './auth.js';
import { sendEmail, messages, fmtDay, emailProvider } from './email.js';
import { APP_NAME, appUrl } from './config.js';
import { openStream, notifyBusiness, notifyUser } from './live.js';

export const api = express.Router();

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (msg) => new HttpError(400, msg);

api.use(express.json({ limit: '200kb' }));

// Every change must come from our own app (blocks cross site form tricks).
api.use((req, res, next) => {
  if (req.method !== 'GET' && req.get('x-app') !== '1') return res.status(400).json({ error: 'Bad request' });
  next();
});
api.use(loadUser);

/* ---------- small helpers ---------- */

const COLORS = ['red', 'coral', 'orange', 'sun', 'lemon', 'lime', 'leaf', 'mint', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'lavender', 'purple', 'rose', 'brown', 'slate'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const email = (v) => str(v, 254).toLowerCase();
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const color = (v, fallback = 'teal') => (COLORS.includes(v) ? v : fallback);
const intOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number.parseInt(v, 10) || null);

function addDays(d, n) {
  const [y, m, day] = d.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day + n));
  return dt.toISOString().slice(0, 10);
}
function weekday(d) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}
function weekStartOf(d, ws) {
  return addDays(d, -((weekday(d) - ws + 7) % 7));
}
function checkDate(d, label = 'date') {
  if (!DATE.test(d || '') || Number.isNaN(Date.parse(d))) throw bad(`Please pick a valid ${label}.`);
  return d;
}

function requireUser(req) {
  if (!req.user) throw new HttpError(401, 'Please sign in first.');
  return req.user;
}
function requireManager(req) {
  if (!['owner', 'manager'].includes(req.member.access)) throw new HttpError(403, 'Only managers can do that.');
}

// Link any invites sent to this email to the account, so people who sign up on their own still join.
async function linkPendingInvites(user) {
  const joined = await q(
    `UPDATE members SET user_id = $1, joined_at = now(), invite_token = NULL
      WHERE lower(email) = lower($2) AND user_id IS NULL RETURNING business_id`,
    [user.id, user.email]
  );
  // Let managers see "Invited" flip to joined right away.
  for (const j of joined) notifyBusiness(j.business_id, 'biz');
}

async function memberships(userId) {
  return q(
    `SELECT m.id AS member_id, m.access, b.id, b.name
       FROM members m JOIN businesses b ON b.id = m.business_id
      WHERE m.user_id = $1 ORDER BY m.created_at`,
    [userId]
  );
}

function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Your password needs at least 8 characters.';
  if (pw.length > 200) return 'That password is a little too long.';
  return null;
}

/* ---------- account ---------- */

const authLimit = rateLimit(25, 10 * 60_000);

api.get('/config', (req, res) => {
  res.json({ appName: APP_NAME, email: Boolean(emailProvider()) });
});

api.post('/auth/signup', authLimit, async (req, res) => {
  const name = str(req.body.name, 80);
  const mail = email(req.body.email);
  if (!name) throw bad('What should we call you?');
  if (!isEmail(mail)) throw bad("That email doesn't look quite right.");
  const problem = passwordProblem(req.body.password);
  if (problem) throw bad(problem);
  if (await one('SELECT 1 FROM users WHERE email = $1', [mail])) {
    throw new HttpError(409, 'There is already an account with that email. Try signing in instead.');
  }
  const user = await one(
    'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name, email_notifications',
    [mail, name, await hashPassword(req.body.password)]
  );
  await linkPendingInvites(user);
  await startSession(req, res, user.id);
  res.json({ user, businesses: await memberships(user.id) });
});

api.post('/auth/login', authLimit, async (req, res) => {
  const mail = email(req.body.email);
  const row = await one('SELECT * FROM users WHERE email = $1', [mail]);
  if (!row || !(await verifyPassword(String(req.body.password || ''), row.password_hash))) {
    throw new HttpError(401, "That email and password don't match. Give it another try.");
  }
  const user = { id: row.id, email: row.email, name: row.name, email_notifications: row.email_notifications };
  await linkPendingInvites(user);
  await startSession(req, res, user.id);
  res.json({ user, businesses: await memberships(user.id) });
});

api.post('/auth/logout', async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});

api.post('/auth/forgot', authLimit, async (req, res) => {
  const mail = email(req.body.email);
  const user = await one('SELECT id, name, email FROM users WHERE email = $1', [mail]);
  if (user) {
    const token = randomToken();
    await q(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [sha256(token), user.id]);
    const msg = messages.reset({ name: user.name, url: `${appUrl(req)}/reset/${token}` });
    await sendEmail({ to: user.email, toName: user.name, ...msg });
  }
  // Same answer either way so nobody can check which emails have accounts.
  res.json({ ok: true });
});

api.post('/auth/reset', authLimit, async (req, res) => {
  const problem = passwordProblem(req.body.password);
  if (problem) throw bad(problem);
  const row = await one(
    `SELECT * FROM password_resets WHERE token_hash = $1 AND NOT used AND expires_at > now()`,
    [sha256(String(req.body.token || ''))]
  );
  if (!row) throw bad('That reset link has expired. Please ask for a new one.');
  await tx(async (t) => {
    await t.q('UPDATE password_resets SET used = TRUE WHERE token_hash = $1', [row.token_hash]);
    await t.q('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(req.body.password), row.user_id]);
    await t.q('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
  });
  await startSession(req, res, row.user_id);
  res.json({ ok: true });
});

api.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null, businesses: [] });
  res.json({ user: req.user, businesses: await memberships(req.user.id) });
});

api.patch('/me', async (req, res) => {
  const user = requireUser(req);
  const name = req.body.name !== undefined ? str(req.body.name, 80) : user.name;
  if (!name) throw bad('Your name can’t be empty.');
  const notify = typeof req.body.email_notifications === 'boolean' ? req.body.email_notifications : user.email_notifications;
  const updated = await one(
    'UPDATE users SET name = $1, email_notifications = $2 WHERE id = $3 RETURNING id, email, name, email_notifications',
    [name, notify, user.id]
  );
  if (req.body.name !== undefined) await q('UPDATE members SET name = $1 WHERE user_id = $2', [name, user.id]);
  res.json({ user: updated });
});

api.post('/me/password', async (req, res) => {
  const user = requireUser(req);
  const row = await one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(String(req.body.current || ''), row.password_hash))) throw bad('Your current password isn’t right.');
  const problem = passwordProblem(req.body.password);
  if (problem) throw bad(problem);
  await q('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(req.body.password), user.id]);
  res.json({ ok: true });
});

/* ---------- invites ---------- */

api.get('/invites/:token', async (req, res) => {
  const inv = await one(
    `SELECT m.email, m.name, m.user_id, b.name AS business
       FROM members m JOIN businesses b ON b.id = m.business_id WHERE m.invite_token = $1`,
    [req.params.token]
  );
  if (!inv) throw new HttpError(404, 'This invite link is no longer active. It may have been used already.');
  const hasAccount = Boolean(await one('SELECT 1 FROM users WHERE email = $1', [inv.email]));
  res.json({ email: inv.email, name: inv.name, business: inv.business, hasAccount });
});

api.post('/invites/:token/accept', authLimit, async (req, res) => {
  const inv = await one('SELECT * FROM members WHERE invite_token = $1', [req.params.token]);
  if (!inv) throw new HttpError(404, 'This invite link is no longer active. Try signing in instead.');

  let user = req.user;
  if (user && user.email !== inv.email) {
    throw bad(`This invite was sent to ${inv.email}. Sign out first, then open the link again.`);
  }
  if (!user) {
    const existing = await one('SELECT * FROM users WHERE email = $1', [inv.email]);
    if (existing) {
      if (!(await verifyPassword(String(req.body.password || ''), existing.password_hash))) {
        throw new HttpError(401, 'That password isn’t right for this account.');
      }
      user = existing;
    } else {
      const name = str(req.body.name, 80) || inv.name;
      const problem = passwordProblem(req.body.password);
      if (problem) throw bad(problem);
      user = await one(
        'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *',
        [inv.email, name, await hashPassword(req.body.password)]
      );
      await q('UPDATE members SET name = $1 WHERE id = $2', [name, inv.id]);
    }
    await startSession(req, res, user.id);
  }
  await linkPendingInvites(user);
  res.json({ ok: true, businessId: inv.business_id });
});

/* ---------- live updates ---------- */

api.get('/live', async (req, res) => {
  const user = requireUser(req);
  const bid = Number.parseInt(req.query.b, 10) || null;
  const member = bid ? await one('SELECT 1 FROM members WHERE business_id = $1 AND user_id = $2', [bid, user.id]) : null;
  openStream(req, res, { userId: user.id, businessId: member ? bid : null });
});

/* ---------- businesses ---------- */

api.post('/businesses', async (req, res) => {
  const user = requireUser(req);
  const name = str(req.body.name, 80);
  if (!name) throw bad('Give your business a name.');
  const ws = req.body.week_start === 1 ? 1 : 0;
  const biz = await tx(async (t) => {
    const b = await t.one('INSERT INTO businesses (name, week_start) VALUES ($1, $2) RETURNING *', [name, ws]);
    await t.q(
      `INSERT INTO members (business_id, user_id, email, name, access, color, cal_token, joined_at)
       VALUES ($1, $2, $3, $4, 'owner', 'teal', $5, now())`,
      [b.id, user.id, user.email, user.name, randomToken(18)]
    );
    return b;
  });
  res.json({ business: biz, businesses: await memberships(user.id) });
});

// Loads the business and the signed in person's membership for every /b/:bid route.
api.param('bid', async (req, res, next, bid) => {
  try {
    requireUser(req);
    const id = Number.parseInt(bid, 10);
    const member = id && await one('SELECT * FROM members WHERE business_id = $1 AND user_id = $2', [id, req.user.id]);
    if (!member) throw new HttpError(404, 'We couldn’t find that business.');
    req.member = member;
    req.biz = await one('SELECT * FROM businesses WHERE id = $1', [id]);
    // After any successful change, tell everyone else in this business so their screens update.
    if (req.method !== 'GET') {
      const origin = req.get('x-client') || null;
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const p = req.path;
        const type = /\/(shifts|weeks)\b|\/apply$/.test(p) ? 'shifts' : 'biz';
        notifyBusiness(id, type, origin);
      });
    }
    next();
  } catch (err) {
    next(err);
  }
});

function publicMember(m, manager, req) {
  const base = {
    id: m.id, name: m.name, access: m.access, role_id: m.role_id, color: m.color,
    joined: Boolean(m.user_id),
  };
  if (!manager) return base;
  return {
    ...base,
    email: m.email,
    invited_at: m.invited_at,
    joined_at: m.joined_at,
    invite_url: m.invite_token ? `${appUrl(req)}/join/${m.invite_token}` : null,
  };
}

api.get('/b/:bid', async (req, res) => {
  const manager = ['owner', 'manager'].includes(req.member.access);
  const [roles, templates, members] = await Promise.all([
    q('SELECT id, name, color FROM roles WHERE business_id = $1 ORDER BY created_at, id', [req.biz.id]),
    q('SELECT * FROM templates WHERE business_id = $1 ORDER BY start_time, name', [req.biz.id]),
    q(`SELECT * FROM members WHERE business_id = $1
        ORDER BY CASE access WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, lower(name)`, [req.biz.id]),
  ]);
  res.json({
    business: req.biz,
    me: {
      ...publicMember(req.member, true, req),
      calendar_url: req.member.cal_token ? `${appUrl(req)}/cal/${req.member.cal_token}.ics` : null,
    },
    roles,
    templates,
    members: members.map((m) => publicMember(m, manager, req)),
    emailReady: Boolean(emailProvider()),
  });
});

api.patch('/b/:bid', async (req, res) => {
  requireManager(req);
  const name = req.body.name !== undefined ? str(req.body.name, 80) : req.biz.name;
  if (!name) throw bad('Your business needs a name.');
  const ws = req.body.week_start === undefined ? req.biz.week_start : (req.body.week_start === 1 ? 1 : 0);
  const business = await one('UPDATE businesses SET name = $1, week_start = $2 WHERE id = $3 RETURNING *', [name, ws, req.biz.id]);
  res.json({ business });
});

api.delete('/b/:bid', async (req, res) => {
  if (req.member.access !== 'owner') throw new HttpError(403, 'Only the owner can delete the business.');
  await q('DELETE FROM businesses WHERE id = $1', [req.biz.id]);
  res.json({ ok: true, businesses: await memberships(req.user.id) });
});

api.post('/b/:bid/leave', async (req, res) => {
  if (req.member.access === 'owner') throw bad('Owners can’t leave their own business.');
  await q('DELETE FROM members WHERE id = $1', [req.member.id]);
  res.json({ ok: true, businesses: await memberships(req.user.id) });
});

/* ---------- roles ---------- */

api.post('/b/:bid/roles', async (req, res) => {
  requireManager(req);
  const name = str(req.body.name, 40);
  if (!name) throw bad('Give the role a name.');
  const role = await one(
    'INSERT INTO roles (business_id, name, color) VALUES ($1, $2, $3) RETURNING id, name, color',
    [req.biz.id, name, color(req.body.color)]
  );
  res.json({ role });
});

api.patch('/b/:bid/roles/:id', async (req, res) => {
  requireManager(req);
  const name = str(req.body.name, 40);
  if (!name) throw bad('Give the role a name.');
  const role = await one(
    'UPDATE roles SET name = $1, color = $2 WHERE id = $3 AND business_id = $4 RETURNING id, name, color',
    [name, color(req.body.color), req.params.id, req.biz.id]
  );
  if (!role) throw new HttpError(404, 'Role not found.');
  res.json({ role });
});

api.delete('/b/:bid/roles/:id', async (req, res) => {
  requireManager(req);
  await q('DELETE FROM roles WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  res.json({ ok: true });
});

/* ---------- templates ---------- */

async function checkRole(bizId, roleId) {
  if (!roleId) return null;
  const r = await one('SELECT id FROM roles WHERE id = $1 AND business_id = $2', [roleId, bizId]);
  if (!r) throw bad('That role no longer exists.');
  return r.id;
}

async function templateInput(req) {
  const name = str(req.body.name, 50);
  if (!name) throw bad('Give the template a name, like "Opening shift".');
  if (!TIME.test(req.body.start_time || '') || !TIME.test(req.body.end_time || '')) throw bad('Please set a start and end time.');
  if (req.body.start_time === req.body.end_time) throw bad('Start and end time can’t be the same.');
  const brk = Math.min(Math.max(Number.parseInt(req.body.break_minutes, 10) || 0, 0), 480);
  return [name, req.body.start_time, req.body.end_time, brk, await checkRole(req.biz.id, intOrNull(req.body.role_id)), color(req.body.color), str(req.body.notes, 300)];
}

api.post('/b/:bid/templates', async (req, res) => {
  requireManager(req);
  const v = await templateInput(req);
  const template = await one(
    `INSERT INTO templates (business_id, name, start_time, end_time, break_minutes, role_id, color, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [req.biz.id, ...v]
  );
  res.json({ template });
});

api.patch('/b/:bid/templates/:id', async (req, res) => {
  requireManager(req);
  const v = await templateInput(req);
  const template = await one(
    `UPDATE templates SET name = $1, start_time = $2, end_time = $3, break_minutes = $4, role_id = $5, color = $6, notes = $7
      WHERE id = $8 AND business_id = $9 RETURNING *`,
    [...v, req.params.id, req.biz.id]
  );
  if (!template) throw new HttpError(404, 'Template not found.');
  res.json({ template });
});

api.delete('/b/:bid/templates/:id', async (req, res) => {
  requireManager(req);
  await q('DELETE FROM templates WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  res.json({ ok: true });
});

// Put a template on one or more people for a range of dates and weekdays.
api.post('/b/:bid/templates/:id/apply', async (req, res) => {
  requireManager(req);
  const tpl = await one('SELECT * FROM templates WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!tpl) throw new HttpError(404, 'Template not found.');
  const from = checkDate(req.body.from, 'start date');
  const to = checkDate(req.body.to, 'end date');
  if (to < from) throw bad('The end date needs to be after the start date.');
  if ((Date.parse(to) - Date.parse(from)) / 86400_000 > 183) throw bad('Please pick six months or less at a time.');
  const weekdays = Array.isArray(req.body.weekdays) ? req.body.weekdays.map(Number).filter((n) => n >= 0 && n <= 6) : [];
  if (!weekdays.length) throw bad('Pick at least one day of the week.');
  const ids = Array.isArray(req.body.member_ids) ? req.body.member_ids.map(Number) : [];
  const members = ids.length
    ? await q('SELECT id FROM members WHERE business_id = $1 AND id = ANY($2::int[])', [req.biz.id, ids])
    : [];
  if (!members.length) throw bad('Pick at least one person.');
  const replace = req.body.replace === true;

  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (weekdays.includes(weekday(d))) days.push(d);

  let created = 0;
  await tx(async (t) => {
    for (const m of members) {
      for (const d of days) {
        if (replace) {
          await t.q('DELETE FROM shifts WHERE member_id = $1 AND day = $2', [m.id, d]);
        } else if (await t.one('SELECT 1 FROM shifts WHERE member_id = $1 AND day = $2', [m.id, d])) {
          continue;
        }
        await t.q(
          `INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [req.biz.id, m.id, d, tpl.start_time, tpl.end_time, tpl.break_minutes, tpl.role_id, tpl.id, tpl.notes]
        );
        created++;
      }
    }
  });
  res.json({ created });
});

/* ---------- team members ---------- */

api.post('/b/:bid/members', async (req, res) => {
  requireManager(req);
  const name = str(req.body.name, 80);
  const mail = email(req.body.email);
  if (!name) throw bad('Add their name.');
  if (!isEmail(mail)) throw bad(`"${mail || 'That'}" doesn't look like an email address.`);
  const access = req.body.access === 'manager' ? 'manager' : 'employee';
  if (await one('SELECT 1 FROM members WHERE business_id = $1 AND email = $2', [req.biz.id, mail])) {
    throw new HttpError(409, `${mail} is already on your team.`);
  }
  const roleId = await checkRole(req.biz.id, intOrNull(req.body.role_id));
  const existingUser = await one('SELECT id, name FROM users WHERE email = $1', [mail]);
  const token = existingUser ? null : randomToken(24);
  const member = await one(
    `INSERT INTO members (business_id, user_id, email, name, access, role_id, color, invite_token, cal_token, invited_at, joined_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10) RETURNING *`,
    [req.biz.id, existingUser?.id || null, mail, name, access, roleId, color(req.body.color), token, randomToken(18), existingUser ? new Date() : null]
  );

  if (existingUser) notifyUser(existingUser.id);
  let emailed = false;
  if (req.body.send !== false) {
    const base = appUrl(req);
    const msg = existingUser
      ? messages.added({ business: req.biz.name, inviter: req.user.name, name, url: base })
      : messages.invite({ business: req.biz.name, inviter: req.user.name, name, url: `${base}/join/${token}` });
    emailed = (await sendEmail({ to: mail, toName: name, ...msg })).sent;
  }
  res.json({ member: publicMember(member, true, req), emailed });
});

api.post('/b/:bid/members/:id/invite', async (req, res) => {
  requireManager(req);
  const m = await one('SELECT * FROM members WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!m) throw new HttpError(404, 'Person not found.');
  if (!m.invite_token) throw bad(`${m.name} has already joined.`);
  const msg = messages.invite({ business: req.biz.name, inviter: req.user.name, name: m.name, url: `${appUrl(req)}/join/${m.invite_token}` });
  const result = await sendEmail({ to: m.email, toName: m.name, ...msg });
  await q('UPDATE members SET invited_at = now() WHERE id = $1', [m.id]);
  res.json({ emailed: result.sent });
});

api.patch('/b/:bid/members/:id', async (req, res) => {
  requireManager(req);
  const m = await one('SELECT * FROM members WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!m) throw new HttpError(404, 'Person not found.');
  const name = req.body.name !== undefined ? str(req.body.name, 80) : m.name;
  if (!name) throw bad('Their name can’t be empty.');
  let access = m.access;
  if (req.body.access && m.access !== 'owner') {
    access = req.body.access === 'manager' ? 'manager' : 'employee';
  }
  const roleId = req.body.role_id !== undefined ? await checkRole(req.biz.id, intOrNull(req.body.role_id)) : m.role_id;
  const updated = await one(
    'UPDATE members SET name = $1, access = $2, role_id = $3, color = $4 WHERE id = $5 RETURNING *',
    [name, access, roleId, color(req.body.color, m.color), m.id]
  );
  res.json({ member: publicMember(updated, true, req) });
});

api.delete('/b/:bid/members/:id', async (req, res) => {
  requireManager(req);
  const m = await one('SELECT * FROM members WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!m) throw new HttpError(404, 'Person not found.');
  if (m.access === 'owner') throw bad('The owner can’t be removed.');
  await q('DELETE FROM members WHERE id = $1', [m.id]);
  notifyUser(m.user_id);
  res.json({ ok: true });
});

/* ---------- shifts ---------- */

const SHIFT_COLS = 'id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes';
const SAME_COLS = 'member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes';

// For published weeks in a range: who has shifts in the working copy that differ from what the team sees.
async function weekChanges(bizId, from, to, t = { q }) {
  return t.q(
    `SELECT w.week_start, d.member_id
       FROM weeks w
       JOIN LATERAL (
         (SELECT ${SAME_COLS} FROM shifts WHERE business_id = w.business_id AND day >= w.week_start AND day < w.week_start + 7
          EXCEPT ALL
          SELECT ${SAME_COLS} FROM posted_shifts WHERE business_id = w.business_id AND day >= w.week_start AND day < w.week_start + 7)
         UNION ALL
         (SELECT ${SAME_COLS} FROM posted_shifts WHERE business_id = w.business_id AND day >= w.week_start AND day < w.week_start + 7
          EXCEPT ALL
          SELECT ${SAME_COLS} FROM shifts WHERE business_id = w.business_id AND day >= w.week_start AND day < w.week_start + 7)
       ) d ON true
      WHERE w.business_id = $1 AND w.week_start <= $3::date AND w.week_start + 6 >= $2::date
      GROUP BY w.week_start, d.member_id`,
    [bizId, from, to]
  );
}

api.get('/b/:bid/shifts', async (req, res) => {
  const from = checkDate(req.query.from, 'start date');
  const to = checkDate(req.query.to, 'end date');
  if (to < from || (Date.parse(to) - Date.parse(from)) / 86400_000 > 92) throw bad('That date range is too long.');
  const manager = ['owner', 'manager'].includes(req.member.access);
  const weeks = await q(
    `SELECT week_start, published_at FROM weeks
      WHERE business_id = $1 AND week_start <= $3::date AND week_start + 6 >= $2::date ORDER BY week_start`,
    [req.biz.id, from, to]
  );
  // Everyone sees the published copy. Managers also get their working copy and what's waiting to be published.
  const posted = await q(
    `SELECT ${SHIFT_COLS} FROM posted_shifts WHERE business_id = $1 AND day BETWEEN $2 AND $3 ORDER BY day, start_time`,
    [req.biz.id, from, to]
  );
  if (!manager) return res.json({ shifts: posted, weeks: weeks.map((w) => ({ week_start: w.week_start, published_at: w.published_at })) });
  const shifts = await q(
    `SELECT ${SHIFT_COLS} FROM shifts WHERE business_id = $1 AND day BETWEEN $2 AND $3 ORDER BY day, start_time`,
    [req.biz.id, from, to]
  );
  const changes = await weekChanges(req.biz.id, from, to);
  for (const w of weeks) {
    w.changed = changes.filter((c) => c.week_start === w.week_start).map((c) => c.member_id);
    w.changes = w.changed.length;
  }
  res.json({ shifts, posted, weeks });
});

async function shiftInput(req, existing) {
  const b = { ...existing, ...req.body };
  const memberId = Number.parseInt(b.member_id, 10);
  if (!(await one('SELECT 1 FROM members WHERE id = $1 AND business_id = $2', [memberId, req.biz.id]))) throw bad('Pick who is working this shift.');
  const day = checkDate(b.day);
  if (!TIME.test(b.start_time || '') || !TIME.test(b.end_time || '')) throw bad('Please set a start and end time.');
  if (b.start_time === b.end_time) throw bad('Start and end time can’t be the same.');
  const brk = Math.min(Math.max(Number.parseInt(b.break_minutes, 10) || 0, 0), 480);
  const roleId = await checkRole(req.biz.id, intOrNull(b.role_id));
  const tplId = intOrNull(b.template_id);
  const tpl = tplId ? await one('SELECT id FROM templates WHERE id = $1 AND business_id = $2', [tplId, req.biz.id]) : null;
  return { memberId, day, start: b.start_time, end: b.end_time, brk, roleId, tplId: tpl?.id || null, notes: str(b.notes, 300) };
}

api.post('/b/:bid/shifts', async (req, res) => {
  requireManager(req);
  const v = await shiftInput(req, {});
  const shift = await one(
    `INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes`,
    [req.biz.id, v.memberId, v.day, v.start, v.end, v.brk, v.roleId, v.tplId, v.notes]
  );
  res.json({ shift });
});

api.patch('/b/:bid/shifts/:id', async (req, res) => {
  requireManager(req);
  const old = await one('SELECT * FROM shifts WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!old) throw new HttpError(404, 'That shift was already removed.');
  const v = await shiftInput(req, old);
  const shift = await one(
    `UPDATE shifts SET member_id = $1, day = $2, start_time = $3, end_time = $4, break_minutes = $5, role_id = $6,
            template_id = $7, notes = $8, updated_at = now()
      WHERE id = $9 RETURNING id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes`,
    [v.memberId, v.day, v.start, v.end, v.brk, v.roleId, v.tplId, v.notes, old.id]
  );
  res.json({ shift });
});

api.delete('/b/:bid/shifts/:id', async (req, res) => {
  requireManager(req);
  const old = await one('DELETE FROM shifts WHERE id = $1 AND business_id = $2 RETURNING *', [req.params.id, req.biz.id]);
  res.json({ ok: true });
});

/* ---------- weeks ---------- */

api.post('/b/:bid/weeks/:start/copy', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  const prev = addDays(start, -7);
  const source = await q('SELECT * FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [req.biz.id, prev, start]);
  if (!source.length) throw bad('There are no shifts last week to copy.');
  let created = 0;
  await tx(async (t) => {
    for (const s of source) {
      const day = addDays(s.day, 7);
      if (await t.one('SELECT 1 FROM shifts WHERE member_id = $1 AND day = $2', [s.member_id, day])) continue;
      await t.q(
        `INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [req.biz.id, s.member_id, day, s.start_time, s.end_time, s.break_minutes, s.role_id, s.template_id, s.notes]
      );
      created++;
    }
  });
  res.json({ created });
});

api.post('/b/:bid/weeks/:start/clear', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  const removed = await q(
    'DELETE FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3 RETURNING member_id, day',
    [req.biz.id, start, addDays(start, 7)]
  );
  res.json({ removed: removed.length });
});

api.post('/b/:bid/weeks/:start/publish', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  if (weekStartOf(start, req.biz.week_start) !== start) throw bad('That date isn’t the start of a week.');
  const end = addDays(start, 7);
  const resend = req.body.notify === 'all';

  // Copy the working schedule over to what the team sees, and work out whose week changed.
  const { firstTime, changedIds, shifts } = await tx(async (t) => {
    const existing = await t.one('SELECT * FROM weeks WHERE business_id = $1 AND week_start = $2 FOR UPDATE', [req.biz.id, start]);
    const changed = existing ? (await weekChanges(req.biz.id, start, addDays(start, 6), t)).map((c) => c.member_id) : [];
    await t.q('DELETE FROM posted_shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [req.biz.id, start, end]);
    await t.q(
      `INSERT INTO posted_shifts (${SHIFT_COLS}, business_id)
       SELECT ${SHIFT_COLS}, business_id FROM shifts WHERE business_id = $1 AND day >= $2 AND day < $3`,
      [req.biz.id, start, end]
    );
    await t.q(
      `INSERT INTO weeks (business_id, week_start, published_at, snapshot_ready) VALUES ($1, $2, now(), true)
       ON CONFLICT (business_id, week_start) DO UPDATE SET published_at = now()`,
      [req.biz.id, start]
    );
    const rows = await t.q(
      `SELECT s.*, tp.color AS template_color FROM shifts s LEFT JOIN templates tp ON tp.id = s.template_id
        WHERE s.business_id = $1 AND s.day >= $2 AND s.day < $3 ORDER BY s.day, s.start_time`,
      [req.biz.id, start, end]
    );
    return { firstTime: !existing, changedIds: changed, shifts: rows };
  });

  // First publish (or "email everyone again"): everyone on the week. After that: only people whose shifts changed.
  const everyone = firstTime || resend;
  const targetIds = new Set(everyone ? shifts.map((s) => s.member_id) : changedIds);

  let emailed = 0;
  let skipped = 0;
  if (req.body.send !== false && targetIds.size) {
    const people = await q(
      `SELECT m.*, u.email_notifications FROM members m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.business_id = $1 AND m.id = ANY($2::int[])`,
      [req.biz.id, [...targetIds]]
    );
    const roles = new Map((await q('SELECT * FROM roles WHERE business_id = $1', [req.biz.id])).map((r) => [r.id, r]));
    const base = appUrl(req);
    const weekLabel = fmtDay(start).replace(/^\w+, /, '');
    // One email per person, sent a few at a time so publishing stays quick.
    const queue = people.filter((p) => {
      if (p.user_id && p.email_notifications === false) { skipped++; return false; }
      return true;
    });
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const msg = messages.schedule({
          business: req.biz.name, name: p.name, weekLabel,
          shifts: shifts.filter((s) => s.member_id === p.id),
          roles, url: base, updated: !everyone,
          joinUrl: p.invite_token ? `${base}/join/${p.invite_token}` : null,
        });
        const r = await sendEmail({ to: p.email, toName: p.name, ...msg });
        if (r.sent) emailed++; else skipped++;
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }
  res.json({ ok: true, emailed, skipped, people: targetIds.size, emailReady: Boolean(emailProvider()) });
});

// Throw away edits made since the last publish, putting the working copy back to what the team sees.
api.post('/b/:bid/weeks/:start/discard', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  const end = addDays(start, 7);
  await tx(async (t) => {
    const week = await t.one('SELECT 1 FROM weeks WHERE business_id = $1 AND week_start = $2 FOR UPDATE', [req.biz.id, start]);
    if (!week) throw bad('This week hasn’t been published, so there’s nothing to go back to.');
    // Also take back a shift that was moved out to another week since it was published.
    await t.q(
      `DELETE FROM shifts WHERE business_id = $1 AND ((day >= $2 AND day < $3)
          OR id IN (SELECT id FROM posted_shifts WHERE business_id = $1 AND day >= $2 AND day < $3))`,
      [req.biz.id, start, end]
    );
    await t.q(
      `INSERT INTO shifts (${SHIFT_COLS}, business_id)
       SELECT ${SHIFT_COLS}, business_id FROM posted_shifts WHERE business_id = $1 AND day >= $2 AND day < $3`,
      [req.biz.id, start, end]
    );
  });
  res.json({ ok: true });
});

api.post('/b/:bid/weeks/:start/unpublish', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  await tx(async (t) => {
    await t.q('DELETE FROM weeks WHERE business_id = $1 AND week_start = $2', [req.biz.id, start]);
    await t.q('DELETE FROM posted_shifts WHERE business_id = $1 AND day >= $2 AND day < $3', [req.biz.id, start, addDays(start, 7)]);
  });
  res.json({ ok: true });
});

/* ---------- errors ---------- */

api.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
api.use((err, req, res, next) => {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our end. Please try again.' });
});
