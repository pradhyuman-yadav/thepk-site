/**
 * Time-based one-time passwords (RFC 6238): HMAC-SHA1, 30 second steps, 6 digits, as used by
 * Google Authenticator, Authy and most services.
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
 * @param {String} secret - Base32 secret
 * @param {Number} timeMs - Time in milliseconds
 * @returns {Promise<String|null>} The code, or null when the secret is not valid base32
 */
export const generateTotp = async (secret, timeMs = Date.now(), digits = 6) => {
  const bytes = decodeBase32(secret);
  if (!bytes) return null;
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(timeMs / 1000 / STEP_SECONDS)));
  const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const hash = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer));
  const offset = hash.getUint8(19) & 15;
  return String((hash.getUint32(offset) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
};

export const secondsLeft = (timeMs = Date.now()) => STEP_SECONDS - (Math.floor(timeMs / 1000) % STEP_SECONDS);
