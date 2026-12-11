// Push notifications to the iPhone app, sent straight to Apple (APNs).
// Needs, in Render's environment settings:
//   APNS_KEY_ID   the key's ID
//   APNS_TEAM_ID  your Apple Team ID
//   APNS_KEY      the whole text of the AuthKey_XXXX.p8 file
// Optional: APNS_BUNDLE_ID (defaults to com.reedscheduling.app), APNS_SANDBOX=1 for apps run from Xcode.
import http2 from 'node:http2';
import crypto from 'node:crypto';
import { q } from './db.js';

const BUNDLE = process.env.APNS_BUNDLE_ID || 'com.reedscheduling.app';
const HOST = process.env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';

export const pushReady = () => Boolean(process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_KEY);

const b64url = (buf) => Buffer.from(buf).toString('base64url');

let token = null;
let tokenAt = 0;
function authToken() {
  // Apple wants a fresh token at most every hour, and no more than every 20 minutes.
  if (token && Date.now() - tokenAt < 40 * 60_000) return token;
  const key = process.env.APNS_KEY.replace(/\\n/g, '\n');
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }));
  const body = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' });
  token = `${head}.${body}.${b64url(sig)}`;
  tokenAt = Date.now();
  return token;
}

let session = null;
function connection() {
  if (session && !session.closed && !session.destroyed) return session;
  session = http2.connect(HOST);
  session.on('error', () => { session = null; });
  session.on('goaway', () => { session = null; });
  // Don't keep the server awake just for this connection.
  session.unref();
  return session;
}

function sendOne(deviceToken, payload) {
  return new Promise((resolve) => {
    let req;
    try {
      req = connection().request({
        ':method': 'POST',
        ':path': `/3/device/${deviceToken}`,
        authorization: `bearer ${authToken()}`,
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
      resolve({ ok: status === 200, status, reason });
    });
    req.on('error', (err) => resolve({ ok: false, reason: err.message }));
    req.setTimeout(10_000, () => { req.close(); resolve({ ok: false, reason: 'timeout' }); });
    req.end(JSON.stringify(payload));
  });
}

// Send a notification to these people's phones. url is the page to open when it's tapped.
export async function pushTo(userIds, { title, body, url = '/home' }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!pushReady() || !ids.length) return 0;
  const devices = await q(
    `SELECT d.token FROM devices d JOIN users u ON u.id = d.user_id
      WHERE d.user_id = ANY($1::int[]) AND u.push_notifications`,
    [ids]
  );
  let sent = 0;
  const payload = { aps: { alert: { title, body }, sound: 'default' }, url };
  await Promise.all(devices.map(async (d) => {
    const r = await sendOne(d.token, payload);
    if (r.ok) { sent++; return; }
    // The app was deleted or the token is no good anymore: forget it.
    if (r.status === 410 || ['BadDeviceToken', 'Unregistered', 'DeviceTokenNotForTopic'].includes(r.reason)) {
      await q('DELETE FROM devices WHERE token = $1', [d.token]).catch(() => {});
    } else if (r.reason) {
      console.warn('Push failed:', r.status, r.reason);
    }
  }));
  return sent;
}

// Same, but never lets a push problem break what the person was doing.
export function pushLater(userIds, message) {
  pushTo(userIds, message).catch((err) => console.warn('Push failed:', err.message));
}
