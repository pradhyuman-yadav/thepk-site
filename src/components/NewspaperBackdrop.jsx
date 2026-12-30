import { useEffect, useRef } from 'react';
import { useArticles } from '../hooks/useArticles';
import { buildVocabulary, collectBlocked, fontFiles, readFaces } from '../utils/backdropDom';
import { createPainter } from '../utils/backdropPainter';
import { useBackdropMotion } from '../hooks/useBackdropMotion';
import { prefersReducedMotion } from '../utils/wordWipe';

/**
 * Generated background type that fills every empty space of the page, word-wrap style: around and
 * between headings, paragraphs, links, the section links and the nameplate. Words are set at
 * 0/90/180/270 degrees with a 2px gap and never touch real content.
 *
 * This component measures the real content and decides which sections of the page need filling. The
 * painter (utils/backdropPainter.js) decides the words and draws them one after another, in a worker.
 *
 * Speed rules:
 * - Lazy: a section is filled when it comes near the screen, then kept. It scrolls with the page, so
 *   scrolling never draws it again.
 * - A theme switch only recolours the finished pictures.
 * - A content change touches only the sections whose own layout changed (see `signature`), and in those
 *   only the words that content now covers and the space it freed.
 * - Sections far from the screen give their memory back and return with the same words.
 *
 * Decorative only: aria-hidden, no pointer events, washed out with CSS opacity. Reduced motion:
 * sections are drawn in one go and words never change.
 */

const SECTION = 1024; // px of page height filled at a time
const STRIP = 256; // canvas height; a section is several strips
const NEAR = 120; // start a section when it is this close to the screen, so its words arrive in view
const KEEP = 6000; // px from the screen beyond which a section gives its memory back
const REFRESH_MS = 400; // at most one re-measure per this long while content keeps changing
const MAX_RATIO = 1.5; // faint decoration: sharper than this costs memory and cannot be seen

const idle = (fn) =>
  typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 16);
const cancelIdle = (h) =>
  typeof window.cancelIdleCallback === 'function' ? window.cancelIdleCallback(h) : clearTimeout(h);

const PARKED = 'parked';
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const canUseWorker = () =>
  typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;

/** Start the painter in a worker, or on the page where that is not possible. */
const startPainter = (onMessage, onFailure) => {
  if (onFailure && canUseWorker()) {
    const worker = new Worker(new URL('../utils/backdropWorker.js', import.meta.url), { type: 'module' });
    let alive = false;
    worker.onmessage = (event) => {
      alive = true;
      onMessage(event.data);
    };
    worker.onerror = () => {
      if (!alive) onFailure(); // its file could not be loaded
    };
    return {
      send: (message, transfer = []) => worker.postMessage(message, transfer),
      surface: (canvas) => canvas.transferControlToOffscreen(),
      transfers: true,
      stop: () => worker.terminate(),
    };
  }
  const handle = createPainter({ frame: (fn) => requestAnimationFrame(fn), post: onMessage });
  return { send: handle, surface: (canvas) => canvas, stop: () => handle({ type: 'stop' }) };
};

