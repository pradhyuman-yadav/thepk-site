import { useEffect, useRef } from 'react';
import { useArticles } from '../hooks/useArticles';
import { useTheme } from '../contexts/theme';
import { fillSteps, drawFill, mulberry32, pickReplacement } from '../utils/textFill';
import { buildVocabulary, collectBlocked, measureText, readFaces } from '../utils/backdropDom';
import { prefersReducedMotion } from '../utils/wordWipe';

/**
 * Generated background type that fills every empty space of the page, word-wrap style: around and
 * between headings, paragraphs, links, the section links and the nameplate. Words are set at
 * 0/90/180/270 degrees with a 2px gap and never touch real content.
 *
 * - Each page and theme gets a freshly generated composition (a new seed per "edition").
 * - Tiles fade in and out with CSS opacity, which the GPU does without redrawing anything.
 * - Every few seconds a few on-screen words are replaced by new words that fit inside the same box.
 *
 * Speed rule: a canvas is drawn once per fill and once per word swap, never per frame. A tile holds
 * about 2,500 words, so animating words on the canvas froze page switches and kept a CPU core busy.
 *
 * The layer covers the whole layout (it scrolls with the page) and is split into canvas tiles that
 * are filled only near the viewport. Real content is measured from the DOM (utils/backdropDom.js).
 * Decorative only: aria-hidden, no pointer events, washed out with CSS opacity. Reduced motion: no
 * fades and no word swaps.
 */

const TILE = 1024;
const AMBIENT_EVERY_MS = 3500;
const AMBIENT_WORDS = 24; // words per visible tile that change per round
const MAX_RATIO = 1.5; // faint decoration: sharper than this costs memory and cannot be seen

const idle = (fn) =>
  typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 16);
