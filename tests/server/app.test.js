// @vitest-environment node
import http from 'node:http';
import { cp, mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../server/app.js';
import { processArticleList } from '../../src/utils/richTextConverter.js';
import { rawArticles } from '../fixtures/articles.js';

const ABOUT = { about: { name: 'P', bio: '<b>bio</b>' }, education: [], experience: [], projects: [], skills: {} };
let server;
let base;
let dist;

// Minimal dist/ with the same markers as the real index.html
const INDEX = `<!doctype html><html><head>
    <!--seo-head-->
    <title>Default</title>
    <!--/seo-head-->
  </head><body><div id="root"><!--seo-body--></div><script type="module" src="/assets/app.js"></script></body></html>`;

const request = (pathname, { method = 'GET', headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(`${base}${pathname}`, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let body = Buffer.concat(chunks);
        if (res.headers['content-encoding'] === 'gzip') body = zlib.gunzipSync(body);
        if (res.headers['content-encoding'] === 'br') body = zlib.brotliDecompressSync(body);
        resolve({ status: res.statusCode, headers: res.headers, body: body.toString('utf8') });
      });
    });
    req.on('error', reject);
    req.end();
  });

beforeAll(async () => {
  dist = await mkdtemp(path.join(tmpdir(), 'thepk-dist-'));
  await mkdir(path.join(dist, 'assets'));
  await writeFile(path.join(dist, 'index.html'), INDEX);
  await writeFile(path.join(dist, 'assets', 'app.js'), 'console.log("app");'.repeat(100));
  await writeFile(path.join(dist, 'assets', 'playfair-display-latin-900-normal-abc.woff2'), 'font');
  await cp(new URL('../../public', import.meta.url), dist, { recursive: true });
  const articles = processArticleList(rawArticles);
  const handler = await createApp({ distDir: dist, getArticles: async () => articles, getAbout: async () => ABOUT });
  server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
  await rm(dist, { recursive: true, force: true });
});

