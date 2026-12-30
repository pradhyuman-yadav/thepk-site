/**
 * DOM side of the background fill: text measurement, the word vocabulary, and the rectangles of
 * real content that the fill must keep clear. The packing itself lives in textFill.js.
 */
import { countCategories } from './categorize';
import { DEFAULT_FACES, withFonts } from './backdropType';

export { DEFAULT_FACES };

/** Current type faces from the CSS variables on <html>, so skinned pages use their own fonts. */
export const readFaces = () => {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    display: pick('--font-display', DEFAULT_FACES.display),
    serif: pick('--font-serif', DEFAULT_FACES.serif),
    mono: pick('--font-mono', DEFAULT_FACES.mono),
  };
};

export const TEXT_PAD = 4; // clearance around real text
export const BOX_PAD = 2; // clearance around controls, rules and filled boxes
// Elements kept clear as whole boxes; [data-backdrop-block] lets components reserve an area (e.g. an animated lane)
const SOLID = 'img, svg, canvas, video, iframe, input, textarea, select, button, hr, progress, meter, [data-backdrop-block]';
const SKIP = '.backdrop-layer, [data-wipe-clone], [data-backdrop-block] *, script, style';
const MARKER = 18; // list bullets and <summary> triangles sit outside the measured text

/**
 * Vocabulary from the current edition: title words, topic names and the masthead.
 * `faces` is read each time a font string is built, so updating it in place re-skins later fills.
 */
