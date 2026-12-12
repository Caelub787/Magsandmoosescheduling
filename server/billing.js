// Plans, the free trial, and payments.
//
// Every new business gets a free trial. After that it needs a plan, picked by team size.
// Plans are bought in the phone apps: through Apple on iPhone and Google Play on Android.
// RevenueCat keeps track of both for us:
//   REVENUECAT_APPLE_KEY, REVENUECAT_GOOGLE_KEY  public keys the apps use
//   REVENUECAT_SECRET_KEY                        lets the server check what was bought
//   REVENUECAT_WEBHOOK_AUTH                      a password RevenueCat sends with its updates
// The plan is saved on the business, so it works on every phone, whichever store it was bought in.
import crypto from 'node:crypto';
import { q, one } from './db.js';
import { isAdminEmail } from './config.js';

export const TRIAL_DAYS = 3;

// Base prices in cents (what the store prices are built from). Yearly is 12 months with 5% off.
export const TIERS = [
  { key: 'small', name: 'Small team', max: 49, label: 'Up to 49 people', monthly: 2500 },
  { key: 'medium', name: 'Growing team', max: 99, label: '50 to 99 people', monthly: 4000 },
  { key: 'large', name: 'Large team', max: 999, label: '100 to 999 people', monthly: 7500 },
  { key: 'huge', name: 'Huge team', max: Infinity, label: '1,000 people or more', monthly: 15000 },
].map((t) => ({ ...t, yearly: Math.round(t.monthly * 12 * 0.95) }));
export const PERIODS = ['monthly', 'yearly'];
export const tierByKey = (k) => TIERS.find((t) => t.key === k) || null;
// The smallest plan that fits this many people.
export const tierFor = (people) => TIERS.find((t) => people <= t.max) || TIERS[TIERS.length - 1];

// The name of each plan in RevenueCat's "default" offering (a package per plan and billing period).
export const packageId = (tier, period) => `${tier}_${period}`;

// Works out the plan from a store product: Apple's look like rs.small.monthly,
// Google's like rs.small with a base plan called monthly (sometimes written rs.small:monthly).
function parseProduct(id, plan = '') {
  const text = `${id} ${plan}`.toLowerCase();
  if (!/^rs[._]/.test(String(id || '').toLowerCase())) return null;
  const tier = /(small|medium|large|huge)/.exec(text)?.[1];
  const period = /(year|annual)/.test(text) ? 'yearly' : /month/.test(text) ? 'monthly' : null;
  return tier && period ? { tier, period } : null;
}

export const storeReady = () => Boolean(process.env.REVENUECAT_APPLE_KEY || process.env.REVENUECAT_GOOGLE_KEY);
export const revenueCatServerReady = () => Boolean(process.env.REVENUECAT_SECRET_KEY);
export const appUserId = (bizId) => `biz-${bizId}`;
const SOURCE = { app_store: 'apple', mac_app_store: 'apple', play_store: 'google' };

/* ---------- Where a business stands ---------- */

// Plans only count once payments are set up (the RevenueCat app keys are in Render).
// Until then everyone uses it for free. The day they're turned on, every business gets a fresh trial.
export const plansOn = () => storeReady();
let plansStartedAt = 0;
export async function startPlans() {
  if (!plansOn()) return;
  await q(`INSERT INTO app_settings (key, value) VALUES ('plans_started_at', $1) ON CONFLICT (key) DO NOTHING`, [new Date().toISOString()]);
  const row = await one(`SELECT value FROM app_settings WHERE key = 'plans_started_at'`);
  plansStartedAt = Date.parse(row.value) || Date.now();
}

const GRACE_MS = 3 * 86400_000; // a few days to sort out a failed payment before anything locks

// biz: a businesses row. ownerEmail: the owner's email (the site admin's own businesses are always free).
export function planState(biz, ownerEmail) {
  const now = Date.now();
  if (biz.free_forever || isAdminEmail(ownerEmail)) return { active: true, kind: 'free' };
  if (!plansOn()) return { active: true, kind: 'free', launch: true };
  const ends = biz.plan_ends_at ? new Date(biz.plan_ends_at).getTime() : 0;
  if ((biz.plan_status === 'active' || biz.plan_status === 'past_due') && ends + GRACE_MS > now) {
    return {
      active: true, kind: 'paid', tier: biz.plan_tier, period: biz.plan_period, source: biz.plan_source,
      ends_at: biz.plan_ends_at, cancels: biz.plan_cancels, late: biz.plan_status === 'past_due' || ends < now,
    };
  }
  const trialEnds = Math.max(new Date(biz.trial_ends_at).getTime(), plansStartedAt + TRIAL_DAYS * 86400_000);
  if (trialEnds > now) {
    return { active: true, kind: 'trial', trial_ends_at: new Date(trialEnds).toISOString(), days_left: Math.max(1, Math.ceil((trialEnds - now) / 86400_000)) };
  }
  return {
    active: false, kind: biz.plan_status ? 'ended' : 'trial_over',
    tier: biz.plan_tier, period: biz.plan_period, source: biz.plan_source,
  };
}

