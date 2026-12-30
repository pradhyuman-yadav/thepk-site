// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPainter, drawOrder, stripsFor } from '../../src/utils/backdropPainter.js';

const faces = { display: 'serif', serif: 'serif', mono: 'monospace' };
const words = ['Daily', 'News', 'OpenAI', 'chips'].map((text) => ({ text, face: 'display' }));

// A canvas that records which words are drawn on it, and when it is emptied
const makeCanvas = () => {
  const log = [];
  const ctx = {
    canvas: { width: 300, height: 100 },
    fillRect() { log.push(`TINT ${this.globalCompositeOperation} ${this.fillStyle}`); },
    setTransform() {}, save() {}, restore() {}, translate() {}, rotate() {},
    fillText: (t) => log.push(t),
    clearRect: () => log.push('ERASE'),
  };
  return { log, getContext: () => ctx, set width(v) { log.length = 0; log.sized = v; }, set height(v) { log.high = v; } };
};

let frames;
let posts;
let clock;
const flush = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
const step = async (ms) => { clock += ms; const run = frames.splice(0); run.forEach((f) => f(clock)); await flush(); };

const setup = async (style = {}) => {
  frames = []; posts = []; clock = 0;
  const send = createPainter({ frame: (f) => frames.push(f), post: (m) => posts.push(m), sliceMs: 1000 });
  const strips = [makeCanvas(), makeCanvas()];
  send({ type: 'style', words, faces, fonts: [], reduced: false, ...style });
  send({ type: 'add', id: 0, strips, stripHeight: 100 });
  const fill = (extra) => send({ type: 'fill', id: 0, job: 1, width: 300, height: 200, blocked: [], seed: 5, ratio: 1, from: 0, ...extra });
  const drawn = () => strips.flatMap((s) => s.log).filter((w) => w !== 'ERASE').length;
  return { send, strips, fill, drawn };
};

beforeEach(() => {
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() {
      return { font: '', measureText: (t) => ({ width: t.length * 50, actualBoundingBoxAscent: 70, actualBoundingBoxDescent: 20 }) };
    }
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('helpers', () => {
  it('finds the strips a word touches', () => {
    expect(stripsFor({ y: 10, h: 20 }, 100, 4)).toEqual([0, 0]);
    expect(stripsFor({ y: 90, h: 40 }, 100, 4)).toEqual([0, 1]);
    expect(stripsFor({ y: 390, h: 40 }, 100, 4)).toEqual([3, 3]);
  });

  it('starts drawing at the first visible word and loses none', () => {
    const placed = [0, 50, 100, 150].map((y) => ({ y, h: 10 }));
    expect(drawOrder(placed, 90).map((p) => p.y)).toEqual([100, 150, 0, 50]);
    expect(drawOrder(placed, 0)).toBe(placed);
  });
});

describe('createPainter', () => {
  it('decides the layout first, then draws words one after another until done', async () => {
    const { fill, drawn, send } = await setup();
    fill();
    await flush();
    expect(posts.map((p) => p.type)).toEqual(['started']);
    expect(drawn()).toBe(0);
    const counts = [];
    for (let i = 0; i < 80 && posts.length < 2; i += 1) { await step(16); counts.push(drawn()); }
    expect(posts[1].type).toBe('finished');
    expect(counts[0]).toBeLessThanOrEqual(2); // begins with a single word (which may cross two strips)
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(drawn()).toBeGreaterThanOrEqual(posts[1].words);
    send({ type: 'stop' });
  });

  it('draws nothing more once a section is finished', async () => {
    const { fill, strips, send } = await setup({ reduced: true });
    fill();
    await flush();
    expect(posts.at(-1).type).toBe('finished');
    const before = strips.map((s) => s.log.length);
    for (let i = 0; i < 30; i += 1) await step(16);
    expect(strips.map((s) => s.log.length)).toEqual(before);
    expect(frames).toHaveLength(0);
    send({ type: 'stop' });
  });

  it('recolours a finished picture on a theme switch without drawing any word again', async () => {
    const { fill, strips, drawn, send } = await setup({ reduced: true });
    fill();
    await flush();
    const words = drawn();
    send({ type: 'ink', color: '#eee' });
    await flush();
    for (const s of strips) expect(s.log.at(-1)).toBe('TINT source-in #eee');
    expect(drawn()).toBe(words + strips.length); // the one tint per strip and nothing else
    expect(posts.filter((p) => p.type === 'started')).toHaveLength(1);
    send({ type: 'stop' });
  });

  it('keeps the words that are still clear when content moves', async () => {
    const { fill, strips, send } = await setup({ reduced: true });
    fill();
    await flush();
    const total = posts.at(-1).words;
    strips.forEach((s) => s.log.splice(0));
    fill({ job: 2, instant: true, blocked: [{ left: 0, top: 0, right: 80, bottom: 40 }] });
    await flush();
    const done = posts.at(-1);
    expect(done).toMatchObject({ type: 'finished', job: 2 });
    expect(done.drawn).toBeLessThan(total / 2);
    expect(strips.some((s) => s.log.includes('ERASE'))).toBe(true);
    send({ type: 'stop' });
  });

  it('gives memory back for a parked section and brings the same words back', async () => {
    const { fill, strips, drawn, send } = await setup({ reduced: true });
    fill();
    await flush();
    const words = drawn();
    send({ type: 'park', id: 0 });
    expect(strips.map((s) => s.log.sized)).toEqual([0, 0]);
    fill({ job: 2, instant: true });
    await flush();
    expect(strips[0].log.sized).toBe(300);
    expect(drawn()).toBeGreaterThanOrEqual(words);
    send({ type: 'stop' });
  });

  it('drops an outdated job when a newer one arrives', async () => {
    const { fill, send } = await setup();
    fill();
    await flush();
    await step(16);
    fill({ job: 2, instant: true });
    for (let i = 0; i < 5; i += 1) await step(16);
    expect(posts.filter((p) => p.type === 'finished').map((p) => p.job)).toEqual([2]);
    send({ type: 'stop' });
  });

  it('fills the section on screen before the ones scrolled past', async () => {
    const { fill, send } = await setup({ reduced: true });
    for (const id of [1, 2]) send({ type: 'add', id, strips: [makeCanvas()], stripHeight: 200 });
    send({ type: 'visible', id: 2, range: [0, 100] });
    fill();
    fill({ id: 1 });
    fill({ id: 2 });
    for (let i = 0; i < 6; i += 1) await flush();
    expect(posts.filter((p) => p.type === 'finished').map((p) => p.id)).toEqual([0, 2, 1]);
    send({ type: 'stop' });
  });

  it('changes one word at a time, only in the visible part', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    const { fill, strips, send } = await setup();
    fill({ instant: true });
    await flush();
    const before = strips.map((s) => s.log.length);
    vi.advanceTimersByTime(3000);
    expect(strips.map((s) => s.log.length)).toEqual(before); // nothing on screen, nothing drawn
    send({ type: 'visible', id: 0, range: [0, 60] });
    vi.advanceTimersByTime(700);
    expect(strips.flatMap((s) => s.log).filter((w) => w === 'ERASE').length).toBeLessThanOrEqual(2);
    send({ type: 'stop' });
  });
});
