// Things that only happen inside the iPhone app: push notifications and paying through Apple.
// On the website none of this runs.
import { api, store, go, h, icon, sheet, busy } from './lib.js';

export const isApp = /ReedSchedulingApp/.test(navigator.userAgent);

let core = null;
const plugins = new Map();
async function plugin(name) {
  if (!isApp) return null;
  core ||= await import('./vendor/capacitor.js');
  if (!core.Capacitor.isPluginAvailable(name)) return null;
  if (!plugins.has(name)) plugins.set(name, core.registerPlugin(name));
  return plugins.get(name);
}

/* ---------- Push notifications ---------- */

let pushListening = false;
const savedToken = () => localStorage.getItem('push-token');

async function pushPlugin() {
  const P = await plugin('PushNotifications');
  if (P && !pushListening) {
    pushListening = true;
    await P.addListener('registration', ({ value }) => {
      localStorage.setItem('push-token', value);
      if (store.user) api('/me/devices', { method: 'POST', body: { token: value } }).catch(() => {});
    });
    await P.addListener('registrationError', (e) => console.warn('Push setup failed', e));
    // Tapping a notification opens the page it's about.
    await P.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const url = notification?.data?.url;
      if (store.user && typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) go(url);
    });
  }
  return P;
}

// What the phone says about notifications: 'granted', 'denied', 'prompt', or null on the website.
export async function pushPermission() {
  if (!isApp) return null;
  try { return (await (await pushPlugin()).checkPermissions()).receive; } catch { return null; }
}

// Ask the phone for permission (only shows Apple's popup the first time), then sign this phone up.
export async function turnOnPush() {
  const P = await pushPlugin();
  if (!P) return null;
  let { receive } = await P.checkPermissions();
  if (receive.startsWith('prompt')) ({ receive } = await P.requestPermissions());
  if (receive === 'granted') await P.register();
  return receive;
}

// Called after every sign in: quietly keep this phone's token up to date, and offer notifications once.
export async function startNative() {
  if (!isApp || !store.user) return;
  const state = await pushPermission();
  if (state === 'granted') { turnOnPush().catch(() => {}); return; }
  if (state && state.startsWith('prompt') && !localStorage.getItem('push-offered')) {
    localStorage.setItem('push-offered', '1');
    setTimeout(offerPush, 1200);
  }
}

function offerPush() {
  const yes = h('button.btn.primary', { type: 'button' }, icon('bell'), 'Turn on');
  const s = sheet({
    title: 'Want a heads up?',
    body: h('div.stack',
      h('p', 'We can let you know when the schedule is posted or your shifts change, and remind you before a shift.'),
      h('p.small.muted', 'You can change this any time in Settings.')),
    foot: [h('button.btn.ghost', { type: 'button', onclick: () => s.close() }, 'Not now'), yes],
  });
  yes.addEventListener('click', () => busy(yes, async () => { await turnOnPush().catch(() => {}); s.close(); }));
}

// Before signing out, stop sending this phone notifications for that account.
export async function forgetDevice() {
  const token = savedToken();
  if (isApp && token) await api('/me/devices/remove', { method: 'POST', body: { token } }).catch(() => {});
}

/* ---------- Paying through Apple ---------- */

let configuredFor = null;
async function purchases(appUserId) {
  const P = await plugin('Purchases');
  if (!P) throw new Error('Not in the app.');
  if (!store.config.iap?.key) throw new Error('Buying in the app isn’t available right now.');
  if (!configuredFor) {
    await P.configure({ apiKey: store.config.iap.key, appUserID: appUserId });
  } else if (configuredFor !== appUserId) {
    await P.logIn({ appUserID: appUserId });
  }
  configuredFor = appUserId;
  return P;
}

// Apple's own prices, in the person's currency.
export async function appleProducts(appUserId, ids) {
  const P = await purchases(appUserId);
  const { products } = await P.getProducts({ productIdentifiers: ids });
  return new Map((products || []).map((p) => [p.identifier, p]));
}

export async function appleBuy(appUserId, product) {
  const P = await purchases(appUserId);
  try {
    await P.purchaseStoreProduct({ product });
    return true;
  } catch (err) {
    if (err?.userCancelled || err?.code === '1' || /cancel/i.test(err?.message || '')) return false;
    throw new Error(err?.message || 'Apple couldn’t finish the purchase. Please try again.');
  }
}

export async function appleRestore(appUserId) {
  const P = await purchases(appUserId);
  await P.restorePurchases();
}

export async function appleManage(appUserId) {
  try {
    const P = await purchases(appUserId);
    await P.showManageSubscriptions();
  } catch {
    location.href = 'itms-apps://apps.apple.com/account/subscriptions';
  }
}