export async function ownerEmail(bizId) {
  const row = await one(
    `SELECT COALESCE(u.email, m.email) AS email FROM members m LEFT JOIN users u ON u.id = m.user_id
      WHERE m.business_id = $1 AND m.access = 'owner' ORDER BY m.id LIMIT 1`,
    [bizId]
  );
  return row?.email || '';
}

// The plan for a business. If a paid plan looks like it just ran out, check with the store first
// (renewals usually arrive by webhook, this is the backup).
const lastCheck = new Map();
export async function loadPlan(biz) {
  const email = await ownerEmail(biz.id);
  let state = planState(biz, email);
  const ends = biz.plan_ends_at ? new Date(biz.plan_ends_at).getTime() : 0;
  if (biz.plan_source && ends < Date.now() && revenueCatServerReady()
      && Date.now() - (lastCheck.get(biz.id) || 0) > 10 * 60_000) {
    lastCheck.set(biz.id, Date.now());
    try {
      const fresh = await syncStore(biz.id);
      if (fresh) state = planState(fresh, email);
    } catch (err) { console.warn('Plan check failed:', err.message); }
  }
  return state;
}

/* ---------- Apple and Google Play, through RevenueCat ---------- */

// Ask RevenueCat what this business has bought in either store, and save it.
export async function syncStore(bizId) {
  if (!revenueCatServerReady()) return null;
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId(bizId))}`, {
    headers: { authorization: `Bearer ${process.env.REVENUECAT_SECRET_KEY}` },
  });
  if (!res.ok) throw new Error(`RevenueCat said ${res.status}`);
  const subs = (await res.json()).subscriber?.subscriptions || {};
  let best = null;
  for (const [id, s] of Object.entries(subs)) {
    const p = parseProduct(id, s.product_plan_identifier);
    if (!p || !s.expires_date) continue;
    const ends = Date.parse(s.expires_date);
    if (!best || ends > best.ends) {
      best = { ...p, ends, source: SOURCE[s.store] || 'apple', cancels: Boolean(s.unsubscribe_detected_at), late: Boolean(s.billing_issues_detected_at) };
    }
  }
  const biz = await one('SELECT * FROM businesses WHERE id = $1', [bizId]);
  if (!biz || !best) return biz;
  const running = best.ends > Date.now();
  return one(
    `UPDATE businesses SET plan_source = $1, plan_status = $2, plan_tier = $3, plan_period = $4,
            plan_ends_at = to_timestamp($5), plan_cancels = $6 WHERE id = $7 RETURNING *`,
    [best.source, running ? (best.late ? 'past_due' : 'active') : 'ended', best.tier, best.period, best.ends / 1000, best.cancels, bizId]
  );
}

export function verifyRevenueCat(header) {
  const want = process.env.REVENUECAT_WEBHOOK_AUTH;
  if (!want || !header) return false;
  const a = Buffer.from(String(header).replace(/^Bearer\s+/i, ''));
  const b = Buffer.from(want.replace(/^Bearer\s+/i, ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Which businesses a RevenueCat webhook is about.
export function revenueCatBusinesses(event) {
  const ids = new Set([event?.app_user_id, event?.original_app_user_id, ...(event?.aliases || []), ...(event?.transferred_to || []), ...(event?.transferred_from || [])]);
  return [...ids].map((x) => /^biz-(\d+)$/.exec(String(x || ''))?.[1]).filter(Boolean).map(Number);
}

/* ---------- Team size ---------- */

export async function peopleCount(bizId) {
  return (await one('SELECT count(*)::int AS n FROM members WHERE business_id = $1', [bizId])).n;
}

// A friendly message if adding this many people goes over the plan.
export function checkRoom(plan, people, adding) {
  if (plan.kind !== 'paid') return null;
  const t = tierByKey(plan.tier);
  if (!t || people + adding <= t.max) return null;
  return `Your ${t.name} plan covers up to ${t.max} people. Switch to a bigger plan in Plan and billing to add more.`;
}

export function publicPlan(plan, people) {
  return { ...plan, people, fits: tierFor(people).key };
}

export async function businessesOwnedBy(userId) {
  return q(`SELECT b.* FROM businesses b JOIN members m ON m.business_id = b.id WHERE m.user_id = $1 AND m.access = 'owner'`, [userId]);
}