const NewspaperBackdrop = () => {
  const layerRef = useRef(null);
  const { articles } = useArticles();
  const { paused } = useBackdropMotion();
  const pausedRef = useRef(paused);
  const painterRef = useRef(null);

  useEffect(() => {
    pausedRef.current = paused;
    painterRef.current?.send({ type: 'paused', value: paused });
  }, [paused]);

  useEffect(() => {
    const layer = layerRef.current;
    const host = layer?.parentElement;
    if (!layer || !host || !articles.length) return undefined;

    const sections = []; // { el, id, dirty, job, signature }
    let blocked = null;
    let version = 0;
    let edition = newSeed(); // changes per page: a new composition each time
    let handle = null;
    let debounce = null;
    let jobs = 0;
    let lastWidth = layer.clientWidth;
    let lastRefresh = 0;

    const onMessage = (message) => {
      const section = sections.find((s) => s.id === message.id);
      if (section && message.type === 'started' && message.job === section.job) section.el.classList.add('is-drawn');
    };
    const removeSection = (section) => {
      observer.unobserve(section.el);
      section.el.remove();
    };
    const launchPainter = (onFailure) => {
      const started = startPainter(onMessage, onFailure);
      painterRef.current = started;
      started.send({ type: 'paused', value: pausedRef.current });
      return started;
    };
    let painter = launchPainter(() => {
      // No worker after all: start over on the page itself
      painter.stop();
      sections.splice(0).forEach(removeSection);
      sentInk = '';
      sentFaces = '';
      painter = launchPainter();
      refresh();
    });

    // --backdrop-ink lets a skin colour the background type (Flightline uses its sky blue)
    let sentInk = '';
    const sendInk = () => {
      const cs = getComputedStyle(document.documentElement);
      const color = cs.getPropertyValue('--backdrop-ink').trim() || cs.getPropertyValue('--ink').trim() || '#1A1A1A';
      if (color === sentInk) return;
      sentInk = color;
      painter.send({ type: 'ink', color });
    };
    // The theme and the skin are attributes on <html>
    const themeWatch = new MutationObserver(sendInk);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-dark', 'data-skin'] });

    // Fonts follow the page skin too
    let sentFaces = '';
    const sendStyle = () => {
      sendInk();
      const faces = readFaces();
      const key = JSON.stringify(faces);
      if (key === sentFaces) return;
      sentFaces = key;
      const words = buildVocabulary(articles, faces).map(({ text, face }) => ({ text, face }));
      painter.send({ type: 'style', words, faces, fonts: fontFiles(faces), reduced: prefersReducedMotion() });
    };

    const topOf = (section) => layer.getBoundingClientRect().top + section.id * SECTION;
    // Measured from geometry so it works even where IntersectionObserver is paused (background tabs);
    // the observer only wakes this up on scroll
    const isNear = (section) => {
      const top = topOf(section);
      // A parked section only has to be painted, so it comes back well before it is needed
      const near = section.parked ? KEEP / 3 : NEAR;
      return top < window.innerHeight + near && top + SECTION > -near;
    };

    const fillNearby = () => {
      if (!blocked) return;
      const width = layer.clientWidth;
      for (const section of sections) {
        if (!section.dirty || !isNear(section)) continue;
        section.dirty = false;
        const top = section.id * SECTION;
        const height = Math.min(SECTION, layer.clientHeight - top);
        const local = blocked
          .filter((r) => r.bottom > top && r.top < top + height)
          .map((r) => ({ left: r.left, right: r.right, top: r.top - top, bottom: r.bottom - top }));
        // Nothing moved here: the picture already on the page is still right
        const signature = JSON.stringify([edition, width, height, sentFaces, local.map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round))]);
        if (signature === section.signature) continue;
        const instant = section.signature !== null; // a change inside the page, not a new page
        section.signature = signature;
        section.parked = false;
        section.job = jobs += 1;
        [...section.el.children].forEach((canvas, i) => {
          canvas.style.height = `${Math.max(0, Math.min(STRIP, height - i * STRIP))}px`;
        });
        painter.send({
          type: 'fill',
          id: section.id,
          job: section.job,
          width,
          height,
          blocked: local,
          // Same edition and section give the same layout, so in-place refreshes (typing, data) barely move
          seed: (edition ^ (section.id * 2654435761)) + width,
          ratio: Math.min(window.devicePixelRatio || 1, MAX_RATIO),
          from: Math.max(0, -topOf(section)),
          instant,
        });
      }
    };

    // Give back the canvases of sections far away on a long page; they are drawn again, with the same
    // words, before the visitor gets back to them
    const parkFar = () => {
      for (const section of sections) {
        if (section.parked || !section.el.classList.contains('is-drawn')) continue;
        const top = topOf(section);
        if (top < window.innerHeight + KEEP && top + SECTION > -KEEP) continue;
        section.parked = true;
        section.dirty = true;
        section.signature = PARKED;
        section.el.classList.remove('is-drawn');
        painter.send({ type: 'park', id: section.id });
      }
    };

    // Tell the painter which part of each section is on screen: only words there change
    const sendVisible = () => {
      for (const section of sections) {
        const top = topOf(section);
        const range = top < window.innerHeight && top + SECTION > 0 ? [Math.max(0, -top), window.innerHeight - top] : null;
        painter.send({ type: 'visible', id: section.id, range });
      }
    };

    const observer = new IntersectionObserver(
      () => {
        sendVisible();
        fillNearby();
      },
      { rootMargin: `${NEAR}px 0px` }
    );
    let scrollTimer = null;
    const onScroll = () => {
      scrollTimer ??= setTimeout(() => {
        scrollTimer = null;
        sendVisible();
        parkFar();
        fillNearby();
      }, 100);
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    // Match the number of sections to the page height
    const syncSections = () => {
      const count = Math.max(1, Math.ceil(layer.clientHeight / SECTION));
      while (sections.length < count) {
        const id = sections.length;
        const el = document.createElement('div');
        el.className = 'backdrop-tile';
        el.style.top = `${id * SECTION}px`;
        const surfaces = Array.from({ length: SECTION / STRIP }, () => {
          const canvas = document.createElement('canvas');
          el.appendChild(canvas);
          return painter.surface(canvas);
        });
        layer.appendChild(el);
        sections.push({ el, id, dirty: true, job: 0, signature: null, parked: false });
        painter.send({ type: 'add', id, strips: surfaces, stripHeight: STRIP }, painter.transfers ? surfaces : []);
        observer.observe(el);
      }
      while (sections.length > count) {
        const section = sections.pop();
        removeSection(section);
        painter.send({ type: 'remove', id: section.id });
      }
    };

    // Measure in idle time, capped so it never becomes a long task; stale runs stop when `version` moves on
    const runSliced = (gen, myVersion, done) => {
      const step = (deadline) => {
        if (myVersion !== version) return;
        const offered = typeof deadline?.timeRemaining === 'function' ? deadline.timeRemaining() : 8;
        const until = performance.now() + Math.min(16, Math.max(6, offered));
        let r = gen.next();
        while (!r.done && performance.now() < until) r = gen.next();
        if (r.done) done(r.value);
        else handle = idle(step);
      };
      handle = idle(step);
    };

    // Re-measure real content, then fill whatever changed
    const refresh = () => {
      lastRefresh = performance.now();
      version += 1;
      cancelIdle(handle);
      const myVersion = version;
      sendStyle();
      syncSections();
      // At a new width the old pictures no longer fit; those off screen wait until they are needed
      if (layer.clientWidth !== lastWidth) {
        lastWidth = layer.clientWidth;
        sections.filter((s) => !isNear(s)).forEach((s) => {
          s.job = jobs += 1;
          s.signature = null;
          s.el.classList.remove('is-drawn');
        });
      }
      runSliced(collectBlocked(host, layer), myVersion, (rects) => {
        blocked = rects;
        sections.forEach((s) => {
          s.dirty = true;
        });
        fillNearby();
        sendVisible();
      });
    };

    // Navigation: the old composition no longer fits the new page, so it goes at once
    const onPageChange = () => {
      clearTimeout(debounce);
      debounce = null;
      edition = newSeed();
      blocked = null;
      sections.forEach((s) => {
        s.job = jobs += 1; // ignore late news about the old page
        s.signature = null;
        s.parked = false;
        s.el.classList.remove('is-drawn');
      });
      refresh();
    };
    window.addEventListener('pagechange', onPageChange);

    // Soon after the first change, then at a steady pace while changes keep coming (a chat reply)
    const scheduleRefresh = () => {
      debounce ??= setTimeout(() => {
        debounce = null;
        refresh();
      }, Math.max(60, REFRESH_MS - (performance.now() - lastRefresh)));
    };

    // Content changes anywhere in the layout (loaded data, typing) and size changes. Ignores the
    // layer itself and the word-wipe clones, which only overlay existing content.
    const isClone = (node) => node.nodeType === 1 && node.hasAttribute('data-wipe-clone');
    const irrelevant = (r) =>
      r.target === layer ||
      layer.contains(r.target) ||
      (r.target.nodeType === 1 ? r.target : r.target.parentElement)?.closest('[data-backdrop-block]') ||
      (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(isClone));
    const mutations = new MutationObserver((records) => {
      if (records.every(irrelevant)) return;
      scheduleRefresh();
    });
    mutations.observe(host, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'open'] });
    const resize = new ResizeObserver(scheduleRefresh);
    resize.observe(host);

    // Text is measured with its real fonts, so wait for them
    let active = true;
    document.fonts.ready.then(() => active && refresh());
    document.fonts.addEventListener?.('loadingdone', scheduleRefresh); // a font that arrives later moves text

    return () => {
      active = false;
      version += 1;
      clearTimeout(debounce);
      clearTimeout(scrollTimer);
      cancelIdle(handle);
      window.removeEventListener('pagechange', onPageChange);
      window.removeEventListener('scroll', onScroll);
      observer.disconnect();
      mutations.disconnect();
      themeWatch.disconnect();
      resize.disconnect();
      document.fonts.removeEventListener?.('loadingdone', scheduleRefresh);
      painter.stop();
      painterRef.current = null;
      sections.forEach((s) => s.el.remove());
    };
  }, [articles]);

  return <div ref={layerRef} className="backdrop-layer" aria-hidden="true" />;
};

export default NewspaperBackdrop;
