/**
 * Production server: serves the Vite build from dist/, writes per-page SEO tags and crawler-readable
 * content into every HTML response, and is the only thing that talks to the CMS and the LLM backend.
 * Uses only Node built-ins. Request handling lives in app.js.
 *
 *   npm run build && npm start
 */

import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAboutData } from '../src/services/cmsService.js';
import { processArticleList } from '../src/utils/richTextConverter.js';
import { createApp } from './app.js';
import { createCache } from './cache.js';
import { createChatProxy } from './chat.js';
import { createSquidex } from './squidex.js';

const PORT = Number(process.env.PORT) || 3001;
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

// Secrets come from NAME, or from the file named in NAME_FILE (a mounted secret). Never from the repository.
const readSecret = (name) => {
  if (process.env[name]) return process.env[name];
  const file = process.env[`${name}_FILE`];
  if (!file) return '';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch (err) {
    console.error(`Could not read ${name}_FILE:`, err.message);
    return '';
  }
};

const squidex = createSquidex({
  clientId: process.env.SQUIDEX_CLIENT_ID || 'platform:platform-cms',
  clientSecret: readSecret('SQUIDEX_CLIENT_SECRET'),
});
const getArticles = createCache(async (signal) => processArticleList(await squidex.fetchArticles({ signal })), { empty: [], name: 'articles' });
const getAbout = createCache(async (signal) => buildAboutData(await squidex.fetchAbout({ signal })), { empty: null, name: 'about page' });

const handler = await createApp({
  distDir: DIST,
  getArticles,
  getAbout,
  chat: createChatProxy({ apiUrl: process.env.LLM_API_URL, apiKey: readSecret('LLM_API_KEY') }),
});

const server = http.createServer(handler);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Serving dist/ on http://0.0.0.0:${PORT}`);
  // Warm the caches
  getArticles();
  getAbout();
});

// Finish open requests on deploy instead of cutting them off. Most chat replies take under half a minute;
// waiting longer would keep the site down. stop_grace_period in docker-compose.yml must be longer than this.
const DRAIN_MS = 30_000;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), DRAIN_MS).unref();
  });
}