describe('production server', () => {
  it('serves pages with SEO head, crawler body, inline data and font preload', async () => {
    const res = await request('/article/a-openai');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('<title>OpenAI launches a new reasoning model | Pradhyuman Yadav</title>');
    expect(res.body).not.toContain('<title>Default</title>');
    expect(res.body).toContain('window.__INITIAL_ARTICLES__=');
    expect(res.body).toContain('<link rel="preload" href="/assets/playfair-display-latin-900-normal-abc.woff2"');
    expect(res.body).toContain('<div id="root"><div class="ssr-shell">');
  });

  it('returns 404 for unknown pages and articles', async () => {
    expect((await request('/no-such-page')).status).toBe(404);
    expect((await request('/article/missing')).status).toBe(404);
  });

  it('redirects trailing slashes to the canonical path', async () => {
    const res = await request('/articles/?topic=openai');
    expect(res.status).toBe(301);
    expect(res.headers.location).toBe('/articles?topic=openai');
  });

  it('serves feeds with the right types', async () => {
    const cases = {
      '/robots.txt': 'text/plain; charset=utf-8',
      '/sitemap.xml': 'application/xml; charset=utf-8',
      '/rss.xml': 'application/rss+xml; charset=utf-8',
      '/llms.txt': 'text/plain; charset=utf-8',
    };
    for (const [p, type] of Object.entries(cases)) {
      const res = await request(p);
      expect(res.status, p).toBe(200);
      expect(res.headers['content-type'], p).toBe(type);
    }
  });

  it('serves hashed assets as immutable and gzips text when asked', async () => {
    const res = await request('/assets/app.js', { headers: { 'accept-encoding': 'gzip' } });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('immutable');
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.body).toContain('console.log');
    expect((await request('/assets/playfair-display-latin-900-normal-abc.woff2')).headers['content-type']).toBe('font/woff2');
  });

  it('blocks path traversal and missing files', async () => {
    expect((await request('/../package.json')).status).toBe(404);
    expect((await request('/%2e%2e/%2e%2e/package.json')).status).toBe(404);
    expect((await request('/assets/missing.js')).status).toBe(404);
  });

  it('answers HEAD without a body, rejects other methods, and reports health', async () => {
    const head = await request('/', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    const post = await request('/', { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.allow).toBe('GET, HEAD');
    expect((await request('/healthz')).body).toBe('ok');
  });

  it('sets basic security headers', async () => {
    const res = await request('/');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});

describe('security and content', () => {
  it('lets only our own scripts run', async () => {
    const first = await request('/');
    const csp = first.headers['content-security-policy'];
    const nonce = csp.match(/'nonce-([^']+)'/)[1];
    expect(csp).toContain("object-src 'none'");
    expect(csp.match(/script-src[^;]*/)[0]).not.toContain('unsafe-inline');
    expect(first.body).toContain(`<script nonce="${nonce}">window.__INITIAL_ARTICLES__=`);
    expect(first.body).not.toMatch(/<script>/);
    expect((await request('/')).headers['content-security-policy']).not.toContain(nonce);
    expect(first.headers['strict-transport-security']).toBeDefined();
  });

  it('serves articles without bodies in the list, and one full article', async () => {
    const list = JSON.parse((await request('/api/articles')).body);
    expect(list).toHaveLength(rawArticles.length);
    expect(list.some((a) => a.content)).toBe(false);
    const one = await request('/api/articles/a-openai');
    expect(JSON.parse(one.body).content).toContain('OpenAI released');
    expect((await request('/api/articles/nope')).status).toBe(404);
    expect((await request('/api/anything')).status).toBe(404);
  });

  it('serves the About data, inlined and escaped on its page', async () => {
    expect(JSON.parse((await request('/api/about')).body)).toEqual(ABOUT);
    const page = await request('/about');
    expect(page.body).toContain('window.__INITIAL_ABOUT__=');
    expect(page.body).toContain('&lt;b&gt;bio&lt;/b&gt;');
    expect(page.body).not.toContain('__INITIAL_ARTICLES__');
  });

  it('does not send the article list to pages that do not show it', async () => {
    expect((await request('/tools')).body).not.toContain('__INITIAL_ARTICLES__');
  });

  it('prefers brotli and answers a repeat request with 304', async () => {
    const res = await request('/assets/app.js', { headers: { 'accept-encoding': 'gzip, br' } });
    expect(res.headers['content-encoding']).toBe('br');
    expect(res.body).toContain('console.log');
    const again = await request('/assets/app.js', { headers: { 'if-none-match': res.headers.etag } });
    expect(again.status).toBe(304);
    expect(again.body).toBe('');
  });

  it('understands every form of If-None-Match', async () => {
    const { etag } = (await request('/assets/app.js')).headers;
    const status = async (value) => (await request('/assets/app.js', { headers: { 'if-none-match': value } })).status;
    for (const value of [`W/${etag}`, `"other", ${etag}`, `"other",W/${etag}`, '*']) expect(await status(value), value).toBe(304);
    for (const value of ['"other"', etag.slice(1, -1), '']) expect(await status(value), value).toBe(200);
  });

  it('does not use an encoding the browser refuses', async () => {
    const encoding = async (value) => (await request('/assets/app.js', { headers: { 'accept-encoding': value } })).headers['content-encoding'];
    expect(await encoding('br;q=0, gzip;q=0')).toBeUndefined();
    expect(await encoding('br;q=0, gzip')).toBe('gzip');
    expect(await encoding('gzip;q=0.5, br;q=0.1')).toBe('br');
    expect(await encoding('identity')).toBeUndefined();
  });

  it('serves the icons and the manifest with the right types', async () => {
    const types = { '/favicon.ico': 'image/x-icon', '/apple-touch-icon.png': 'image/png', '/og-image.png': 'image/png', '/site.webmanifest': 'application/manifest+json; charset=utf-8' };
    for (const [p, type] of Object.entries(types)) {
      const res = await request(p);
      expect(res.status, p).toBe(200);
      expect(res.headers['content-type'], p).toBe(type);
    }
    for (const { src } of JSON.parse((await request('/site.webmanifest')).body).icons) expect((await request(src)).status, src).toBe(200);
    const index = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
    for (const [, href] of index.matchAll(/<link rel="[^"]*(?:icon|manifest)" (?:type="[^"]*" )?href="([^"]+)"/g)) {
      expect((await request(href)).status, href).toBe(200);
    }
  });

  it('never redirects to another site', async () => {
    for (const p of ['//evil.test/', '///evil.test/x/', '/%5Cevil.test/']) {
      const res = await request(p);
      if (res.status === 301) expect(res.headers.location, p).toMatch(/^\/(?![/\\])/);
    }
  });

  it('reports a temporary error, not a missing page, before the CMS has answered', async () => {
    const getArticles = Object.assign(async () => [], { ready: () => false });
    const down = http.createServer(await createApp({ distDir: dist, getArticles }));
    await new Promise((r) => down.listen(0, '127.0.0.1', r));
    const at = (p) => fetch(`http://127.0.0.1:${down.address().port}${p}`);
    const page = await at('/article/a-openai');
    expect(page.status).toBe(503);
    expect(page.headers.get('retry-after')).toBe('60');
    expect((await at('/api/articles')).status).toBe(503);
    expect((await at('/api/about')).status).toBe(503);
    for (const p of ['/', '/articles', '/sitemap.xml', '/rss.xml', '/llms.txt']) {
      const res = await at(p);
      expect(res.status, p).toBe(503);
      expect(res.headers.get('retry-after'), p).toBe('60');
      expect(res.headers.get('cache-control'), p).toBe('no-store');
    }
    expect(await (await at('/articles')).text()).toContain('noindex,follow');
    // What does not depend on articles keeps working
    for (const p of ['/tools', '/robots.txt', '/healthz']) expect((await at(p)).status, p).toBe(200);
    down.closeAllConnections();
    await new Promise((r) => down.close(r));
  });
});
