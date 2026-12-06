// Change APP_NAME in Render's environment settings to rename the app everywhere (emails too).
export const APP_NAME = process.env.APP_NAME || 'ReedScheduling';

export function appUrl(req) {
  const fixed = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  if (!req) return `http://localhost:${process.env.PORT || 3000}`;
  return `${req.protocol}://${req.get('host')}`;
}
