/**
 * Request handling for the production server, separated from startup so it can be tested with
 * fixture articles and a temporary dist/ directory. Uses only Node built-ins.
 */

import { createHash, randomBytes } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { SITE_URL } from '../src/seo/siteMeta.js';
import { SECURITY_HEADERS, matchesEtag, pickEncoding } from './headers.js';
import { renderPage, renderUnavailable, renderRobots, renderSitemap, renderRss, renderLlmsTxt, initialDataScript, liteArticle } from './render.js';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const TEXT = 'text/plain; charset=utf-8';
const JSON_TYPE = MIME['.json'];
// Sent with a 503: come back soon, and keep no copy of this answer
const TEMPORARY = { 'Cache-Control': 'no-store', 'Retry-After': '60' };
const COMPRESSIBLE = /^(text\/|application\/(json|xml|rss\+xml|manifest\+json)|image\/svg)/;

/**
 * Only our own scripts run: bundle files, plus the inline ones carrying this response's nonce.
 * connect-src stays open to https and localhost because the API tester calls whatever the visitor types.
 */
const contentSecurityPolicy = (nonce) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
    'frame-src https://dc-metro.thepk.in',
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');

const listFiles = async (dir) => {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));
};

/**
 * Build the request handler.
 * @param {{ distDir: string, getArticles: Function, getAbout?: Function, chat?: Function }} options
 *   getArticles and getAbout come from createCache (server/cache.js)
 * @returns {Promise<(req, res) => Promise<void>>}
 */
