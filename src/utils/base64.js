/** Base64 for text (as UTF-8) and images. */

export const encodeText = (text, { urlSafe = false } = {}) => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  return urlSafe ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '') : encoded;
};

/**
 * Decode standard or URL-safe Base64, with or without padding and line breaks.
 * Throws an Error whose message can be shown to the visitor.
 */
export const decodeText = (input) => {
  const clean = input.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  if (/[^A-Za-z0-9+/]/.test(clean)) {
    throw new Error('This is not Base64: it contains characters that Base64 does not use.');
  }
  if (clean.length % 4 === 1) throw new Error('This Base64 is incomplete: at least one character is missing.');
  const bytes = Uint8Array.from(atob(clean), (char) => char.charCodeAt(0));
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`This is valid Base64, but it holds ${bytes.length} bytes of binary data, not text.`);
  }
};

const EXTENSIONS = { jpeg: 'jpg', 'svg+xml': 'svg', 'x-icon': 'ico', 'vnd.microsoft.icon': 'ico' };

/** Clean a pasted image data URL. Returns null when it is not one. */
export const parseImageUrl = (input) => {
  const url = /;base64,/i.test(input) ? input.replace(/\s/g, '') : input.trim();
  return /^data:image\/[\w.+-]+[;,]/i.test(url) ? url : null;
};

/** File name for an image data URL, with the extension its type calls for. */
export const imageFileName = (url) => {
  const type = url.match(/^data:image\/([\w.+-]+)/i)[1].toLowerCase();
  return `image.${EXTENSIONS[type] ?? type}`;
};