const cancelIdle = (h) =>
  typeof window.cancelIdleCallback === 'function' ? window.cancelIdleCallback(h) : clearTimeout(h);

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const NewspaperBackdrop = () => {
  const layerRef = useRef(null);
  const { articles } = useArticles();
  const { isDarkMode } = useTheme();

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host || !articles.length) return undefined;

    // Fonts follow the page skin; refreshed in place on every refill
    const faces = readFaces();
    const vocabulary = buildVocabulary(articles, faces);
    // tile: { canvas, index, dirty, visible, placed, ratio }
    const tiles = [];
    let blocked = null;
    let version = 0;
    let edition = newSeed(); // changes per page and theme: a new composition each time
    let handle = null;
    let debounce = null;
    let busy = false;
    const random = Math.random;

    // --backdrop-ink lets a skin colour the background type (Flightline uses its sky blue)
    const ink = () => {
      const cs = getComputedStyle(document.documentElement);
      return cs.getPropertyValue('--backdrop-ink').trim() || cs.getPropertyValue('--ink').trim() || '#1A1A1A';
    };

    const contextFor = (tile) => {
      const ctx = tile.canvas.getContext('2d');
      if (ctx) ctx.setTransform(tile.ratio, 0, 0, tile.ratio, 0, 0);
      return ctx;
    };

    // ---- Idle-time work: measuring content and packing words ----
    // Run a generator in idle time, using what the browser offers (capped at 40ms so it never becomes
    // a long task); stale runs stop when `version` moves on
    const runSliced = (gen, myVersion, done) => {
      const step = (deadline) => {
        if (myVersion !== version) {
          busy = false;
          return;
        }
        const offered = typeof deadline?.timeRemaining === 'function' ? deadline.timeRemaining() : 8;
        const until = performance.now() + Math.min(40, Math.max(8, offered));
        let r = gen.next();
        while (!r.done && performance.now() < until) r = gen.next();
        if (r.done) done(r.value);
        else handle = idle(step);
      };
      handle = idle(step);
    };

    // A tile is worth filling when it is within ~600px of the viewport. Measured from geometry so it
    // works even where IntersectionObserver is paused (background tabs); the observer only wakes
    // this up on scroll.
    function nearViewport(tile) {
      const top = layer.getBoundingClientRect().top + tile.index * TILE;
      return top < window.innerHeight + 600 && top + TILE > -600;
    }

    const fillNextTile = () => {
      if (busy) return;
      const tile = tiles.find((t) => t.dirty && (t.visible || nearViewport(t)));
      if (!tile || !blocked) return;
      busy = true;
      const myVersion = version;
      const width = layer.clientWidth;
      const top = tile.index * TILE;
      const height = Math.min(TILE, layer.clientHeight - top);
      const local = blocked
        .filter((r) => r.bottom > top && r.top < top + height)
        .map((r) => ({ left: r.left, right: r.right, top: r.top - top, bottom: r.bottom - top }));
      const steps = fillSteps({
        width,
        height,
        blocked: local,
        words: vocabulary,
        measure: measureText,
        // Same edition and tile give the same layout, so in-place refreshes (typing, data) barely move
        random: mulberry32((edition ^ (tile.index * 2654435761)) + width),
      });
      runSliced(steps, myVersion, (placed) => {
        const { canvas } = tile;
        tile.ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
        // Setting the size also clears the canvas
        canvas.width = Math.round(width * tile.ratio);
        canvas.height = Math.round(height * tile.ratio);
        canvas.style.height = `${height}px`;
        const ctx = contextFor(tile);
        if (ctx) drawFill(ctx, placed, ink());
        Object.assign(tile, { placed, dirty: false });
        canvas.classList.add('is-drawn');
        busy = false;
        fillNextTile();
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          const tile = tiles.find((t) => t.canvas === e.target);
          if (tile) tile.visible = e.isIntersecting;
        });
        fillNextTile();
      },
      { rootMargin: '600px 0px' }
    );

    // Match the tile count to the page height
    const syncTiles = () => {
      const count = Math.max(1, Math.ceil(layer.clientHeight / TILE));
      while (tiles.length < count) {
        const canvas = document.createElement('canvas');
        canvas.className = 'backdrop-tile';
        canvas.style.top = `${tiles.length * TILE}px`;
        layer.appendChild(canvas);
        const tile = { canvas, index: tiles.length, dirty: true, visible: false, placed: null, ratio: 1 };
        tiles.push(tile);
        observer.observe(canvas);
      }
      while (tiles.length > count) {
        const tile = tiles.pop();
        observer.unobserve(tile.canvas);
        tile.canvas.remove();
      }
    };

    // Re-measure real content and mark every tile for a refill
    const refresh = () => {
      version += 1;
      busy = false;
      cancelIdle(handle);
      const myVersion = version;
      syncTiles();
      tiles.forEach((t) => {
        t.dirty = true;
      });
      Object.assign(faces, readFaces());
      // Canvas metrics need the faces loaded; cached fonts resolve immediately
      const loads = [`900 40px ${faces.display}`, `700 40px ${faces.display}`, `italic 400 20px ${faces.serif}`, `700 20px ${faces.mono}`].map((f) =>
        document.fonts.load(f).catch(() => null)
      );
      Promise.all(loads).then(() => {
        if (myVersion !== version) return;
        const origin = layer.getBoundingClientRect();
        runSliced(collectBlocked(host, origin), myVersion, (rects) => {
          blocked = rects;
          fillNextTile();
        });
      });
    };

    // Navigation: the old composition no longer fits the new page, so it goes at once and a new one
    // fades in when it is ready
    const onPageChange = () => {
      clearTimeout(debounce);
      edition = newSeed();
      tiles.forEach((t) => {
        t.placed = null;
        t.canvas.classList.remove('is-drawn');
      });
      refresh();
    };
    window.addEventListener('pagechange', onPageChange);

    const scheduleRefresh = () => {
      clearTimeout(debounce);
      debounce = setTimeout(refresh, 250);
    };

    // Content changes anywhere in the layout (loaded data, typing) and size changes. Ignores the
    // layer itself and the word-wipe clones, which only overlay existing content.
    const isClone = (node) => node.nodeType === 1 && node.hasAttribute('data-wipe-clone');
    const irrelevant = (r) =>
      r.target === layer ||
      layer.contains(r.target) ||
      (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(isClone));
    const mutations = new MutationObserver((records) => {
      if (records.every(irrelevant)) return;
      scheduleRefresh();
    });
    mutations.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'open'] });
    const resize = new ResizeObserver(scheduleRefresh);
    resize.observe(host);

    // ---- Ambient: a few on-screen words change every few seconds, in one draw per tile ----
    const swapWords = (tile, color) => {
      const ctx = contextFor(tile);
      if (!ctx) return;
      const count = Math.min(AMBIENT_WORDS, tile.placed.length);
      for (let i = 0; i < count; i += 1) {
        const index = Math.floor(random() * tile.placed.length);
        const old = tile.placed[index];
        const next = pickReplacement(old, vocabulary, measureText, random);
        if (!next) continue;
        // 1px margin covers glyph overhang; the 2px gap keeps neighbours untouched
        ctx.clearRect(old.x - 1, old.y - 1, old.w + 2, old.h + 2);
        drawFill(ctx, [next], color);
        tile.placed[index] = next;
      }
    };
    const ambient = prefersReducedMotion()
      ? null
      : setInterval(() => {
          if (document.visibilityState !== 'visible') return;
          const color = ink();
          tiles.filter((t) => t.placed && !t.dirty && t.visible).forEach((t) => swapWords(t, color));
        }, AMBIENT_EVERY_MS);

    document.fonts.ready.then(refresh);

    return () => {
      version += 1;
      clearTimeout(debounce);
      clearInterval(ambient);
      cancelIdle(handle);
      window.removeEventListener('pagechange', onPageChange);
      observer.disconnect();
      mutations.disconnect();
      resize.disconnect();
      tiles.forEach((t) => t.canvas.remove());
    };
  }, [articles, isDarkMode]);

  return <div ref={layerRef} className="backdrop-layer" aria-hidden="true" />;
};

export default NewspaperBackdrop;
