// Change APP_NAME in Render's environment settings to rename the app everywhere (emails too).
export const APP_NAME = process.env.APP_NAME || 'ReedScheduling';

export function appUrl(req) {
  const fixed = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  if (!req) return `http://localhost:${process.env.PORT || 3000}`;
  return `${req.protocol}://${req.get('host')}`;
}

import { createHash } from 'node:crypto';

// The site admin. The owner's account is built in as a fingerprint (a one way hash), so the
// email itself never appears in this public repository. ADMIN_EMAIL in Render can add more
// (several can be separated by commas).
const BUILT_IN_ADMINS = ['4f8c1f2c7d5b1043b42fc1966917eefc9aca7ec6d55a3fc22f2bfb1e485f12f3'];
export const ADMIN_EMAILS = (process.env.ADMIN_EMAIL || process.env.ADMIN_EMAILS || '')
  .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
const fingerprint = (email) => createHash('sha256').update(email).digest('hex');
export const isAdminEmail = (email) => {
  const e = String(email || '').trim().toLowerCase();
  return Boolean(e) && (ADMIN_EMAILS.includes(e) || BUILT_IN_ADMINS.includes(fingerprint(e)));
};
