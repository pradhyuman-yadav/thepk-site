/**
 * Unpredictable random picks for passwords and secret keys. Math.random() is not safe for either.
 */

/** Uniform integer from 0 to max - 1. Values that would favour low numbers are thrown away. */
export const randomInt = (max) => {
  if (!Number.isInteger(max) || max < 1 || max > 0x100000000) throw new RangeError('max must be a positive integer');
  const limit = 0x100000000 - (0x100000000 % max);
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
};

/** Random string drawn from a character set. */
export const randomString = (length, charset) => Array.from({ length }, () => charset[randomInt(charset.length)]).join('');

/**
 * Random string with at least one character from every set, in random order.
 * @param {Number} length
 * @param {String[]} sets - Non-empty character sets
 */
export const randomFromSets = (length, sets) => {
  const required = sets.slice(0, length).map((set) => randomString(1, set));
  const chars = [...required, ...randomString(length - required.length, sets.join(''))];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
};