export const buildVocabulary = (articles, faces = DEFAULT_FACES) => {
  const words = new Set(['THEPK.IN', 'Daily', 'News']);
  countCategories(articles).forEach((c) => words.add(c.label));
  articles.slice(0, 60).forEach((a) =>
    a.title.split(/\s+/).forEach((w) => {
      const clean = w.replace(/[^\p{L}\p{N}'.&-]/gu, '').replace(/^[.'&-]+|[.'&-]+$/g, '');
      if (clean.length >= 3) words.add(clean);
    })
  );
  // Each word keeps one face: display serif for most, italic body serif and mono for texture
  return withFonts(
    [...words].map((text, i) => ({ text, face: i % 7 === 0 ? 'mono' : i % 3 === 0 ? 'serif' : 'display' })),
    faces
  );
};

/**
 * The web font files behind the current faces, for the worker: it has its own font list and cannot see
 * the page's. System fonts have no file and need nothing.
 * @param {{display:string, serif:string, mono:string}} faces
 * @returns {Array<{family:string, weight:string, style:string, url:string}>}
 */
export const fontFiles = (faces) => {
  const wanted = new Set(Object.values(faces).map((f) => f.split(',')[0].replace(/['"]/g, '').trim()));
  const files = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's stylesheet
    }
    for (const rule of rules || []) {
      if (rule.constructor.name !== 'CSSFontFaceRule') continue;
      const family = rule.style.getPropertyValue('font-family').replace(/['"]/g, '').trim();
      const src = rule.style.getPropertyValue('src').match(/url\(["']?([^"')]+)["']?\)/)?.[1];
      if (!src || !wanted.has(family)) continue;
      files.push({
        family,
        weight: rule.style.getPropertyValue('font-weight') || '400',
        style: rule.style.getPropertyValue('font-style') || 'normal',
        url: new URL(src, sheet.href || document.baseURI).href,
      });
    }
  }
  // One weight per use: the heaviest file stands in for lighter ones the background never asks for
  const has = (f, weight) => files.some((o) => o.family === f.family && o.style === f.style && o.weight === weight);
  return files.filter((f) => !(f.weight === '800' && has(f, '900')));
};

// Hidden content (closed <details>, display:none, content-visibility) still reports boxes in some
// browsers; only rendered content should block the fill
const isRendered = (el) => (typeof el.checkVisibility === 'function' ? el.checkVisibility({ contentVisibilityAuto: true }) : true);

export const isTransparent = (color) =>
  !color || color === 'transparent' || /^rgba\([^)]*,\s*0(\.0+)?\)$/.test(color);

/**
 * Rectangles, relative to `origin`, that the fill must keep clear: text line boxes, media and
 * controls, borders, and filled backgrounds. A generator that yields between batches so long
 * pages never block the main thread; its return value is the rectangle list.
 * @param {Element} root
 * @param {Element|{left:number, top:number}} layer - what the rectangles are relative to. An element is
 *   measured again after every pause, because the visitor may have scrolled in between.
 */
export function* collectBlocked(root, layer) {
  const readOrigin = () => (layer.getBoundingClientRect ? layer.getBoundingClientRect() : layer);
  let origin = readOrigin();
  const out = [];

  // The visible window of the scroll boxes around an element; what is scrolled out of them blocks nothing
  let windows = new Map();
  const windowOf = (el) => {
    if (!el || el === root) return null;
    if (windows.has(el)) return windows.get(el);
    let w = windowOf(el.parentElement);
    const { overflowX, overflowY } = getComputedStyle(el);
    if (/auto|scroll|hidden|clip/.test(overflowX + overflowY)) {
      const r = el.getBoundingClientRect();
      w = w
        ? { left: Math.max(w.left, r.left), top: Math.max(w.top, r.top), right: Math.min(w.right, r.right), bottom: Math.min(w.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    windows.set(el, w);
    return w;
  };
  const visiblePart = (r, el) => {
    const w = windowOf(el);
    if (!w) return r;
    return { left: Math.max(r.left, w.left), top: Math.max(r.top, w.top), right: Math.min(r.right, w.right), bottom: Math.min(r.bottom, w.bottom) };
  };
  const resume = () => {
    origin = readOrigin();
    windows = new Map();
  };
  const pushRect = (r, pad) => {
    if (!(r.right - r.left > 0) || !(r.bottom - r.top > 0)) return;
    out.push({
      left: r.left - origin.left - pad,
      top: r.top - origin.top - pad,
      right: r.right - origin.left + pad,
      bottom: r.bottom - origin.top + pad,
    });
  };

  // Text: the actual line boxes, so filler can sit right next to short lines
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeValue.trim() && !node.parentElement?.closest(SKIP) && isRendered(node.parentElement)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const range = document.createRange();
  let count = 0;
  while (walker.nextNode()) {
    range.selectNodeContents(walker.currentNode);
    const { parentElement } = walker.currentNode;
    for (const r of range.getClientRects?.() || []) pushRect(visiblePart(r, parentElement), TEXT_PAD);
    count += 1;
    if (count % 150 === 0) {
      yield;
      resume();
    }
  }

  // Media, controls, borders and filled backgrounds
  const elements = root.querySelectorAll('*');
  for (let i = 0; i < elements.length; i += 1) {
    if (i % 150 === 149) {
      yield;
      resume();
    }
    const el = elements[i];
    if (el.closest(SKIP) || !isRendered(el)) continue;
    if (el.matches(SOLID)) {
      pushRect(visiblePart(el.getBoundingClientRect(), el.parentElement), BOX_PAD);
      continue;
    }
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.display === 'contents') continue;
    const r = visiblePart(el.getBoundingClientRect(), el.parentElement);
    if (cs.display === 'list-item' && cs.listStyleType !== 'none') {
      const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4 || 20;
      pushRect({ left: r.left - MARKER, right: r.left + MARKER, top: r.top, bottom: Math.min(r.bottom, r.top + line) }, 0);
    }
    if (!isTransparent(cs.backgroundColor)) {
      pushRect(r, BOX_PAD);
      continue;
    }
    const edges = [
      ['Top', (w) => ({ left: r.left, right: r.right, top: r.top, bottom: r.top + w })],
      ['Bottom', (w) => ({ left: r.left, right: r.right, top: r.bottom - w, bottom: r.bottom })],
      ['Left', (w) => ({ left: r.left, right: r.left + w, top: r.top, bottom: r.bottom })],
      ['Right', (w) => ({ left: r.right - w, right: r.right, top: r.top, bottom: r.bottom })],
    ];
    for (const [side, rectFor] of edges) {
      const width = parseFloat(cs[`border${side}Width`]) || 0;
      if (width > 0 && cs[`border${side}Style`] !== 'none' && !isTransparent(cs[`border${side}Color`])) pushRect(rectFor(width), BOX_PAD);
    }
  }
  return out;
}
