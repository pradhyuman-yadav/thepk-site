/**
 * Type for the background fill: faces, fonts and text metrics. No DOM beyond a scratch canvas, so the
 * same code runs on the page and in the background worker.
 */

// Default faces; pages with a skin override them through CSS variables (see readFaces)
export const DEFAULT_FACES = {
  display: "'Playfair Display', 'Times New Roman', serif",
  serif: "'Times New Roman', Georgia, serif",
  mono: "'Courier New', monospace",
};

/** Font string for one of the three faces at a size. */
export const fontFor = (face, size, faces) => {
  if (face === 'mono') return `700 ${size}px ${faces.mono}`;
  if (face === 'serif') return `italic 400 ${size}px ${faces.serif}`;
  return `${size >= 20 ? 900 : 700} ${size}px ${faces.display}`;
};

/** Give each {text, face} the font() that the packing code asks for. */
export const withFonts = (words, faces) => words.map((w) => ({ ...w, font: (size) => fontFor(w.face, size, faces) }));

let measureCtx = null;
const REF = 100;
const refCache = new Map();

/**
 * Text metrics for a CSS font string. Glyph metrics scale linearly with size, so each word and
 * face is measured once at 100px and scaled.
 */
export const measureText = (text, font) => {
  const sizeMatch = font.match(/(\d+(?:\.\d+)?)px/);
  const size = sizeMatch ? Number(sizeMatch[1]) : REF;
  const refFont = font.replace(/(\d+(?:\.\d+)?)px/, `${REF}px`);
  const key = `${refFont}|${text}`;
  if (!refCache.has(key)) {
    measureCtx ??= (typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')).getContext('2d');
    if (!measureCtx) return { w: 0, ascent: 0, descent: 0 };
    measureCtx.font = refFont;
    const m = measureCtx.measureText(text);
    refCache.set(key, { w: m.width, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent });
  }
  const r = refCache.get(key);
  const k = size / REF;
  return { w: r.w * k, ascent: r.ascent * k, descent: r.descent * k };
};
