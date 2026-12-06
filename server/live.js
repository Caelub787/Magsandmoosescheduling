// Live updates. Every open copy of the app keeps one connection here, so when someone
// changes the schedule, everyone else's screen updates right away without refreshing.
// Messages only say *what kind* of thing changed. Each app then reloads what it's allowed to see.

const byBusiness = new Map(); // business id -> Set of connections
const byUser = new Map(); // user id -> Set of connections

// Change counters, so an app whose live connection got cut can still notice something changed
// by asking now and then (see stamp()). BOOT changes on every restart.
const BOOT = Date.now().toString(36);
const bizCount = new Map();
const userCount = new Map();
const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);
export const stamp = (userId, businessId) => `${BOOT}.${bizCount.get(Number(businessId)) || 0}.${userCount.get(Number(userId)) || 0}`;

function add(map, key, conn) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(conn);
}
function remove(map, key, conn) {
  const set = map.get(key);
  if (!set) return;
  set.delete(conn);
  if (!set.size) map.delete(key);
}

export function openStream(req, res, { userId, businessId }) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write('retry: 4000\n\n');
  const conn = { res };
  add(byUser, userId, conn);
  if (businessId) add(byBusiness, businessId, conn);

  // A tiny message every 25 seconds keeps the connection from being closed for being idle.
  // The app also uses it to know the connection is still alive.
  const ping = setInterval(() => res.write('event: ping\ndata: 1\n\n'), 20_000);
  req.on('close', () => {
    clearInterval(ping);
    remove(byUser, userId, conn);
    if (businessId) remove(byBusiness, businessId, conn);
  });
}

function send(set, payload) {
  if (!set) return;
  const line = `data: ${JSON.stringify(payload)}\n\n`;
  for (const conn of set) {
    try { conn.res.write(line); } catch { /* closed */ }
  }
}

// type: 'shifts' (schedule changed) or 'biz' (team, roles, templates or settings changed)
export function notifyBusiness(businessId, type, origin = null) {
  bump(bizCount, Number(businessId));
  send(byBusiness.get(Number(businessId)), { type, origin });
}

// Tells one person their list of businesses changed (added to or removed from a team).
export function notifyUser(userId, origin = null) {
  if (userId) bump(userCount, Number(userId));
  if (userId) send(byUser.get(Number(userId)), { type: 'me', origin });
}