export const createApp = async ({ distDir, getArticles, getAbout = async () => null, chat }) => {
  const dist = path.resolve(distDir);

  // dist/ never changes while the server runs, so its files are indexed once and kept in memory.
  // Serving only what is in the index also means a request path can never reach outside dist/.
  const files = new Map();
  for (const file of await listFiles(dist)) {
    const body = await readFile(file);
    files.set(`/${path.relative(dist, file).split(path.sep).join('/')}`, {
      body,
      type: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      etag: `"${createHash('sha1').update(body).digest('base64url')}"`,
      encoded: {},
    });
  }

  // Preload the headline weights so text does not reflow when the display face arrives (avoids layout shift)
  const withFonts = (wanted) => {
    const preloads = [...files.keys()]
      .filter((name) => wanted.test(name))
      .map((name) => `<link rel="preload" href="${name}" as="font" type="font/woff2" crossorigin />`)
      .join('\n    ');
    return files.get('/index.html').body.toString('utf8').replace('<!--seo-head-->', () => `${preloads}\n    <!--seo-head-->`);
  };
  const template = withFonts(/^\/assets\/playfair-display-latin-(700|900)-normal-.*\.woff2$/);
  // /flightline has its own faces (src/utils/skins.js)
  const flightlineTemplate = withFonts(/^\/assets\/(barlow-condensed-latin-800|b612-latin-400)-normal-.*\.woff2$/);

  const compress = (encoding, body, quality) =>
    encoding === 'br'
      ? brotli(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: quality, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
      : gzip(body);

  const send = async (req, res, status, body, type, extraHeaders = {}, encoded = null) => {
    const headers = { 'Content-Type': type, Vary: 'Accept-Encoding', ...SECURITY_HEADERS, ...extraHeaders };
    let payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
    const encoding = payload.length > 1024 && COMPRESSIBLE.test(type) ? pickEncoding(req.headers['accept-encoding']) : null;
    if (encoding) {
      // Static files are compressed hard once; pages are compressed quickly on every request
      if (encoded) payload = await (encoded[encoding] ??= compress(encoding, payload, 11));
      else payload = await compress(encoding, payload, 5);
      headers['Content-Encoding'] = encoding;
    }
    headers['Content-Length'] = payload.length;
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : payload);
  };

  const sendJson = (req, res, status, data, cache = 'public, max-age=60, stale-while-revalidate=600') =>
    send(req, res, status, JSON.stringify(data), JSON_TYPE, { 'Cache-Control': cache });

  const sendFile = (req, res, pathname, file) => {
    const headers = {
      'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      ETag: file.etag,
    };
    if (matchesEtag(req.headers['if-none-match'], file.etag)) {
      res.writeHead(304, { ...SECURITY_HEADERS, ...headers, Vary: 'Accept-Encoding' });
      return res.end();
    }
    return send(req, res, 200, file.body, file.type, headers, file.encoded);
  };

  const sendPage = (req, res, page, initialData = '', shell = template) => {
    const nonce = randomBytes(16).toString('base64');
    const html = shell
      .replace(/<!--seo-head-->[\s\S]*?<!--\/seo-head-->/, () => `${page.head}\n    ${initialData}`)
      .replace('<!--seo-body-->', () => page.body)
      // Marks our own inline scripts. Article text cannot contain a script tag: it is escaped in richTextConverter.
      .replace(/<script(?=>)/g, () => `<script nonce="${nonce}"`);
    return send(req, res, page.status, html, MIME['.html'], {
      'Content-Security-Policy': contentSecurityPolicy(nonce),
      ...(page.status === 503 ? TEMPORARY : { 'Cache-Control': 'no-cache' }),
    });
  };

  const isReady = (cache) => cache.ready?.() ?? true;

  // Content for the browser app. The CMS itself is only ever called from the server.
  const handleApi = async (req, res, pathname) => {
    const unavailable = () => sendJson(req, res, 503, { error: 'Content is not available right now.' }, 'no-store');
    if (pathname === '/api/about') {
      const about = await getAbout();
      return about ? sendJson(req, res, 200, about) : unavailable();
    }
    const id = pathname.match(/^\/api\/articles\/([^/]+)$/)?.[1];
    if (pathname === '/api/articles' || id) {
      const articles = await getArticles();
      if (!isReady(getArticles)) return unavailable();
      if (!id) return sendJson(req, res, 200, articles.map(liteArticle));
      const article = articles.find((a) => a.id === id);
      if (article) return sendJson(req, res, 200, article);
    }
    return sendJson(req, res, 404, { error: 'Not found.' }, 'no-store');
  };

  const feeds = {
    '/robots.txt': { type: TEXT, build: () => renderRobots() },
    '/sitemap.xml': { needsArticles: true, type: 'application/xml; charset=utf-8', build: renderSitemap },
    '/rss.xml': { needsArticles: true, type: 'application/rss+xml; charset=utf-8', build: renderRss },
    '/llms.txt': { needsArticles: true, type: TEXT, build: renderLlmsTxt },
  };

  const handle = async (req, res) => {
    if (chat && (await chat(req, res, req.url.split('?')[0]))) return undefined;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(req, res, 405, 'Method Not Allowed', TEXT, { Allow: 'GET, HEAD' });
    }

    let url;
    let pathname;
    try {
      // A leading "//" would otherwise be read as another host
      url = new URL(req.url.replace(/^\/{2,}/, '/'), SITE_URL);
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return send(req, res, 400, 'Bad Request', TEXT);
    }

    if (pathname === '/healthz') return send(req, res, 200, 'ok', TEXT, { 'Cache-Control': 'no-store' });

    // One canonical form per page: no trailing slash
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      const target = `/${url.pathname.replace(/^\/+|\/+$/g, '')}${url.search}`;
      res.writeHead(301, { ...SECURITY_HEADERS, Location: target });
      return res.end();
    }

    if (pathname.startsWith('/api/')) return handleApi(req, res, pathname);

    const feed = feeds[pathname];
    if (feed) {
      const articles = feed.needsArticles ? await getArticles() : [];
      // An empty feed would tell crawlers that every article is gone
      if (feed.needsArticles && !isReady(getArticles)) return send(req, res, 503, 'Temporarily unavailable', TEXT, TEMPORARY);
      return send(req, res, 200, feed.build(articles), feed.type, { 'Cache-Control': 'public, max-age=900' });
    }

    if (path.extname(pathname)) {
      const file = pathname === '/index.html' ? null : files.get(pathname);
      return file ? sendFile(req, res, pathname, file) : send(req, res, 404, 'Not Found', TEXT);
    }

    const articles = await getArticles();
    // With no content loaded yet, search engines must not hear that an article is gone or the list is empty
    const showsArticles = pathname === '/' || pathname === '/articles' || pathname.startsWith('/article/');
    if (showsArticles && !isReady(getArticles)) return sendPage(req, res, renderUnavailable(pathname));
    const about = pathname === '/about' ? await getAbout() : null;
    const page = renderPage({ path: pathname, searchParams: url.searchParams, articles, about });
    return sendPage(req, res, page, initialDataScript(articles, pathname, about), pathname === '/flightline' ? flightlineTemplate : template);
  };

  return (req, res) =>
    handle(req, res).catch((err) => {
      console.error(err);
      if (res.headersSent) return res.destroy();
      return send(req, res, 500, 'Internal Server Error', TEXT).catch(() => res.destroy());
    });
};
