// Plans, the free trial, and payments.
//
// Every new business gets a free trial. After that it needs a plan, picked by team size.
// People pay one of two ways:
//   * On the website, through Stripe (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET).
//   * In the iPhone app, through Apple, which RevenueCat keeps track of for us
//     (REVENUECAT_APPLE_KEY for the app, REVENUECAT_SECRET_KEY and REVENUECAT_WEBHOOK_AUTH for the server).
// Either way the plan is saved on the business, so it works everywhere.
import crypto from 'node:crypto';
import { q, one } from './db.js';
import { isAdminEmail } from './config.js';

export const TRIAL_DAYS = 3;

// Website prices in cents. Yearly is 12 months with 5% off.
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

// Apple product IDs (set these up in App Store Connect exactly like this).
export const appleProductId = (tier, period) => `rs.${tier}.${period}`;
function parseProduct(id) {
  const m = /^rs\.(small|medium|large|huge)\.(monthly|yearly)$/.exec(String(id || ''));
  return m ? { tier: m[1], period: m[2] } : null;
}

export const stripeReady = () => Boolean(process.env.STRIPE_SECRET_KEY);
export const appleReady = () => Boolean(process.env.REVENUECAT_APPLE_KEY);

/* ---------- Where a business stands ---------- */

const GRACE_MS = 3 * 86400_000; // a few days to sort out a failed payment before anything locks

