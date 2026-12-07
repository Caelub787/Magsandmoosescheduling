// Change APP_NAME in Render's environment settings to rename the app everywhere (emails too).
export const APP_NAME = process.env.APP_NAME || 'ReedScheduling';

export function appUrl(req) {
  const fixed = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  if (!req) return `http://localhost:${process.env.PORT || 3000}`;
  return `${req.protocol}://${req.get('host')}`;
}

// The site admin(s): set ADMIN_EMAIL in Render (several can be separated by commas).
// Kept out of the code on purpose, so it isn't visible in the repository.
export const ADMIN_EMAILS = (process.env.ADMIN_EMAIL || process.env.ADMIN_EMAILS || '')
  .split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
export const isAdminEmail = (email) => ADMIN_EMAILS.includes(String(email || '').toLowerCase());
