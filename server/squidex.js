/**
 * Squidex access for the production server. The client secret is read here and only here: the browser
 * gets finished content from /api/articles and /api/about, never a CMS token.
 */

import { SQUIDEX_APP_NAME, SQUIDEX_URL } from '../src/services/squidexClient.js';

const PAGE_SIZE = 200; // Squidex's default maximum per request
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

  const request = async (path, options) => {
    const response = await fetchImpl(`${url}${path}`, { ...options, signal: AbortSignal.timeout(timeoutMs) });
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

  const getContent = async (path) => {
    const send = async () => request(path, { headers: { Authorization: `Bearer ${await getToken()}` } });
    try {
      return await send();
    } catch (err) {
      if (err.status !== 401) throw err;
      token = { value: null, expires: 0 }; // revoked early, for example after a CMS restart
      return send();
    }
  };

  /** Every published item of a schema, across pages. */
  const fetchItems = async (schema) => {
    if (!clientId || !clientSecret) throw new Error('Squidex credentials are not set');
    const items = [];
    for (;;) {
      const data = await getContent(`/api/content/${SQUIDEX_APP_NAME}/${schema}?$top=${PAGE_SIZE}&$skip=${items.length}`);
      items.push(...(data.items || []));
      if (!data.items?.length || items.length >= (data.total ?? 0)) return items;
    }
  };

  return {
    fetchItems,
    fetchArticles: () => fetchItems('blog'),
    // All or nothing: a page with half of someone's history missing is worse than the last good copy
    fetchAbout: async () => Object.fromEntries(await Promise.all(ABOUT_SCHEMAS.map(async (s) => [s, await fetchItems(s)]))),
  };
};
