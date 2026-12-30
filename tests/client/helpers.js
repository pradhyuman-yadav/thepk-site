import { vi } from 'vitest';
import { liteArticle } from '../../server/render.js';
import { processArticleList } from '../../src/utils/richTextConverter.js';
import { rawArticles } from '../fixtures/articles.js';

/**
 * Stands in for this site's own server.
 * @param {{ raw?: Array, routes?: Object<string, () => (Response|Promise<Response>)> }} options
 */
export const mockServer = ({ raw = rawArticles, routes = {} } = {}) => {
  const articles = processArticleList(raw);
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (routes[url]) return routes[url]();
    if (url === '/api/articles') return Response.json(articles.map(liteArticle));
    const id = String(url).match(/^\/api\/articles\/(.+)$/)?.[1];
    const article = articles.find((a) => a.id === id);
    return article ? Response.json(article) : Response.json({ error: 'Not found.' }, { status: 404 });
  });
};
export const never = () => new Promise(() => {});
export const failing = () => Response.json({ error: 'down' }, { status: 503 });
