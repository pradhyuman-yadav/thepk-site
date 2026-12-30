// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createCache } from '../../server/cache.js';
import { createSquidex } from '../../server/squidex.js';
import { buildAboutData } from '../../src/services/cmsService.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

describe('createCache', () => {
  const quiet = { error() {} };

  it('serves a stale copy at once and refreshes behind it', async () => {
    let clock = 0;
    let release;
    const load = vi.fn().mockResolvedValueOnce(['old']).mockImplementationOnce(() => new Promise((r) => (release = r)));
    const get = createCache(load, { empty: [], ttlMs: 100, now: () => clock });
    expect(get.ready()).toBe(false);
    expect(await get()).toEqual(['old']);
    expect(get.ready()).toBe(true);
    await get();
    expect(load).toHaveBeenCalledTimes(1);
    clock = 200;
    expect(await get()).toEqual(['old']); // did not wait for the pending load
    release(['new']);
    await vi.waitFor(async () => expect(await get()).toEqual(['new']));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the last good copy when the CMS fails, and retries later', async () => {
    let clock = 0;
    const log = { error: vi.fn() };
    const load = vi.fn().mockResolvedValueOnce(['good']).mockRejectedValueOnce(new Error('down')).mockResolvedValue(['back']);
    const get = createCache(load, { empty: [], ttlMs: 100, retryMs: 50, log, now: () => clock });
    await get();
    clock = 150;
    expect(await get()).toEqual(['good']);
    await vi.waitFor(() => expect(log.error).toHaveBeenCalled());
    clock = 160;
    expect(await get()).toEqual(['good']);
    expect(load).toHaveBeenCalledTimes(2); // waits for retryMs
    clock = 300;
    await get();
    await vi.waitFor(async () => expect(await get()).toEqual(['back']));
  });

  it('gives up on a hanging CMS and reports that nothing has loaded', async () => {
    const get = createCache(() => new Promise(() => {}), { empty: [], timeoutMs: 20, log: quiet });
    expect(await get()).toEqual([]);
    expect(get.ready()).toBe(false);
  });

  it('shares one load between visitors who arrive together', async () => {
    const load = vi.fn(async () => ['x']);
    const get = createCache(load, { empty: [] });
    await Promise.all([get(), get(), get()]);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('a load that runs out of time', () => {
  it('is told to stop', async () => {
    let signal;
    const get = createCache((s) => new Promise(() => (signal = s)), { empty: [], timeoutMs: 20, log: { error() {} } });
    await get();
    expect(signal.aborted).toBe(true);
  });
});

describe('createSquidex with a broken CMS', () => {
  const cmsWith = (page) => {
    let pages = 0;
    const fetchImpl = async (input, { signal }) => {
      signal.throwIfAborted();
      const url = new URL(input);
      if (url.pathname.endsWith('/token')) return json({ access_token: 't', expires_in: 3600 });
      pages += 1;
      return json(page(Number(url.searchParams.get('$skip'))));
    };
    return { cms: createSquidex({ url: 'https://cms.test', clientId: 'id', clientSecret: 's3cret', fetchImpl }), count: () => pages };
  };
  const items = (from, n) => Array.from({ length: n }, (_, i) => ({ id: `i${from + i}` }));

  it('stops when pages repeat, without duplicates', async () => {
    const { cms, count } = cmsWith(() => ({ total: 1e6, items: items(0, 200) }));
    expect(await cms.fetchArticles()).toHaveLength(200);
    expect(count()).toBe(2);
  });

  it('reads on when the CMS uses smaller pages than asked for', async () => {
    const { cms } = cmsWith((skip) => ({ total: 120, items: items(skip, Math.min(50, 120 - skip)) }));
    expect(await cms.fetchArticles()).toHaveLength(120);
  });

  it('gives up on a list that never ends', async () => {
    const { cms, count } = cmsWith((skip) => ({ total: 1e9, items: items(skip, 200) }));
    await expect(cms.fetchArticles()).rejects.toThrow(/did not end/);
    expect(count()).toBe(50);
  });

  it('stops asking once the caller has given up', async () => {
    const stop = new AbortController();
    const { cms, count } = cmsWith((skip) => {
      if (skip === 400) stop.abort();
      return { total: 1e9, items: items(skip, 200) };
    });
    await expect(cms.fetchArticles({ signal: stop.signal })).rejects.toThrow(/abort/i);
    expect(count()).toBe(3);
  });
});

describe('createSquidex', () => {
  const make = (total, { rejectFirst = false } = {}) => {
    let rejected = !rejectFirst;
    const calls = [];
    const fetchImpl = vi.fn(async (input, options) => {
      const url = new URL(input);
      calls.push(url);
      if (url.pathname.endsWith('/token')) return json({ access_token: `t${calls.length}`, expires_in: 3600 });
      if (!rejected) {
        rejected = true;
        return json({}, 401);
      }
      expect(options.headers.Authorization).toMatch(/^Bearer t/);
      const skip = Number(url.searchParams.get('$skip'));
      const top = Number(url.searchParams.get('$top'));
      return json({ total, items: Array.from({ length: Math.min(top, total - skip) }, (_, i) => ({ id: skip + i })) });
    });
    return { cms: createSquidex({ url: 'https://cms.test', clientId: 'id', clientSecret: 's3cret', fetchImpl }), calls };
  };
  const tokens = (calls) => calls.filter((u) => u.pathname.endsWith('/token')).length;

  it('reads every page of a schema with one token', async () => {
    const { cms, calls } = make(450);
    const items = await cms.fetchArticles();
    expect(items.map((i) => i.id)).toEqual(Array.from({ length: 450 }, (_, i) => i));
    expect(tokens(calls)).toBe(1);
  });

  it('gets a new token when the CMS rejects the old one', async () => {
    const { cms, calls } = make(1, { rejectFirst: true });
    expect(await cms.fetchArticles()).toHaveLength(1);
    expect(tokens(calls)).toBe(2);
  });

  it('refuses to run without credentials, and keeps the secret out of errors', async () => {
    await expect(createSquidex({ clientId: 'id', clientSecret: '' }).fetchArticles()).rejects.toThrow('credentials are not set');
    const cms = createSquidex({ url: 'https://cms.test', clientId: 'id', clientSecret: 's3cret', fetchImpl: async () => json({}, 400) });
    await expect(cms.fetchArticles()).rejects.toThrow(/returned 400/);
    await expect(cms.fetchArticles()).rejects.not.toThrow(/s3cret/);
  });

  it('loads all five About schemas or none', async () => {
    const { cms } = make(1);
    expect(Object.keys(await cms.fetchAbout())).toEqual(['about', 'education', 'workexperience', 'projects', 'skills']);
  });
});

describe('buildAboutData', () => {
  it('maps CMS items, in display order, without unsafe links', () => {
    const data = buildAboutData({
      about: [{ data: { fullName: { iv: 'P Y' }, bio: { iv: 'One — two' }, SocialLinks: { iv: [{ platform: 'X', url: 'javascript:alert(1)' }, { platform: 'GH', url: 'github.com/x' }] } } }],
      education: [],
      workexperience: [
        { data: { role: { iv: 'Second' }, displayOrder: { iv: 2 }, startDate: { iv: '2024-01-01T00:00:00Z' }, isCurrent: { iv: true } } },
        { data: { role: { iv: 'First' }, displayOrder: { iv: 1 } } },
      ],
      projects: [{ data: { title: { iv: 'T' }, projectUrl: { iv: 'data:text/html,x' } } }],
      skills: [{ data: { name: { iv: 'JS' }, category: { iv: 'Web' } } }],
    });
    expect(data.about.bio).toBe('One - two');
    expect(data.about.socialLinks.map((l) => l.url)).toEqual(['#', 'https://github.com/x']);
    expect(data.experience.map((j) => j.role)).toEqual(['First', 'Second']);
    expect(data.experience[1].period).toBe('January 2024 - Present');
    expect(data.projects[0].projectUrl).toBe('#');
    expect(data.skills.Web[0].name).toBe('JS');
  });

  it('survives malformed entries', () => {
    const data = buildAboutData({
      about: [{ data: { SocialLinks: { iv: 'none' } } }],
      education: [null, { data: { achievements: { iv: [null, { achievement: 'A' }] }, startDate: { iv: 'soon' } } }],
      workexperience: [{ data: { technologies: { iv: 'JS' } } }],
      projects: [{ data: { images: { iv: {} } } }],
      skills: [{ data: { name: { iv: 'X' }, category: { iv: 'constructor' } } }, { data: { name: { iv: 'Y' }, category: { iv: '__proto__' } } }, null],
    });
    expect(data.education).toHaveLength(1);
    expect(data.education[0]).toMatchObject({ achievements: ['A'], startDate: 'soon' });
    expect(data.experience[0].technologies).toEqual([]);
    expect(Object.keys(data.skills)).toEqual(['constructor', '__proto__']);
  });
});

describe('deploy', () => {
  it('gives the container longer to stop than the server takes to finish replies', () => {
    const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
    const drain = Number(read('server/index.js').match(/DRAIN_MS = ([\d_]+)/)[1].replace('_', ''));
    const grace = Number(read('docker-compose.yml').match(/stop_grace_period: (\d+)s/)[1]) * 1000;
    expect(drain).toBeGreaterThanOrEqual(20_000);
    expect(grace).toBeGreaterThan(drain);
  });
});
