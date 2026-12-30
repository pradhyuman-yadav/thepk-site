/**
 * Strength of a random password: how many guesses it would take, as a power of two.
 * @param {Number} length
 * @param {Number} characters - How many different characters each position was drawn from
 */
export const passwordStrength = (length, characters) => {
  const bits = Math.floor(length * Math.log2(characters));
  let level = 'Strong';
  if (bits < 50) level = 'Weak';
  else if (bits < 75) level = 'Medium';
  return { bits, level };
};
