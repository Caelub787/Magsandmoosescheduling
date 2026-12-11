import express from 'express';
import { q, one, tx } from './db.js';
import {
  hashPassword, verifyPassword, startSession, endSession, loadUser, rateLimit, randomToken, sha256,
} from './auth.js';
import { sendEmail, messages, fmtDay, emailProvider } from './email.js';
import { APP_NAME, appUrl, isAdminEmail } from './config.js';
import { openStream, notifyBusiness, notifyUser, stamp } from './live.js';
import { fillWeek } from './autofill.js';
import {
  TIERS, PERIODS, TRIAL_DAYS, tierByKey, tierFor, appleProductId, appUserId, stripeReady, appleReady,
  loadPlan, publicPlan, peopleCount, checkRoom, startCheckout, changeStripePlan, billingPortal, cancelStripe,
  syncApple, revenueCatServerReady, businessesOwnedBy, planState, ownerEmail,
} from './billing.js';
import { pushLater, pushReady } from './push.js';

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

// A list of weekdays (0 = Sunday ... 6 = Saturday), cleaned up.
const weekdays = (v) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort() : []);
const AVAIL_COLS = 'id, member_id, kind, days, on_date, start_time, end_time, template_id';

function validZone(tz) {
  if (typeof tz !== 'string' || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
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

// Anyone with an account can set up a business. It starts with a free trial.
async function canCreateBusiness(user) {
  return Boolean(user);
}

// The signed in person, plus what they're allowed to do, and their businesses.
async function account(user) {
  return {
    user: {
      id: user.id, email: user.email, name: user.name, email_notifications: user.email_notifications,
      push_notifications: user.push_notifications !== false, admin: isAdminEmail(user.email), can_create: await canCreateBusiness(user),
    },
    businesses: await memberships(user.id),
  };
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
  res.json({
    appName: APP_NAME,
    email: Boolean(emailProvider()),
    trialDays: TRIAL_DAYS,
    // Only the public RevenueCat key (meant to live inside the app). Never the secret one.
    iap: appleReady() ? { key: process.env.REVENUECAT_APPLE_KEY } : null,
    push: pushReady(),
  });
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
  res.json(await account(user));
});

api.post('/auth/login', authLimit, async (req, res) => {
  const mail = email(req.body.email);
  const row = await one('SELECT * FROM users WHERE email = $1', [mail]);
  if (!row || !(await verifyPassword(String(req.body.password || ''), row.password_hash))) {
    throw new HttpError(401, "That email and password don't match. Give it another try.");
  }
  const user = { id: row.id, email: row.email, name: row.name, email_notifications: row.email_notifications, push_notifications: row.push_notifications };
  await linkPendingInvites(user);
  await startSession(req, res, user.id);
  res.json(await account(user));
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
  res.json(await account(req.user));
});

api.patch('/me', async (req, res) => {
  const user = requireUser(req);
  const name = req.body.name !== undefined ? str(req.body.name, 80) : user.name;
  if (!name) throw bad('Your name can’t be empty.');
  const notify = typeof req.body.email_notifications === 'boolean' ? req.body.email_notifications : user.email_notifications;
  const pushOn = typeof req.body.push_notifications === 'boolean' ? req.body.push_notifications : user.push_notifications !== false;
  const updated = await one(
    `UPDATE users SET name = $1, email_notifications = $2, push_notifications = $3 WHERE id = $4
     RETURNING id, email, name, email_notifications, push_notifications`,
    [name, notify, pushOn, user.id]
  );
  if (req.body.name !== undefined) await q('UPDATE members SET name = $1 WHERE user_id = $2', [name, user.id]);
  res.json({ user: (await account(updated)).user });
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

// Delete your account for good. Businesses you own are deleted with it.
api.post('/me/delete', authLimit, async (req, res) => {
  const user = requireUser(req);
  const row = await one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!(await verifyPassword(String(req.body.password || ''), row.password_hash))) throw bad('That password isn’t right.');
  const owned = await businessesOwnedBy(user.id);
  for (const b of owned) await cancelStripe(b);
  await tx(async (t) => {
    if (owned.length) await t.q('DELETE FROM businesses WHERE id = ANY($1::int[])', [owned.map((b) => b.id)]);
    await t.q('DELETE FROM users WHERE id = $1', [user.id]);
  });
  for (const b of owned) notifyBusiness(b.id, 'biz');
  await endSession(req, res);
  res.json({ ok: true });
});

// The iPhone app tells us where to send push notifications.
api.post('/me/devices', async (req, res) => {
  const user = requireUser(req);
  const token = str(req.body.token, 200);
  if (!/^[0-9a-fA-F]{32,200}$/.test(token)) throw bad('That device token doesn’t look right.');
  await q(
    `INSERT INTO devices (token, user_id, platform, updated_at) VALUES ($1, $2, 'ios', now())
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, updated_at = now()`,
    [token.toLowerCase(), user.id]
  );
  res.json({ ok: true });
});

api.post('/me/devices/remove', async (req, res) => {
  await q('DELETE FROM devices WHERE token = $1', [str(req.body.token, 200).toLowerCase()]);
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

// Backup for when the live connection is blocked or dropped: a tiny "has anything changed?" check.
api.get('/live/stamp', (req, res) => {
  const user = requireUser(req);
  res.set('cache-control', 'no-store');
  res.json({ s: stamp(user.id, req.query.b) });
});

/* ---------- businesses ---------- */

api.post('/businesses', async (req, res) => {
  const user = requireUser(req);
  if (!(await canCreateBusiness(user))) {
    throw new HttpError(403, 'Setting up a business needs approval first. If you were invited to a team, use the link in your invite email.');
  }
  const name = str(req.body.name, 80);
  if (!name) throw bad('Give your business a name.');
  const ws = req.body.week_start === 1 ? 1 : 0;
  const biz = await tx(async (t) => {
    const tz = validZone(req.body.timezone) ? req.body.timezone : null;
    const b = await t.one('INSERT INTO businesses (name, week_start, timezone) VALUES ($1, $2, $3) RETURNING *', [name, ws, tz]);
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
    req.plan = await loadPlan(req.biz);
    // Once the trial is over without a plan, only the basics and Plan and billing still work.
    const open = new RegExp(`^/b/${id}(/billing(/.*)?|/leave)?$`).test(req.path);
    if (!req.plan.active && !open) {
      throw new HttpError(402, req.member.access === 'owner'
        ? 'Your free trial is over. Pick a plan to keep using the schedule.'
        : 'This team’s plan isn’t active right now. Ask the owner to pick a plan.');
    }
    // After any successful change, tell everyone else in this business so their screens update.
    if (req.method !== 'GET') {
      const origin = req.get('x-client') || null;
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const p = req.path;
        const type = /\/autofill$/.test(p) ? 'biz' : /\/(shifts|weeks)\b|\/apply$/.test(p) ? 'shifts' : 'biz';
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
  base.pref_hours = m.pref_hours;
  base.pref_notes = m.pref_notes;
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
  // Managers see everyone's availability, time off and regular shifts. Everyone else sees only their own.
  const only = manager ? '' : 'AND member_id = $2';
  const args = manager ? [req.biz.id] : [req.biz.id, req.member.id];
  const [roles, templates, members, availability, timeoff, regular] = await Promise.all([
    q('SELECT id, name, color FROM roles WHERE business_id = $1 ORDER BY created_at, id', [req.biz.id]),
    q('SELECT * FROM templates WHERE business_id = $1 ORDER BY start_time, name', [req.biz.id]),
    q(`SELECT * FROM members WHERE business_id = $1
        ORDER BY CASE access WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, lower(name)`, [req.biz.id]),
    q(`SELECT ${AVAIL_COLS} FROM availability WHERE business_id = $1 ${only} ORDER BY on_date NULLS FIRST, start_time NULLS FIRST, id`, args),
    q(`SELECT id, member_id, start_date, end_date, note, status, created_at FROM time_off
        WHERE business_id = $1 ${only} AND end_date >= current_date - 45 ORDER BY start_date`, args),
    q(`SELECT * FROM regular_shifts WHERE business_id = $1 ${only} ORDER BY start_time, id`, args),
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
    availability,
    timeoff,
    regular,
    emailReady: Boolean(emailProvider()),
    plan: publicPlan(req.plan, members.length),
  });
});

api.patch('/b/:bid', async (req, res) => {
  requireManager(req);
  const name = req.body.name !== undefined ? str(req.body.name, 80) : req.biz.name;
  if (!name) throw bad('Your business needs a name.');
  const ws = req.body.week_start === undefined ? req.biz.week_start : (req.body.week_start === 1 ? 1 : 0);
  let reminder = req.biz.reminder_hours;
  if (req.body.reminder_hours !== undefined) reminder = [12, 24].includes(Number(req.body.reminder_hours)) ? Number(req.body.reminder_hours) : null;
  let tz = req.biz.timezone;
  if (req.body.timezone !== undefined) tz = validZone(req.body.timezone) ? req.body.timezone : tz;
  const business = await one(
    'UPDATE businesses SET name = $1, week_start = $2, reminder_hours = $3, timezone = $4 WHERE id = $5 RETURNING *',
    [name, ws, reminder, tz, req.biz.id]
  );
  res.json({ business });
});

api.delete('/b/:bid', async (req, res) => {
  if (req.member.access !== 'owner') throw new HttpError(403, 'Only the owner can delete the business.');
  await cancelStripe(req.biz);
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
  const staff = Math.min(Math.max(Number.parseInt(req.body.staff, 10) || 1, 1), 50);
  return [name, req.body.start_time, req.body.end_time, brk, await checkRole(req.biz.id, intOrNull(req.body.role_id)), color(req.body.color), str(req.body.notes, 300), weekdays(req.body.days), staff, await priorityInput(req)];
}

// People who get first pick of a template, in order. Leaving it out keeps what's there.
async function priorityInput(req) {
  if (!Array.isArray(req.body.priority)) return null;
  const ids = [...new Set(req.body.priority.map(Number).filter(Number.isInteger))].slice(0, 50);
  if (!ids.length) return [];
  const rows = await q('SELECT id FROM members WHERE business_id = $1 AND id = ANY($2::int[])', [req.biz.id, ids]);
  const ok = new Set(rows.map((r) => r.id));
  return ids.filter((id) => ok.has(id));
}

api.post('/b/:bid/templates', async (req, res) => {
  requireManager(req);
  const v = await templateInput(req);
  const template = await one(
    `INSERT INTO templates (business_id, name, start_time, end_time, break_minutes, role_id, color, notes, days, staff, priority)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11::int[], '{}')) RETURNING *`,
    [req.biz.id, ...v]
  );
  res.json({ template });
});

api.patch('/b/:bid/templates/:id', async (req, res) => {
  requireManager(req);
  const v = await templateInput(req);
  const template = await one(
    `UPDATE templates SET name = $1, start_time = $2, end_time = $3, break_minutes = $4, role_id = $5, color = $6, notes = $7,
            days = $8, staff = $9, priority = COALESCE($10::int[], priority)
      WHERE id = $11 AND business_id = $12 RETURNING *`,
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

// Add one person to the team and (usually) email them an invite. Throws with a friendly message if it can't.
async function addMember(req, body) {
  const name = str(body.name, 80);
  const mail = email(body.email);
  if (!name) throw bad('Add their name.');
  if (!isEmail(mail)) throw bad(`"${mail || 'That'}" doesn't look like an email address.`);
  // Only the owner decides who is a manager.
  const access = req.member.access === 'owner' && body.access === 'manager' ? 'manager' : 'employee';
  if (await one('SELECT 1 FROM members WHERE business_id = $1 AND email = $2', [req.biz.id, mail])) {
    throw new HttpError(409, `${mail} is already on your team.`);
  }
  const full = checkRoom(req.plan, await peopleCount(req.biz.id), 1);
  if (full) throw bad(full);
  const roleId = await checkRole(req.biz.id, intOrNull(body.role_id));
  const existingUser = await one('SELECT id, name FROM users WHERE email = $1', [mail]);
  const token = existingUser ? null : randomToken(24);
  const member = await one(
    `INSERT INTO members (business_id, user_id, email, name, access, role_id, color, invite_token, cal_token, invited_at, joined_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now(), $10) RETURNING *`,
    [req.biz.id, existingUser?.id || null, mail, name, access, roleId, color(body.color), token, randomToken(18), existingUser ? new Date() : null]
  );

  if (existingUser) notifyUser(existingUser.id);
  let emailed = false;
  if (body.send !== false) {
    const base = appUrl(req);
    const msg = existingUser
      ? messages.added({ business: req.biz.name, inviter: req.user.name, name, url: base })
      : messages.invite({ business: req.biz.name, inviter: req.user.name, name, url: `${base}/join/${token}` });
    emailed = (await sendEmail({ to: mail, toName: name, ...msg })).sent;
  }
  return { member: publicMember(member, true, req), emailed };
}

api.post('/b/:bid/members', async (req, res) => {
  requireManager(req);
  res.json(await addMember(req, req.body));
});

// Invite a whole list at once. Each person succeeds or fails on their own.
api.post('/b/:bid/members/bulk', async (req, res) => {
  requireManager(req);
  const people = Array.isArray(req.body.people) ? req.body.people : [];
  if (!people.length) throw bad('Add at least one person.');
  if (people.length > 50) throw bad('Please invite 50 people or fewer at a time.');
  const seen = new Set();
  const results = [];
  for (const p of people) {
    const mail = email(p?.email);
    if (mail && seen.has(mail)) { results.push({ ok: false, error: `${mail} is in the list twice.` }); continue; }
    seen.add(mail);
    try {
      const r = await addMember(req, { ...p, access: req.body.access, send: req.body.send });
      results.push({ ok: true, ...r });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      results.push({ ok: false, error: err.message });
    }
  }
  res.json({ results });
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
    const want = req.body.access === 'manager' ? 'manager' : 'employee';
    if (want !== m.access && req.member.access !== 'owner') {
      throw new HttpError(403, 'Only the owner can change who is a manager.');
    }
    access = want;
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
  if (m.access === 'manager' && req.member.access !== 'owner') {
    throw new HttpError(403, 'Only the owner can remove a manager.');
  }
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
  const skips = await q('SELECT template_id, day, count FROM open_skips WHERE business_id = $1 AND day BETWEEN $2 AND $3', [req.biz.id, from, to]);
  res.json({ shifts, posted, weeks, skips });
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

/* ---------- availability, preferences and time off ---------- */

// People manage their own; managers can manage anyone's.
async function targetMember(req, memberId) {
  const id = memberId === undefined || memberId === null ? req.member.id : Number(memberId);
  if (id !== req.member.id) requireManager(req);
  const m = await one('SELECT * FROM members WHERE id = $1 AND business_id = $2', [id, req.biz.id]);
  if (!m) throw new HttpError(404, 'Person not found.');
  return m;
}

api.patch('/b/:bid/prefs', async (req, res) => {
  const m = await targetMember(req, req.body.member_id);
  let hours = m.pref_hours;
  if (req.body.pref_hours !== undefined) {
    hours = req.body.pref_hours === null || req.body.pref_hours === '' ? null : Number.parseInt(req.body.pref_hours, 10);
    if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 100)) throw bad('Hours a week should be between 0 and 100.');
  }
  const notes = req.body.pref_notes !== undefined ? str(req.body.pref_notes, 1000) : m.pref_notes;
  await q('UPDATE members SET pref_hours = $1, pref_notes = $2 WHERE id = $3', [hours, notes, m.id]);
  res.json({ ok: true, pref_hours: hours, pref_notes: notes });
});

async function availabilityInput(req) {
  const kind = req.body.kind === 'prefer' ? 'prefer' : 'off';
  const days = weekdays(req.body.days);
  const onDate = req.body.on_date ? checkDate(req.body.on_date) : null;
  if (!onDate && !days.length) throw bad('Pick at least one day.');
  let start = null;
  let end = null;
  let tplId = intOrNull(req.body.template_id);
  if (tplId) {
    const tpl = await one('SELECT * FROM templates WHERE id = $1 AND business_id = $2', [tplId, req.biz.id]);
    if (!tpl) throw bad('That shift template no longer exists.');
    start = tpl.start_time;
    end = tpl.end_time;
  } else {
    tplId = null;
    if (req.body.start_time || req.body.end_time) {
      if (!TIME.test(req.body.start_time || '') || !TIME.test(req.body.end_time || '')) throw bad('Please set a start and end time.');
      if (req.body.start_time === req.body.end_time) throw bad('Start and end time can’t be the same.');
      start = req.body.start_time;
      end = req.body.end_time;
    }
  }
  return { kind, days: onDate ? [] : days, onDate, start, end, tplId };
}

api.post('/b/:bid/availability', async (req, res) => {
  const m = await targetMember(req, req.body.member_id);
  const v = await availabilityInput(req);
  const row = await one(
    `INSERT INTO availability (business_id, member_id, kind, days, on_date, start_time, end_time, template_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${AVAIL_COLS}`,
    [req.biz.id, m.id, v.kind, v.days, v.onDate, v.start, v.end, v.tplId]
  );
  res.json({ availability: row });
});

api.patch('/b/:bid/availability/:id', async (req, res) => {
  const old = await one('SELECT * FROM availability WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (!old) throw new HttpError(404, 'That was already removed.');
  await targetMember(req, old.member_id);
  const v = await availabilityInput(req);
  const row = await one(
    `UPDATE availability SET kind = $1, days = $2, on_date = $3, start_time = $4, end_time = $5, template_id = $6
      WHERE id = $7 RETURNING ${AVAIL_COLS}`,
    [v.kind, v.days, v.onDate, v.start, v.end, v.tplId, old.id]
  );
  res.json({ availability: row });
});

api.delete('/b/:bid/availability/:id', async (req, res) => {
  const old = await one('SELECT * FROM availability WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (old) {
    await targetMember(req, old.member_id);
    await q('DELETE FROM availability WHERE id = $1', [old.id]);
  }
  res.json({ ok: true });
});

api.post('/b/:bid/timeoff', async (req, res) => {
  const m = await targetMember(req, req.body.member_id);
  const start = checkDate(req.body.start_date, 'first day');
  const end = req.body.end_date ? checkDate(req.body.end_date, 'last day') : start;
  if (end < start) throw bad('The last day needs to be on or after the first day.');
  if ((Date.parse(end) - Date.parse(start)) / 86400_000 > 92) throw bad('Please ask for 3 months or less at a time.');
  // A manager adding time off for someone is approving it at the same time.
  const status = m.id !== req.member.id ? 'approved' : 'pending';
  const row = await one(
    `INSERT INTO time_off (business_id, member_id, start_date, end_date, note, status, decided_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, member_id, start_date, end_date, note, status, created_at`,
    [req.biz.id, m.id, start, end, str(req.body.note, 300), status, status === 'approved' ? new Date() : null]
  );
  if (status === 'pending') {
    // Let the managers know there's a request waiting.
    const managers = await q(
      `SELECT m.* FROM members m JOIN users u ON u.id = m.user_id
        WHERE m.business_id = $1 AND m.access IN ('owner', 'manager') AND m.id <> $2 AND u.email_notifications`,
      [req.biz.id, m.id]
    );
    const msg = messages.timeOffAsked({ business: req.biz.name, name: m.name, start, end, note: row.note, url: `${appUrl(req)}/team` });
    await Promise.all(managers.map((x) => sendEmail({ to: x.email, toName: x.name, ...msg })));
    const bosses = await q(
      `SELECT user_id FROM members WHERE business_id = $1 AND access IN ('owner', 'manager') AND id <> $2 AND user_id IS NOT NULL`,
      [req.biz.id, m.id]
    );
    pushLater(bosses.map((x) => x.user_id), {
      title: 'Time off request',
      body: `${m.name} asked for ${start === end ? fmtDay(start) : `${fmtDay(start)} to ${fmtDay(end)}`} off.`,
      url: '/availability',
    });
  }
  res.json({ timeoff: row });
});

api.delete('/b/:bid/timeoff/:id', async (req, res) => {
  const old = await one('SELECT * FROM time_off WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
  if (old) {
    await targetMember(req, old.member_id);
    await q('DELETE FROM time_off WHERE id = $1', [old.id]);
  }
  res.json({ ok: true });
});

api.post('/b/:bid/timeoff/:id/decide', async (req, res) => {
  requireManager(req);
  const status = req.body.status === 'approved' ? 'approved' : req.body.status === 'denied' ? 'denied' : null;
  if (!status) throw bad('Pick approve or decline.');
  const row = await one(
    `UPDATE time_off SET status = $1, decided_at = now() WHERE id = $2 AND business_id = $3
     RETURNING id, member_id, start_date, end_date, note, status, created_at`,
    [status, req.params.id, req.biz.id]
  );
  if (!row) throw new HttpError(404, 'That request was removed.');
  const m = await one(
    'SELECT m.*, u.email_notifications FROM members m LEFT JOIN users u ON u.id = m.user_id WHERE m.id = $1',
    [row.member_id]
  );
  if (m?.user_id) {
    pushLater([m.user_id], {
      title: status === 'approved' ? 'Time off approved' : 'Time off not approved',
      body: `${row.start_date === row.end_date ? fmtDay(row.start_date) : `${fmtDay(row.start_date)} to ${fmtDay(row.end_date)}`}`,
      url: '/availability',
    });
  }
  if (m && m.email_notifications !== false) {
    await sendEmail({
      to: m.email, toName: m.name,
      ...messages.timeOffAnswer({ business: req.biz.name, name: m.name, start: row.start_date, end: row.end_date, approved: status === 'approved', url: `${appUrl(req)}/availability` }),
    });
  }
  res.json({ timeoff: row });
});

/* ---------- regular shifts (always give this person this shift) ---------- */

api.post('/b/:bid/regular', async (req, res) => {
  requireManager(req);
  const m = await one('SELECT id FROM members WHERE id = $1 AND business_id = $2', [req.body.member_id, req.biz.id]);
  if (!m) throw bad('Pick who this is for.');
  const days = weekdays(req.body.days);
  if (!days.length) throw bad('Pick at least one day.');
  const tplId = intOrNull(req.body.template_id);
  const tpl = tplId ? await one('SELECT * FROM templates WHERE id = $1 AND business_id = $2', [tplId, req.biz.id]) : null;
  const start = tpl ? tpl.start_time : req.body.start_time;
  const end = tpl ? tpl.end_time : req.body.end_time;
  if (!TIME.test(start || '') || !TIME.test(end || '')) throw bad('Pick a template or set a start and end time.');
  if (start === end) throw bad('Start and end time can’t be the same.');
  const brk = tpl ? tpl.break_minutes : Math.min(Math.max(Number.parseInt(req.body.break_minutes, 10) || 0, 0), 480);
  const roleId = tpl ? tpl.role_id : await checkRole(req.biz.id, intOrNull(req.body.role_id));
  const row = await one(
    `INSERT INTO regular_shifts (business_id, member_id, template_id, days, start_time, end_time, break_minutes, role_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [req.biz.id, m.id, tpl?.id || null, days, start, end, brk, roleId]
  );
  res.json({ regular: row });
});

api.delete('/b/:bid/regular/:id', async (req, res) => {
  requireManager(req);
  await q('DELETE FROM regular_shifts WHERE id = $1 AND business_id = $2', [req.params.id, req.biz.id]);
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

// Undo and redo: put a stretch of days back exactly the way it was (shifts and removed open shifts).
api.post('/b/:bid/shifts/restore', async (req, res) => {
  requireManager(req);
  const parts = Array.isArray(req.body.parts) ? req.body.parts.slice(0, 4) : [];
  if (!parts.length) throw bad('Nothing to restore.');
  const [members, roles, templates] = await Promise.all([
    q('SELECT id FROM members WHERE business_id = $1', [req.biz.id]),
    q('SELECT id FROM roles WHERE business_id = $1', [req.biz.id]),
    q('SELECT id FROM templates WHERE business_id = $1', [req.biz.id]),
  ]);
  const okMember = new Set(members.map((r) => r.id));
  const okRole = new Set(roles.map((r) => r.id));
  const okTpl = new Set(templates.map((r) => r.id));
  const clean = parts.map((p) => {
    const from = checkDate(p.from, 'start date');
    const to = checkDate(p.to, 'end date');
    if (to < from || (Date.parse(to) - Date.parse(from)) / 86400_000 > 6) throw bad('That date range is too long.');
    const shifts = (Array.isArray(p.shifts) ? p.shifts : []).slice(0, 1500).filter((x) => (
      okMember.has(Number(x.member_id)) && DATE.test(x.day || '') && x.day >= from && x.day <= to
      && TIME.test(x.start_time || '') && TIME.test(x.end_time || '') && x.start_time !== x.end_time
    )).map((x) => ({
      id: Number.isInteger(x.id) && x.id > 0 ? x.id : null,
      member_id: Number(x.member_id), day: x.day, start_time: x.start_time, end_time: x.end_time,
      break_minutes: Math.min(Math.max(Number.parseInt(x.break_minutes, 10) || 0, 0), 480),
      role_id: okRole.has(Number(x.role_id)) ? Number(x.role_id) : null,
      template_id: okTpl.has(Number(x.template_id)) ? Number(x.template_id) : null,
      notes: str(x.notes, 300),
    }));
    const skips = (Array.isArray(p.skips) ? p.skips : []).filter((k) => okTpl.has(Number(k.template_id)) && DATE.test(k.day || '') && k.day >= from && k.day <= to)
      .map((k) => ({ template_id: Number(k.template_id), day: k.day, count: Math.min(Math.max(Number.parseInt(k.count, 10) || 1, 1), 50) }));
    return { from, to, shifts, skips };
  });

  await tx(async (t) => {
    for (const p of clean) {
      await t.q('DELETE FROM shifts WHERE business_id = $1 AND day BETWEEN $2 AND $3', [req.biz.id, p.from, p.to]);
      await t.q('DELETE FROM open_skips WHERE business_id = $1 AND day BETWEEN $2 AND $3', [req.biz.id, p.from, p.to]);
    }
    for (const p of clean) {
      for (const x of p.shifts) {
        const vals = [req.biz.id, x.member_id, x.day, x.start_time, x.end_time, x.break_minutes, x.role_id, x.template_id, x.notes];
        // Keep the shift's old id when it's free, so nothing on screen jumps around.
        const kept = x.id ? await t.q(
          `INSERT INTO shifts (id, business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
           VALUES ($10, $1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING RETURNING id`, [...vals, x.id]) : [];
        if (!kept.length) {
          await t.q(`INSERT INTO shifts (business_id, member_id, day, start_time, end_time, break_minutes, role_id, template_id, notes)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, vals);
        }
      }
      for (const k of p.skips) {
        await t.q(`INSERT INTO open_skips (business_id, template_id, day, count) VALUES ($1, $2, $3, $4)
          ON CONFLICT (template_id, day) DO UPDATE SET count = EXCLUDED.count`, [req.biz.id, k.template_id, k.day, k.count]);
      }
    }
  });
  res.json({ ok: true });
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
    const users = await q('SELECT user_id FROM members WHERE business_id = $1 AND id = ANY($2::int[]) AND user_id IS NOT NULL', [req.biz.id, [...targetIds]]);
    const label = fmtDay(start).replace(/^\w+, /, '');
    pushLater(users.map((x) => x.user_id), {
      title: everyone ? 'New schedule is up' : 'Your schedule changed',
      body: everyone ? `${req.biz.name}: your shifts for the week of ${label} are ready.` : `${req.biz.name}: take a look at your week of ${label}.`,
      url: '/home',
    });
  }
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

// Hand out this week's template shifts to the team, based on availability and hours wanted.
api.post('/b/:bid/weeks/:start/autofill', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  if (weekStartOf(start, req.biz.week_start) !== start) throw bad('That date isn’t the start of a week.');
  const memberIds = Array.isArray(req.body.member_ids) ? req.body.member_ids.map(Number) : null;
  const result = await tx(async (t) => {
    // Save any changes to which days each template runs and how many people it needs.
    if (Array.isArray(req.body.templates)) {
      for (const x of req.body.templates) {
        const staff = Math.min(Math.max(Number.parseInt(x.staff, 10) || 1, 1), 50);
        await t.q('UPDATE templates SET days = $1, staff = $2 WHERE id = $3 AND business_id = $4', [weekdays(x.days), staff, x.id, req.biz.id]);
      }
    }
    return fillWeek(t, req.biz.id, start, { replace: req.body.replace === true, memberIds, fillAnyway: req.body.fill_anyway === true });
  });
  res.json(result);
});

// An open template shift isn't needed on this day (or bring them all back for the week).
api.post('/b/:bid/weeks/:start/skip', async (req, res) => {
  requireManager(req);
  const day = checkDate(req.body.day);
  const tpl = await one('SELECT id FROM templates WHERE id = $1 AND business_id = $2', [intOrNull(req.body.template_id), req.biz.id]);
  if (!tpl) throw new HttpError(404, 'Template not found.');
  await q(
    `INSERT INTO open_skips (business_id, template_id, day, count) VALUES ($1, $2, $3, 1)
     ON CONFLICT (template_id, day) DO UPDATE SET count = open_skips.count + 1`,
    [req.biz.id, tpl.id, day]
  );
  res.json({ ok: true });
});

api.post('/b/:bid/weeks/:start/unskip', async (req, res) => {
  requireManager(req);
  const start = checkDate(req.params.start);
  const r = await q('DELETE FROM open_skips WHERE business_id = $1 AND day >= $2 AND day < $3 RETURNING 1', [req.biz.id, start, addDays(start, 7)]);
  res.json({ restored: r.length });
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

/* ---------- plan and billing ---------- */

function requireOwner(req) {
  if (req.member.access !== 'owner') throw new HttpError(403, 'Only the owner can change the plan.');
}

api.get('/b/:bid/billing', async (req, res) => {
  const people = await peopleCount(req.biz.id);
  res.json({
    plan: publicPlan(req.plan, people),
    tiers: TIERS.map((t) => ({
      key: t.key, name: t.name, label: t.label, max: Number.isFinite(t.max) ? t.max : null,
      monthly: t.monthly, yearly: t.yearly,
      apple: { monthly: appleProductId(t.key, 'monthly'), yearly: appleProductId(t.key, 'yearly') },
    })),
    people,
    fits: tierFor(people).key,
    stripe: stripeReady(),
    apple: appleReady() ? { userId: appUserId(req.biz.id) } : null,
    hasStripe: Boolean(req.biz.stripe_customer),
  });
});

function planChoice(req, people) {
  const t = tierByKey(req.body.tier);
  const period = PERIODS.includes(req.body.period) ? req.body.period : null;
  if (!t || !period) throw bad('Pick a plan first.');
  if (people > t.max) throw bad(`You have ${people} people on your team, so you need a bigger plan than ${t.name}.`);
  return { tier: t.key, period };
}

// Website: pay with a card through Stripe. If they already pay on the website, switch the plan instead.
api.post('/b/:bid/billing/checkout', async (req, res) => {
  requireOwner(req);
  if (!stripeReady()) throw bad('Card payments aren’t set up on the website yet.');
  const { tier, period } = planChoice(req, await peopleCount(req.biz.id));
  if (req.plan.kind === 'paid' && req.plan.source === 'apple') {
    throw bad('You pay through Apple right now. Change your plan in the iPhone app, or cancel it there first.');
  }
  if (req.plan.kind === 'paid' && req.plan.source === 'stripe' && req.biz.stripe_sub) {
    await changeStripePlan({ biz: req.biz, tier, period });
    return res.json({ changed: true });
  }
  const url = await startCheckout({ biz: req.biz, tier, period, email: req.user.email, baseUrl: appUrl(req) });
  res.json({ url });
});

// Website: change the card, see receipts, or cancel.
api.post('/b/:bid/billing/portal', async (req, res) => {
  requireOwner(req);
  if (!stripeReady() || !req.biz.stripe_customer) throw bad('There’s nothing to manage on the website yet.');
  res.json({ url: await billingPortal({ biz: req.biz, baseUrl: appUrl(req) }) });
});

// iPhone app: after buying or restoring, check with Apple (through RevenueCat) and save the plan.
api.post('/b/:bid/billing/apple/sync', async (req, res) => {
  if (!revenueCatServerReady()) throw bad('Apple payments aren’t set up on the server yet.');
  const fresh = await syncApple(req.biz.id);
  const plan = fresh ? planState(fresh, await ownerEmail(req.biz.id)) : req.plan;
  res.json({ plan: publicPlan(plan, await peopleCount(req.biz.id)) });
});

/* ---------- site admin ---------- */

function requireAdmin(req) {
  const user = requireUser(req);
  if (!isAdminEmail(user.email)) throw new HttpError(404, 'Not found');
  return user;
}

api.get('/admin', async (req, res) => {
  requireAdmin(req);
  const rows = await q(
    `SELECT b.*, o.name AS owner, COALESCE(u.email, o.email) AS owner_email,
            (SELECT count(*)::int FROM members m WHERE m.business_id = b.id) AS people
       FROM businesses b
       LEFT JOIN LATERAL (SELECT * FROM members m WHERE m.business_id = b.id AND m.access = 'owner' ORDER BY m.id LIMIT 1) o ON true
       LEFT JOIN users u ON u.id = o.user_id
      ORDER BY b.created_at DESC`
  );
  const businesses = rows.map((b) => ({
    id: b.id, name: b.name, created_at: b.created_at, owner: b.owner, owner_email: b.owner_email, people: b.people,
    free_forever: b.free_forever, plan: planState(b, b.owner_email),
  }));
  res.json({
    businesses,
    setup: { stripe: stripeReady(), apple: appleReady(), appleServer: revenueCatServerReady(), push: pushReady(), email: Boolean(emailProvider()) },
  });
});

// Give a business a longer free trial (handy for the Apple reviewer's demo business).
api.post('/admin/businesses/:id/trial', async (req, res) => {
  requireAdmin(req);
  const days = Math.min(Math.max(Number.parseInt(req.body.days, 10) || 14, 1), 90);
  const b = await one(
    `UPDATE businesses SET trial_ends_at = GREATEST(trial_ends_at, now()) + make_interval(days => $1) WHERE id = $2 RETURNING id`,
    [days, req.params.id]
  );
  if (!b) throw new HttpError(404, 'That business is gone.');
  notifyBusiness(b.id, 'biz');
  res.json({ ok: true });
});

// Let a business use the app for free (or take that away).
api.post('/admin/businesses/:id/free', async (req, res) => {
  requireAdmin(req);
  const b = await one('UPDATE businesses SET free_forever = $1 WHERE id = $2 RETURNING id', [req.body.free === true, req.params.id]);
  if (!b) throw new HttpError(404, 'That business is gone.');
  notifyBusiness(b.id, 'biz');
  res.json({ ok: true });
});

/* ---------- errors ---------- */

api.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
api.use((err, req, res, next) => {
  if (err.status && (err.status < 500 || err.friendly)) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad request' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on our end. Please try again.' });
});
