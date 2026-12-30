/**
 * Paints the background type. Runs in a worker (backdropWorker.js) so it never holds up the page, or
 * on the page in small slices where a browser has no OffscreenCanvas.
 *
 * For each section of the page: first decide every word and its place (fillSteps, no drawing), then
 * draw the words one after another. A finished section is a picture that scrolls with the page, so it
 * is not drawn again. When content moves, only the words it now covers are erased and only the space it
 * freed is filled. Each section is split into short strips, so changing one word touches a small
 * canvas and not the whole section.
 */
import { drawFill, fillSteps, mulberry32, pickReplacement, splitCovered } from './textFill';
import { measureText, withFonts } from './backdropType';

export const FILL_MS = 900; // a section's words appear one by one over about this long
const SWAP_EVERY_MS = 700; // then one on-screen word changes at a time
const SWAP_GAP_MS = 160; // the empty moment between the old word and the new one

/** The strips a word touches: a word can cross from one strip into the next. */
export const stripsFor = (p, stripHeight, count) => {
  const first = Math.max(0, Math.floor((p.y - 1) / stripHeight));
  const last = Math.min(count - 1, Math.floor((p.y + p.h + 1) / stripHeight));
  return [first, last];
};

/**
 * Drawing order: reading order, starting at the first word the visitor can see.
 * @param {Array<{y:number}>} placed - in reading order
 * @param {number} from - top of the visible part, in section pixels
 */
export const drawOrder = (placed, from) => {
  const start = placed.findIndex((p) => p.y + p.h >= from);
  return start > 0 ? [...placed.slice(start), ...placed.slice(0, start)] : placed;
};

/**
 * @param {Object} env
 * @param {(fn: (now:number) => void) => any} env.frame - requestAnimationFrame of this thread
 * @param {(message:Object) => void} env.post - tells the page about progress
 * @param {(files:Array) => Promise} [env.loadFonts] - makes the page's web fonts usable on this thread
 * @param {number} [env.sliceMs] - longest stretch of work at a time
 */
