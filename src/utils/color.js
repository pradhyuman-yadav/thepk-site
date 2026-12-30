/** Color conversions and the palettes of the Color Palette Generator. */

/** "#abc", "3498db" and the like as "#RRGGBB", or null when it is not a 3 or 6 digit hex color. */
export const parseHex = (input) => {
  const digits = input.trim().match(/^#?([a-f\d]{3}|[a-f\d]{6})$/i)?.[1];
  if (!digits) return null;
  return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`.toUpperCase();
};

export const hexToRgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** @returns {Number[]} Hue 0 to 359, saturation and lightness 0 to 100 */
export const hexToHsl = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  const l = max - range / 2;
  let h = 0;
  if (range) {
    if (max === r) h = (g - b) / range;
    else if (max === g) h = (b - r) / range + 2;
    else h = (r - g) / range + 4;
  }
  const s = range ? range / (1 - Math.abs(2 * l - 1)) : 0;
  return [(Math.round(h * 60) + 360) % 360, Math.round(s * 100), Math.round(l * 100)];
};

const hslToHex = (h, s, l) => {
  const reach = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const channel = (n) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    const value = l / 100 - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
};

// Each color is [degrees around the wheel, change in lightness, or else a fixed lightness]
export const PALETTES = {
  complementary: {
    label: 'Complementary',
    about: 'Colors opposite each other on the color wheel, for strong contrast.',
    colors: [[0, 0], [0, -20], [0, 20], [180, 0], [180, 20]],
  },
  analogous: {
    label: 'Analogous',
    about: 'Neighbors on the color wheel, for a calm and natural look.',
    colors: [[-30, 0], [0, 0], [30, 0], [-60, -15], [60, 15]],
  },
  triadic: {
    label: 'Triadic',
    about: 'Three colors evenly spaced on the wheel, vibrant but balanced.',
    colors: [[0, 0], [120, 0], [240, 0], [60, -20], [180, 20]],
  },
  tetradic: {
    label: 'Tetradic',
    about: 'Two complementary pairs, for rich and varied designs.',
    colors: [[0, 0], [60, 0], [180, 0], [240, 0], [120, -15]],
  },
  monochromatic: {
    label: 'Monochromatic',
    about: 'Lighter and darker versions of a single color.',
    colors: [[0, 0, 20], [0, 0, 40], [0, 0, 60], [0, 0, 80], [0, 0]],
  },
  'split-complementary': {
    label: 'Split complementary',
    about: 'A base color and the two neighbors of its opposite: contrast with less tension.',
    colors: [[0, 0], [150, 0], [210, 0], [30, -15], [-30, 15]],
  },
};

/** @returns {String[]} Five hex colors, one of which is the base color itself */
export const makePalette = (type, base) => {
  const [h, s, l] = hexToHsl(base);
  return PALETTES[type].colors.map(([turn, change, fixed]) =>
    turn || change || fixed ? hslToHex(h + turn, s, fixed ?? Math.min(100, Math.max(0, l + change))) : base
  );
};

export const formatColor = (hex, format) => {
  if (format === 'rgb') return `rgb(${hexToRgb(hex).join(', ')})`;
  if (format === 'hsl') {
    const [h, s, l] = hexToHsl(hex);
    return `hsl(${h}, ${s}%, ${l}%)`;
  }
  return hex;
};

/** Black or white, whichever is easier to read on the color. */
export const readableOn = (hex) => {
  const [r, g, b] = hexToRgb(hex).map((v) => (v / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#000000' : '#FFFFFF';
};
