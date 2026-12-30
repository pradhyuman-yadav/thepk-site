/**
 * Time-based one-time passwords (RFC 6238). The defaults, HMAC-SHA1, 30 second steps and 6 digits,
 * are what Google Authenticator, Authy and most services use.
 */

export const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_SECONDS = 30;

/** Decode a base32 secret. Spaces, dashes, padding and case do not matter. Returns null when invalid. */
export const decodeBase32 = (secret) => {
  const clean = String(secret).toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  if (!clean || /[^A-Z2-7]/.test(clean)) return null;
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 255);
      value &= (1 << bits) - 1;
    }
  }
  return bytes.length ? new Uint8Array(bytes) : null;
};

/**
 * Read what the visitor typed: a secret key, or the otpauth:// link behind a 2FA QR code.
 * @returns {{secret: String, digits: Number, period: Number, algorithm: String}|{error: String}}
 */
export const parseTotpInput = (input) => {
  const text = input.trim();
  const settings = { secret: text, digits: 6, period: STEP_SECONDS, algorithm: 'SHA-1' };
  if (/^otpauth:/i.test(text)) {
    if (/^otpauth:\/\/hotp\//i.test(text)) return { error: 'This link is for counter-based codes (HOTP). Only time-based codes work here.' };
    const query = new URLSearchParams(text.split('?')[1]);
    settings.secret = query.get('secret') ?? '';
    settings.digits = Number(query.get('digits') ?? 6);
    settings.period = Number(query.get('period') ?? STEP_SECONDS);
    settings.algorithm = (query.get('algorithm') ?? 'SHA1').toUpperCase().replace(/^SHA-?/, 'SHA-');
    if (!settings.secret) return { error: 'This link has no secret key in it.' };
    if (![6, 7, 8].includes(settings.digits) || !Number.isInteger(settings.period) || settings.period < 1 || !['SHA-1', 'SHA-256', 'SHA-512'].includes(settings.algorithm)) {
      return { error: 'This link asks for a kind of code that is not supported here.' };
    }
  }
  return decodeBase32(settings.secret)
    ? settings
    : { error: 'This is not a valid key. Keys use the letters A to Z and the digits 2 to 7.' };
};

/**
 * @param {String} secret - Base32 secret
 * @param {Number} timeMs - Time in milliseconds
 * @returns {Promise<String|null>} The code, or null when the secret is not valid base32
 */
export const generateTotp = async (secret, timeMs = Date.now(), digits = 6, period = STEP_SECONDS, algorithm = 'SHA-1') => {
  const bytes = decodeBase32(secret);
  if (!bytes) return null;
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(timeMs / 1000 / period)));
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: algorithm }, false, ['sign']);
  const hash = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer));
  const offset = hash.getUint8(hash.byteLength - 1) & 15;
  return String((hash.getUint32(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
};

export const secondsLeft = (timeMs = Date.now(), period = STEP_SECONDS) => period - (Math.floor(timeMs / 1000) % period);