export const createPainter = ({ frame, post, loadFonts = async () => {}, sliceMs = 8 }) => {
  const sections = new Map(); // id -> { strips, stripHeight, ratio, width, height, placed, visible, job }
  let queue = [];
  let working = false;
  let style = null; // { words }
  let ink = '#000';
  let styleReady = Promise.resolve();
  let still = false; // reduced motion
  let paused = false; // the visitor pressed pause
  let stopped = false;
  let swapTimer = null;

  const paint = (section, words) => {
    for (const p of words) {
      const [first, last] = stripsFor(p, section.stripHeight, section.strips.length);
      for (let i = first; i <= last; i += 1) section.contexts[i] && drawFill(section.contexts[i], [p], ink, -i * section.stripHeight);
    }
  };

  const erase = (section, p) => {
    const [first, last] = stripsFor(p, section.stripHeight, section.strips.length);
    // 1px margin covers glyph overhang; the 2px gap keeps neighbours untouched
    for (let i = first; i <= last; i += 1) section.contexts[i]?.clearRect(p.x - 1, p.y - 1 - i * section.stripHeight, p.w + 2, p.h + 2);
  };

  // Size every strip, which also empties it
  const prepare = (section, { width, height, ratio }) => {
    Object.assign(section, { width, height, ratio, placed: null, parked: null });
    section.contexts = section.strips.map((canvas, i) => {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(Math.max(1, Math.min(section.stripHeight, height - i * section.stripHeight)) * ratio);
      const ctx = canvas.getContext('2d');
      ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
      return ctx;
    });
  };

  const next = () => {
    if (working || stopped) return;
    if (!queue.length) return;
    // The section on screen goes first, so a fast scroll does not wait for the ones it passed
    const onScreen = queue.findIndex((q) => sections.get(q.id)?.visible);
    const [job] = queue.splice(Math.max(0, onScreen), 1);
    working = true;
    run(job).finally(() => {
      working = false;
      next();
    });
  };

  const nextFrame = () => new Promise((resolve) => frame(resolve));

  const run = async (job) => {
    await styleReady;
    const section = sections.get(job.id);
    const stale = () => stopped || !section || section.job !== job.job;
    if (stale()) return;

    // A change inside the page keeps every word that is still clear of the content
    const before = section.placed || section.parked;
    const update = job.instant && before && section.width === job.width && section.ratio === job.ratio;
    const { kept, covered } = update ? splitCovered(before, job.blocked, job.width, job.height) : { kept: [], covered: [] };
    const sameCanvas = update && section.placed && section.height === job.height;
    // Real content comes first: uncover it before working out what fills the gaps
    if (sameCanvas) {
      section.placed = kept;
      covered.forEach((p) => erase(section, p));
    }

    // 1. Decide every word and its place
    const steps = fillSteps({ width: job.width, height: job.height, blocked: job.blocked, keep: kept, words: style.words, measure: measureText, random: mulberry32(job.seed) });
    let r = steps.next();
    let until = performance.now() + sliceMs;
    while (!r.done) {
      if (performance.now() > until) {
        await nextFrame();
        if (stale()) return;
        until = performance.now() + sliceMs;
      }
      r = steps.next();
    }
    if (stale()) return;

    // 2. Draw them one after another
    if (sameCanvas) {
      paint(section, r.value);
      section.placed = [...section.placed, ...r.value]; // a word may have been swapped meanwhile
      post({ type: 'started', id: job.id, job: job.job });
      post({ type: 'finished', id: job.id, job: job.job, words: section.placed.length, drawn: r.value.length });
      return;
    }
    const placed = [...kept, ...r.value];
    const words = drawOrder(placed, job.from);
    prepare(section, job);
    section.parked = placed; // if content moves before the last word is drawn, continue from this layout
    post({ type: 'started', id: job.id, job: job.job });
    if (still || job.instant) {
      paint(section, words);
    } else {
      let drawn = 0;
      let start = null;
      while (drawn < words.length) {
        const now = await nextFrame();
        if (stale()) return;
        start ??= now;
        const target = Math.min(words.length, Math.max(drawn + 1, Math.ceil(((now - start) / FILL_MS) * words.length)));
        const budget = performance.now() + sliceMs;
        while (drawn < target && performance.now() < budget) {
          paint(section, [words[drawn]]);
          drawn += 1;
        }
      }
    }
    section.placed = placed;
    section.parked = null;
    post({ type: 'finished', id: job.id, job: job.job, words: placed.length, drawn: placed.length });
  };

  // One on-screen word changes at a time; only its own strip is touched
  const swapOne = () => {
    const ready = [...sections.values()].filter((s) => s.placed?.length && s.visible);
    if (working || paused || !ready.length) return;
    const section = ready[Math.floor(Math.random() * ready.length)];
    const { placed, visible, job } = section;
    let index = -1;
    for (let i = 0; i < 20 && index < 0; i += 1) {
      const at = Math.floor(Math.random() * placed.length);
      if (placed[at].y >= visible[0] && placed[at].y <= visible[1]) index = at;
    }
    if (index < 0) return;
    const word = pickReplacement(placed[index], style.words, measureText, Math.random);
    if (!word) return;
    erase(section, placed[index]);
    placed[index] = word;
    setTimeout(() => {
      if (!stopped && section.placed === placed && section.job === job) paint(section, [word]);
    }, SWAP_GAP_MS);
  };

  const handlers = {
    /** Words, faces and motion preference */
    style({ words, faces, fonts, reduced }) {
      still = reduced;
      styleReady = styleReady
        .then(() => loadFonts(fonts))
        .catch(() => {})
        .then(() => {
          style = { words: withFonts(words, faces) };
        });
      clearInterval(swapTimer);
      if (!reduced) swapTimer = setInterval(swapOne, SWAP_EVERY_MS);
    },
    /**
     * Ink colour. A theme switch tints the finished pictures in place, one fill per strip: the words,
     * their places and any fill in progress stay as they are.
     */
    ink({ color }) {
      ink = color;
      for (const { contexts } of sections.values()) {
        for (const ctx of contexts) {
          if (!ctx) continue;
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = 'source-in'; // only where there is already type
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
          ctx.restore();
        }
      }
    },
    /** A section's canvases, once */
    add({ id, strips, stripHeight }) {
      sections.set(id, { strips, stripHeight, contexts: [], placed: null, parked: null, visible: null, job: 0 });
    },
    /** Fill a section. A newer job for the same section replaces this one. */
    fill(job) {
      const section = sections.get(job.id);
      if (!section) return;
      section.job = job.job;
      queue = queue.filter((q) => q.id !== job.id);
      queue.push(job);
      next();
    },
    /** The part of a section on screen as [top, bottom], or null */
    visible({ id, range }) {
      const section = sections.get(id);
      if (section) section.visible = range;
    },
    paused({ value }) {
      paused = value;
    },
    /** Free the memory of a section far from the screen, but remember its words so it comes back the same */
    park({ id }) {
      const section = sections.get(id);
      if (!section?.placed) return;
      section.parked = section.placed;
      section.placed = null;
      section.contexts = [];
      section.strips.forEach((canvas) => {
        canvas.width = 0;
        canvas.height = 0;
      });
    },
    remove({ id }) {
      sections.delete(id);
      queue = queue.filter((q) => q.id !== id);
    },
    stop() {
      stopped = true;
      clearInterval(swapTimer);
      queue = [];
      sections.clear();
    },
  };

  return (message) => handlers[message.type]?.(message);
};
