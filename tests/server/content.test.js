// @vitest-environment node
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
});
