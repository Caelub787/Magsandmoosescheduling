// Push notifications to the phone apps.
//
// iPhone: sent straight to Apple (APNs). Needs, in Render's environment settings:
//   APNS_KEY_ID, APNS_TEAM_ID, and APNS_KEY (the whole text of the AuthKey_XXXX.p8 file)
//   Optional: APNS_BUNDLE_ID (defaults to com.reedscheduling.app), APNS_SANDBOX=1 for apps run from Xcode.
// Android: sent through Google's Firebase Cloud Messaging. Needs:
//   FIREBASE_SERVICE_ACCOUNT (the whole text of the service account .json file from Firebase)
import http2 from 'node:http2';
import crypto from 'node:crypto';
import { q } from './db.js';

const BUNDLE = process.env.APNS_BUNDLE_ID || 'com.reedscheduling.app';
const HOST = process.env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';

const appleReady = () => Boolean(process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_KEY);
const googleReady = () => Boolean(firebaseAccount());
export const pushReady = () => appleReady() || googleReady();
pushReady.detail = () => ({ pushApple: appleReady(), pushGoogle: googleReady() });

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/* ---------- iPhone (APNs) ---------- */

let appleToken = null;
let appleTokenAt = 0;
function appleAuth() {
  // Apple wants a fresh token at most every hour, and no more than every 20 minutes.
  if (appleToken && Date.now() - appleTokenAt < 40 * 60_000) return appleToken;
  const key = process.env.APNS_KEY.replace(/\\n/g, '\n');
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }));
  const body = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  appleToken = `${head}.${body}.${b64url(sig)}`;
  appleTokenAt = Date.now();
  return appleToken;
}

let session = null;
function connection() {
  if (session && !session.closed && !session.destroyed) return session;
  session = http2.connect(HOST);
  session.on('error', () => { session = null; });
  session.on('goaway', () => { session = null; });
  session.unref(); // don't keep the server awake just for this
  return session;
}

function sendApple(deviceToken, { title, body, url }) {
  return new Promise((resolve) => {
    let req;
    try {
      req = connection().request({
        ':method': 'POST',
        ':path': `/3/device/${deviceToken}`,
        authorization: `bearer ${appleAuth()}`,
        'apns-topic': BUNDLE,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
      });
    } catch (err) {
      session = null;
      resolve({ ok: false, reason: err.message });
      return;
    }
    let status = 0;
    let data = '';
    req.setEncoding('utf8');
    req.on('response', (h) => { status = h[':status']; });
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      let reason = '';
      try { reason = JSON.parse(data || '{}').reason || ''; } catch { /* ignore */ }
      const gone = status === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(reason);
      resolve({ ok: status === 200, gone, reason: reason || status });
    });
    req.on('error', (err) => resolve({ ok: false, reason: err.message }));
    req.setTimeout(10_000, () => { req.close(); resolve({ ok: false, reason: 'timeout' }); });
    req.end(JSON.stringify({ aps: { alert: { title, body }, sound: 'default' }, url }));
  });
}

/* ---------- Android (Firebase Cloud Messaging) ---------- */

let account;
function firebaseAccount() {
  if (account !== undefined) return account;
  try {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    account = raw ? JSON.parse(raw) : null;
    if (account && !(account.client_email && account.private_key && account.project_id)) account = null;
  } catch {
    console.warn('FIREBASE_SERVICE_ACCOUNT isn’t valid JSON. Paste the whole .json file.');
    account = null;
  }
  return account;
}

let googleToken = null;
let googleTokenUntil = 0;
let googleTokenAsk = null;
// Several phones at once share one sign in.
function googleAuth() {
  if (googleToken && Date.now() < googleTokenUntil) return Promise.resolve(googleToken);
  googleTokenAsk ||= askGoogle().finally(() => { googleTokenAsk = null; });
  return googleTokenAsk;
}
async function askGoogle() {
  const a = firebaseAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: a.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), a.private_key.replace(/\\n/g, '\n'));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claims}.${b64url(sig)}` }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Google sign in for notifications failed: ${json.error_description || json.error || res.status}`);
  googleToken = json.access_token;
  googleTokenUntil = Date.now() + Math.max(60, (json.expires_in || 3600) - 300) * 1000;
  return googleToken;
}

async function sendGoogle(deviceToken, { title, body, url }) {
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${firebaseAccount().project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await googleAuth()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token: deviceToken,
          notification: { title, body },
          data: { url },
          android: { priority: 'HIGH', notification: { sound: 'default', color: '#17a597', icon: 'ic_stat_notify' } },
        },
      }),
    });
    if (res.ok) return { ok: true };
    const json = await res.json().catch(() => ({}));
    const code = json.error?.details?.find?.((d) => d.errorCode)?.errorCode || json.error?.status || res.status;
    const gone = res.status === 404 || code === 'UNREGISTERED' || (res.status === 400 && /token/i.test(json.error?.message || ''));
    return { ok: false, gone, reason: code };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

/* ---------- Sending ---------- */

// Send a notification to these people's phones. url is the page to open when it's tapped.
export async function pushTo(userIds, { title, body, url = '/home' }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!pushReady() || !ids.length) return 0;
  const devices = await q(
    `SELECT d.token, d.platform FROM devices d JOIN users u ON u.id = d.user_id
      WHERE d.user_id = ANY($1::int[]) AND u.push_notifications`,
    [ids]
  );
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    const android = d.platform === 'android';
    if (android ? !googleReady() : !appleReady()) return;
    const r = android ? await sendGoogle(d.token, { title, body, url }) : await sendApple(d.token, { title, body, url });
    if (r.ok) { sent++; return; }
    // The app was deleted or the token is no good anymore: forget it.
    if (r.gone) await q('DELETE FROM devices WHERE token = $1', [d.token]).catch(() => {});
    else console.warn(`Push to ${android ? 'Android' : 'iPhone'} failed:`, r.reason);
  }));
  return sent;
}

// Same, but never lets a push problem break what the person was doing.
export function pushLater(userIds, message) {
  pushTo(userIds, message).catch((err) => console.warn('Push failed:', err.message));
}
