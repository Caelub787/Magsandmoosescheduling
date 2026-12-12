// Things that only happen inside the phone apps (iPhone and Android): push notifications and
// paying through Apple or Google Play. In a web browser none of this runs.
import { api, store, go, h, icon, sheet, busy } from './lib.js';

export const isApp = /ReedSchedulingApp/.test(navigator.userAgent);
export const isAndroid = isApp && /Android/i.test(navigator.userAgent);
export const storeName = isAndroid ? 'Google Play' : 'Apple';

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
      if (store.user) api('/me/devices', { method: 'POST', body: { token: value, platform: isAndroid ? 'android' : 'ios' } }).catch(() => {});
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

/* ---------- Paying through Apple or Google Play (RevenueCat handles both) ---------- */

let configuredFor = null;
async function purchases(appUserId) {
  const P = await plugin('Purchases');
  const key = isAndroid ? store.config.iap?.google : store.config.iap?.apple;
  if (!P || !key) throw new Error('Buying in the app isn’t available right now.');
  if (!configuredFor) {
    await P.configure({ apiKey: key, appUserID: appUserId });
  } else if (configuredFor !== appUserId) {
    await P.logIn({ appUserID: appUserId });
  }
  configuredFor = appUserId;
  return P;
}

export const canBuyInApp = () => isApp && Boolean(isAndroid ? store.config.iap?.google : store.config.iap?.apple);

// The plans from the store, with prices in the person's own currency. Keyed by package name, like small_monthly.
export async function storePackages(appUserId) {
  const P = await purchases(appUserId);
  const { current, all } = await P.getOfferings();
  const offering = current || all?.default || Object.values(all || {})[0];
  if (!offering) throw new Error('No plans were found in the store yet.');
  return new Map((offering.availablePackages || []).map((p) => [p.identifier, p]));
}

export async function storeBuy(appUserId, aPackage) {
  const P = await purchases(appUserId);
  try {
    await P.purchasePackage({ aPackage });
    return true;
  } catch (err) {
    if (err?.userCancelled || err?.code === '1' || err?.code === 1 || /cancel/i.test(err?.message || '')) return false;
    throw new Error(err?.message || 'The store couldn’t finish the purchase. Please try again.');
  }
}

export async function storeRestore(appUserId) {
  const P = await purchases(appUserId);
  await P.restorePurchases();
}

// Open the phone's own page for managing or canceling the plan.
export async function storeManage(appUserId) {
  let url = null;
  try {
    const P = await purchases(appUserId);
    url = (await P.getCustomerInfo())?.customerInfo?.managementURL || null;
  } catch { /* fall back below */ }
  location.href = url || (isAndroid
    ? 'https://play.google.com/store/account/subscriptions?package=com.reedscheduling.app'
    : 'itms-apps://apps.apple.com/account/subscriptions');
}

// Links to the app in the stores, for anyone on the website. Empty until the store links are set on the server.
export function storeLinks(cls = 'a.btn.sm') {
  if (isApp) return [];
  const s = store.config.stores || {};
  return [
    s.apple ? h(cls, { href: s.apple, target: '_blank', rel: 'noopener' }, 'App Store') : null,
    s.google ? h(cls, { href: s.google, target: '_blank', rel: 'noopener' }, 'Google Play') : null,
  ].filter(Boolean);
}