// biz: a businesses row. ownerEmail: the owner's email (the site admin's own businesses are always free).
export function planState(biz, ownerEmail) {
  const now = Date.now();
  if (biz.free_forever || isAdminEmail(ownerEmail)) return { active: true, kind: 'free' };
  const ends = biz.plan_ends_at ? new Date(biz.plan_ends_at).getTime() : 0;
  if (biz.plan_status === 'active' && ends + GRACE_MS > now) {
    return {
      active: true, kind: 'paid', tier: biz.plan_tier, period: biz.plan_period, source: biz.plan_source,
      ends_at: biz.plan_ends_at, cancels: biz.plan_cancels, late: ends < now,
    };
  }
  if (biz.plan_status === 'past_due' && ends + GRACE_MS > now) {
    return { active: true, kind: 'paid', tier: biz.plan_tier, period: biz.plan_period, source: biz.plan_source, ends_at: biz.plan_ends_at, late: true };
  }
  const trialEnds = new Date(biz.trial_ends_at).getTime();
  if (trialEnds > now) {
    return { active: true, kind: 'trial', trial_ends_at: biz.trial_ends_at, days_left: Math.max(1, Math.ceil((trialEnds - now) / 86400_000)) };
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

// The plan for a business, checking with Apple first if an Apple plan looks like it just ran out
// (renewals usually arrive by webhook, this is the backup).
const lastAppleCheck = new Map();
export async function loadPlan(biz) {
  const email = await ownerEmail(biz.id);
  let state = planState(biz, email);
  const ends = biz.plan_ends_at ? new Date(biz.plan_ends_at).getTime() : 0;
  if (biz.plan_source === 'apple' && ends < Date.now() && revenueCatServerReady()
      && Date.now() - (lastAppleCheck.get(biz.id) || 0) > 10 * 60_000) {
    lastAppleCheck.set(biz.id, Date.now());
    try {
      const fresh = await syncApple(biz.id);
      if (fresh) state = planState(fresh, email);
    } catch (err) { console.warn('Apple plan check failed:', err.message); }
  }
  return state;
}

/* ---------- Stripe (website) ---------- */

function formEncode(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe(method, path, params) {
  const body = params ? formEncode(params) : null;
  const url = `https://api.stripe.com/v1${path}${method === 'GET' && body ? `?${body}` : ''}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: method === 'GET' ? undefined : body,
    });
  } catch (cause) {
    console.warn('Could not reach Stripe:', cause.message);
    const err = new Error('Couldn’t reach the card payment service. Please try again in a minute.');
    err.status = 503;
    err.friendly = true;
    throw err;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.warn('Stripe error:', res.status, json.error?.message);
    const err = new Error(`The card payment page had a problem: ${json.error?.message || `error ${res.status}`}`);
    err.status = 400; // show the message to the person instead of a generic error
    throw err;
  }
  return json;
}

// Prices are made in Stripe the first time they're needed, so there's nothing to set up by hand.
const priceCache = new Map();
async function stripePrice(tierKey, period) {
  const lookup = `rs_${tierKey}_${period}`;
  if (priceCache.has(lookup)) return priceCache.get(lookup);
  const t = tierByKey(tierKey);
  const found = await stripe('GET', '/prices', { 'lookup_keys[]': lookup, active: 'true', limit: 1 });
  let price = found.data?.[0];
  if (!price) {
    price = await stripe('POST', '/prices', {
      currency: 'usd',
      unit_amount: period === 'yearly' ? t.yearly : t.monthly,
      recurring: { interval: period === 'yearly' ? 'year' : 'month' },
      lookup_key: lookup,
      product_data: { name: `${t.name} (${t.label.toLowerCase()})` },
      metadata: { tier: tierKey, period },
    });
  }
  priceCache.set(lookup, price.id);
  return price.id;
}

function stripeStatus(s) {
  if (s === 'active' || s === 'trialing') return 'active';
  if (s === 'past_due') return 'past_due';
  return 'ended';
}

// Save a Stripe subscription onto its business.
export async function applyStripeSub(sub) {
  const bizId = Number(sub.metadata?.business_id);
  if (!bizId) return null;
  const item = sub.items?.data?.[0];
  const lookup = item?.price?.lookup_key || '';
  const m = /^rs_(small|medium|large|huge)_(monthly|yearly)$/.exec(lookup);
  const end = sub.current_period_end ?? item?.current_period_end ?? null;
  const biz = await one('SELECT * FROM businesses WHERE id = $1', [bizId]);
  if (!biz) return null;
  // Don't let an old, ended Stripe plan wipe out an Apple plan that's running.
  if (biz.plan_source === 'apple' && biz.plan_status === 'active' && stripeStatus(sub.status) === 'ended') return biz;
  return one(
    `UPDATE businesses SET plan_source = 'stripe', plan_status = $1, plan_tier = COALESCE($2, plan_tier),
            plan_period = COALESCE($3, plan_period), plan_ends_at = to_timestamp($4), plan_cancels = $5,
            stripe_customer = $6, stripe_sub = $7
      WHERE id = $8 RETURNING *`,
    [stripeStatus(sub.status), m?.[1] || null, m?.[2] || null, end || Date.now() / 1000,
      Boolean(sub.cancel_at_period_end || sub.cancel_at), String(sub.customer || ''), sub.id, bizId]
  );
}

export async function startCheckout({ biz, tier, period, email, baseUrl }) {
  const price = await stripePrice(tier, period);
  // Keep any trial days left, if Stripe allows it (it needs at least 2 days).
  const trialEnd = Math.floor(new Date(biz.trial_ends_at).getTime() / 1000);
  const keepTrial = trialEnd - Date.now() / 1000 > 48 * 3600 + 300;
  const session = await stripe('POST', '/checkout/sessions', {
    mode: 'subscription',
    line_items: { 0: { price, quantity: 1 } },
    success_url: `${baseUrl}/billing?paid=1`,
    cancel_url: `${baseUrl}/billing`,
    client_reference_id: String(biz.id),
    customer: biz.stripe_customer || undefined,
    customer_email: biz.stripe_customer ? undefined : email,
    allow_promotion_codes: 'true',
    metadata: { business_id: String(biz.id) },
    subscription_data: { metadata: { business_id: String(biz.id) }, trial_end: keepTrial ? trialEnd : undefined },
  });
  return session.url;
}

// Switch a running Stripe plan to another size or billing period.
export async function changeStripePlan({ biz, tier, period }) {
  const sub = await stripe('GET', `/subscriptions/${biz.stripe_sub}`);
  const price = await stripePrice(tier, period);
  const updated = await stripe('POST', `/subscriptions/${sub.id}`, {
    items: { 0: { id: sub.items.data[0].id, price } },
    proration_behavior: 'create_prorations',
    cancel_at_period_end: 'false',
  });
  return applyStripeSub(updated);
}

export async function billingPortal({ biz, baseUrl }) {
  const s = await stripe('POST', '/billing_portal/sessions', { customer: biz.stripe_customer, return_url: `${baseUrl}/billing` });
  return s.url;
}

// Stop a Stripe plan right away (used when a business or account is deleted).
export async function cancelStripe(biz) {
  if (!stripeReady() || !biz?.stripe_sub || biz.plan_source !== 'stripe' || biz.plan_status === 'ended') return;
  try { await stripe('DELETE', `/subscriptions/${biz.stripe_sub}`); } catch (err) { console.warn('Could not cancel Stripe plan:', err.message); }
}

// Check that a webhook really came from Stripe.
export function verifyStripe(raw, header) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')).map(([k, ...v]) => [k, v.join('=')]));
  const sigs = String(header).split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 600) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export async function handleStripeEvent(event) {
  const obj = event.data?.object || {};
  if (event.type === 'checkout.session.completed' && obj.subscription) {
    return applyStripeSub(await stripe('GET', `/subscriptions/${obj.subscription}`));
  }
  if (event.type.startsWith('customer.subscription.')) {
    // Always read the latest version, in case events arrive out of order.
    const sub = event.type === 'customer.subscription.deleted' ? obj : await stripe('GET', `/subscriptions/${obj.id}`).catch(() => obj);
    return applyStripeSub(sub);
  }
  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const subId = obj.subscription || obj.parent?.subscription_details?.subscription;
    if (subId) return applyStripeSub(await stripe('GET', `/subscriptions/${subId}`));
  }
  return null;
}

/* ---------- Apple (iPhone app, through RevenueCat) ---------- */

export const appUserId = (bizId) => `biz-${bizId}`;
export const revenueCatServerReady = () => Boolean(process.env.REVENUECAT_SECRET_KEY);

// Ask RevenueCat what this business has bought through Apple, and save it.
export async function syncApple(bizId) {
  if (!revenueCatServerReady()) return null;
  const res = await fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(appUserId(bizId))}`, {
    headers: { authorization: `Bearer ${process.env.REVENUECAT_SECRET_KEY}`, 'x-platform': 'ios' },
  });
  if (!res.ok) throw new Error(`RevenueCat said ${res.status}`);
  const subs = (await res.json()).subscriber?.subscriptions || {};
  let best = null;
  for (const [id, s] of Object.entries(subs)) {
    const p = parseProduct(id);
    if (!p || !s.expires_date) continue;
    const ends = Date.parse(s.expires_date);
    if (!best || ends > best.ends) best = { ...p, ends, cancels: Boolean(s.unsubscribe_detected_at), late: Boolean(s.billing_issues_detected_at) };
  }
  const biz = await one('SELECT * FROM businesses WHERE id = $1', [bizId]);
  if (!biz) return null;
  if (!best) return biz;
  const running = best.ends > Date.now();
  // A Stripe plan that's running wins over an old, ended Apple one.
  if (!running && biz.plan_source === 'stripe' && biz.plan_status !== 'ended') return biz;
  return one(
    `UPDATE businesses SET plan_source = 'apple', plan_status = $1, plan_tier = $2, plan_period = $3,
            plan_ends_at = to_timestamp($4), plan_cancels = $5 WHERE id = $6 RETURNING *`,
    [running ? (best.late ? 'past_due' : 'active') : 'ended', best.tier, best.period, best.ends / 1000, best.cancels, bizId]
  );
}

export function verifyRevenueCat(header) {
  const want = process.env.REVENUECAT_WEBHOOK_AUTH;
  if (!want || !header) return false;
  const got = String(header).replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got);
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

// Throws a friendly message if adding this many people goes over the plan.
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
