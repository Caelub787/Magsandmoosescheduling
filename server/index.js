import express from 'express';
import compression from 'compression';
import crypto from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, pool } from './db.js';
import { startReminders, maybeSendReminders } from './reminders.js';
import { api } from './api.js';
import { calendarFeed } from './calendar.js';
import { APP_NAME } from './config.js';
import { verifyStripe, handleStripeEvent, verifyRevenueCat, revenueCatBusinesses, syncApple } from './billing.js';
import { notifyBusiness } from './live.js';
import { privacyPage, termsPage, supportPage } from './legal.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(here, '..', 'public');
const PORT = process.env.PORT || 3000;

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
// Live update streams must not be compressed, or messages would sit in a buffer.
app.use(compression({ filter: (req, res) => !req.path.startsWith('/api/live') && compression.filter(req, res) }));

app.use((req, res, next) => {
  res.set({
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    'x-frame-options': 'DENY',
  });
  next();
});

app.get('/healthz', async (req, res) => {
  maybeSendReminders();
  try { await pool.query('SELECT 1'); res.send('ok'); } catch { res.status(503).send('db down'); }
});

// Payment updates from Stripe (website) and RevenueCat (iPhone app). These come from their servers, not the app.
app.post('/api/stripe/webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  if (!verifyStripe(req.body, req.get('stripe-signature'))) return res.status(400).send('Bad signature');
  try {
    const biz = await handleStripeEvent(JSON.parse(req.body.toString('utf8')));
    if (biz) notifyBusiness(biz.id, 'biz');
    res.json({ received: true });
  } catch (err) {
    console.error('Stripe webhook failed:', err.message);
    res.status(500).json({ error: 'failed' });
  }
});
app.post('/api/revenuecat/webhook', express.json({ limit: '1mb' }), async (req, res) => {
  if (!verifyRevenueCat(req.get('authorization'))) return res.status(401).send('Not allowed');
  try {
    for (const id of revenueCatBusinesses(req.body?.event)) {
      const biz = await syncApple(id);
      if (biz) notifyBusiness(biz.id, 'biz');
    }
    res.json({ received: true });
  } catch (err) {
    console.error('RevenueCat webhook failed:', err.message);
    res.status(500).json({ error: 'failed' });
  }
});

app.use('/api', api);

const legal = (fn) => (req, res) => { res.set({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=600' }); res.send(fn()); };
app.get('/privacy', legal(privacyPage));
app.get('/terms', legal(termsPage));
app.get('/support', legal(supportPage));
app.get('/cal/:token', calendarFeed);

/* Build the service worker with a version made from the app files, so every deploy updates installed apps. */
async function listFiles(dir, base = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = path.posix.join(base, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(path.join(dir, entry.name), rel)));
    else out.push(rel);
  }
  return out;
}

let swCache = null;
async function buildServiceWorker() {
  const files = (await listFiles(PUBLIC)).filter((f) => f !== 'sw.js' && !f.endsWith('.md'));
  const hash = crypto.createHash('sha1');
  for (const f of files.sort()) hash.update(f).update(await readFile(path.join(PUBLIC, f)));
  const version = hash.digest('hex').slice(0, 10);
  const assets = ['/', ...files.filter((f) => f !== 'index.html').map((f) => `/${f}`)];
  const src = await readFile(path.join(PUBLIC, 'sw.js'), 'utf8');
  return src.replace('__VERSION__', version).replace('"__ASSETS__"', JSON.stringify(assets));
}

app.get('/sw.js', async (req, res, next) => {
  try {
    if (!swCache || process.env.NODE_ENV !== 'production') swCache = await buildServiceWorker();
    res.set({ 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache' });
    res.send(swCache);
  } catch (err) { next(err); }
});

let indexHtml = null;
async function sendIndex(req, res) {
  if (!indexHtml || process.env.NODE_ENV !== 'production') {
    indexHtml = (await readFile(path.join(PUBLIC, 'index.html'), 'utf8')).replaceAll('__APP_NAME__', APP_NAME.replace(/</g, '&lt;'));
  }
  res.set({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.send(indexHtml);
}

app.get('/manifest.webmanifest', async (req, res, next) => {
  try {
    const m = JSON.parse(await readFile(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));
    m.name = APP_NAME;
    m.short_name = APP_NAME.length > 12 ? APP_NAME.split(/\s+/)[0] : APP_NAME;
    res.set({ 'content-type': 'application/manifest+json', 'cache-control': 'no-cache' });
    res.send(JSON.stringify(m));
  } catch (err) { next(err); }
});

app.get(['/', '/index.html'], sendIndex);
app.use(express.static(PUBLIC, { index: false, maxAge: '1h' }));

// Every other page is handled by the app in the browser.
app.use((req, res, next) => {
  if (req.method !== 'GET' || path.extname(req.path)) return next();
  sendIndex(req, res).catch(next);
});

app.use((req, res) => res.status(404).send('Not found'));

migrate()
  .then(() => {
    app.listen(PORT, () => console.log(`${APP_NAME} is running on http://localhost:${PORT}`));
    startReminders();
  })
  .catch((err) => {
    console.error('Could not set up the database:', err.message);
    process.exit(1);
  });
