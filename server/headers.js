/** Sent with every response, from pages to chat replies. */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self "https://dc-metro.thepk.in")',
};

/**
 * The compression to answer with, or null for none. An encoding refused with q=0 is never used.
 * @param {String} accepts - Accept-Encoding header
 * @returns {'br'|'gzip'|null}
 */
export const pickEncoding = (accepts = '') => {
  const accepted = new Set();
  for (const part of String(accepts).toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((s) => s.trim());
    const q = params.find((p) => /^q\s*=/.test(p));
    if (!q || Number(q.split('=')[1]) > 0) accepted.add(name);
  }
  return ['br', 'gzip'].find((name) => accepted.has(name)) ?? null;
};

/**
 * Whether the browser's copy is still current. Accepts a list, weak tags and "*".
 * @param {String|undefined} header - If-None-Match header
 * @param {String} etag - The file's tag, with its quotes
 */
export const matchesEtag = (header, etag) =>
  String(header ?? '')
    .split(',')
    .map((tag) => tag.trim().replace(/^W\//, ''))
    .some((tag) => tag === '*' || tag === etag);
