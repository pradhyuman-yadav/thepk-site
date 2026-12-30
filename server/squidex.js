/**
 * Squidex access for the production server. The client secret is read here and only here: the browser
 * gets finished content from /api/articles and /api/about, never a CMS token.
 */

import { SQUIDEX_APP_NAME, SQUIDEX_URL } from '../src/services/squidexClient.js';

const PAGE_SIZE = 200; // Squidex's default maximum per request
const MAX_PAGES = 50; // far more than the site has; stops a CMS that never says it is done
const ABOUT_SCHEMAS = ['about', 'education', 'workexperience', 'projects', 'skills'];

export const createSquidex = ({
  url = SQUIDEX_URL,
  clientId,
  clientSecret,
  timeoutMs = 8000,
  fetchImpl = fetch,
  now = Date.now,
} = {}) => {
  let token = { value: null, expires: 0 };
  let pending = null;

  const request = async (path, { signal, ...options }) => {
    const limit = AbortSignal.timeout(timeoutMs);
    const response = await fetchImpl(`${url}${path}`, { ...options, signal: signal ? AbortSignal.any([signal, limit]) : limit });
    if (!response.ok) {
      const error = new Error(`Squidex ${path.split('?')[0]} returned ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  };

  const getToken = () => {
    if (token.value && now() < token.expires) return Promise.resolve(token.value);
    pending ??= request('/identity-server/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: 'squidex-api',
      }),
    })
      .then((data) => {
        token = { value: data.access_token, expires: now() + (data.expires_in - 60) * 1000 };
        return token.value;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };

  const getContent = async (path, signal) => {
    const send = async () => request(path, { signal, headers: { Authorization: `Bearer ${await getToken()}` } });
    try {
      return await send();
    } catch (err) {
      if (err.status !== 401) throw err;
      token = { value: null, expires: 0 }; // revoked early, for example after a CMS restart
      return send();
    }
  };

  /** Every published item of a schema, across pages. Ends even if the CMS repeats pages or miscounts. */
  const fetchItems = async (schema, { signal } = {}) => {
    if (!clientId || !clientSecret) throw new Error('Squidex credentials are not set');
    const items = new Map();
    let skip = 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      signal?.throwIfAborted();
      const data = await getContent(`/api/content/${SQUIDEX_APP_NAME}/${schema}?$top=${PAGE_SIZE}&$skip=${skip}`, signal);
      const batch = data.items || [];
      const before = items.size;
      for (const [i, item] of batch.entries()) items.set(item?.id ?? `no-id-${skip + i}`, item);
      skip += batch.length;
      // An item can move to the next page while we read, so repeats are dropped; a page of only repeats is the end
      if (items.size === before || skip >= (data.total ?? 0)) return [...items.values()];
    }
    throw new Error(`Squidex ${schema} did not end after ${MAX_PAGES} pages`);
  };

  return {
    fetchItems,
    fetchArticles: (options) => fetchItems('blog', options),
    // All or nothing: a page with half of someone's history missing is worse than the last good copy
    fetchAbout: async (options) => Object.fromEntries(await Promise.all(ABOUT_SCHEMAS.map(async (s) => [s, await fetchItems(s, options)]))),
  };
};
