import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadArticle, resetArticlesCache } from '../../src/hooks/useArticles.js';
import { loadAbout, resetAboutCache } from '../../src/hooks/useAboutPage.js';
import { preloadPage } from '../../src/routes.js';

describe('preloading a page before it is opened', () => {
  let fetchMock;
  beforeEach(() => {
    resetArticlesCache();
    resetAboutCache();
    fetchMock = vi.fn(async () => Response.json({ id: 'a1', title: 'T', content: '<p>Body</p>' }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for an article once, however often it is pointed at', async () => {
    await Promise.all([preloadPage('/article/a1'), preloadPage('/article/a1')]);
    expect((await loadArticle('a1')).content).toBe('<p>Body</p>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks for the About data once', async () => {
    await preloadPage('/about');
    await loadAbout();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never fails when the content cannot be loaded, and tries again later', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(preloadPage('/article/a1')).resolves.toBeUndefined();
    await new Promise((r) => setTimeout(r, 0));
    await loadArticle('a1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
