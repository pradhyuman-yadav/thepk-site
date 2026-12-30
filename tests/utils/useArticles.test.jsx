import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { initialDataScript } from '../../server/render.js';
import { resetArticlesCache, useArticle, useArticles } from '../../src/hooks/useArticles.js';
import { relatedArticles } from '../../src/utils/categorize.js';
import { processArticleList } from '../../src/utils/richTextConverter.js';
import { failing, mockServer } from '../client/helpers.js';
import { rawArticles } from '../fixtures/articles.js';

const many = processArticleList(Array.from({ length: 80 }, (_, i) => ({ ...rawArticles[i % 8], id: `b${i}` })));
const inline = (articles, path) => {
  window.history.replaceState(null, '', path);
  window.__INITIAL_ARTICLES__ = JSON.parse(initialDataScript(articles, path).match(/__INITIAL_ARTICLES__=(.*);<\/script>/)[1]);
};
const online = () => act(async () => window.dispatchEvent(new Event('online')));

beforeEach(() => {
  resetArticlesCache();
  window.history.replaceState(null, '', '/tools');
});

describe('useArticles', () => {
  it('reaches a component that mounted before an outage ended', async () => {
    let down = true;
    const fetchMock = mockServer();
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url) => (down ? failing() : answer(url)));

    const background = renderHook(() => useArticles());
    await waitFor(() => expect(background.result.current.error).toBe('down'));
    down = false;
    const page = renderHook(() => useArticles());
    expect(page.result.current).toMatchObject({ loading: true, error: null }); // not the old failure
    await waitFor(() => expect(page.result.current.articles).toHaveLength(rawArticles.length));
    expect(background.result.current.articles).toBe(page.result.current.articles);
    expect(background.result.current.error).toBeNull();
  });

  it('recovers with retry, and when the browser is back online', async () => {
    let down = true;
    const fetchMock = mockServer();
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url) => (down ? failing() : answer(url)));
    const { result } = renderHook(() => useArticles());
    await waitFor(() => expect(result.current.error).toBe('down'));
    await act(async () => result.current.retry());
    expect(result.current.error).toBe('down');
    down = false;
    await online();
    await waitFor(() => expect(result.current.total).toBe(rawArticles.length));
    const calls = fetchMock.mock.calls.length;
    await online();
    await act(async () => result.current.retry());
    expect(fetchMock).toHaveBeenCalledTimes(calls); // nothing left to recover
  });

  it('shows the inlined home list at once with counts for the whole archive', () => {
    inline(many, '/');
    const { result } = renderHook(() => useArticles());
    expect(result.current).toMatchObject({ loading: false, total: 80 });
    expect(result.current.articles).toHaveLength(60);
    expect(result.current.articles[0]).toMatchObject({ id: many[0].id, summary: many[0].summary, author: many[0].author });
    expect(result.current.articles[0].categories).toEqual(many[0].categories);
    expect(result.current.topics.find((t) => t.slug === 'openai')).toMatchObject({ label: 'OpenAI', kind: 'company', count: 10 });
  });

  it('gives a page opened later the full list, without changing what is on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    inline(many, '/');
    mockServer({ raw: Array.from({ length: 80 }, (_, i) => ({ ...rawArticles[i % 8], id: `b${i}` })) });
    const background = renderHook(() => useArticles());
    const first = background.result.current.articles;
    await act(async () => vi.advanceTimersByTimeAsync(1600)); // loads the rest in the background
    window.history.replaceState(null, '', '/articles');
    const page = renderHook(() => useArticles());
    expect(page.result.current.articles).toHaveLength(80);
    expect(background.result.current.articles).toBe(first);
    vi.useRealTimers();
  });

  it('never passes the short list off as the full one', () => {
    inline(many, '/');
    mockServer({ routes: { '/api/articles': () => new Promise(() => {}) } });
    window.history.replaceState(null, '', '/articles');
    const { result } = renderHook(() => useArticles());
    expect(result.current).toMatchObject({ loading: true, articles: [] });
  });

  it('has the same related articles from an inlined page as from the full list', () => {
    inline(many, '/article/b79');
    const { result } = renderHook(() => useArticles());
    const article = many.find((a) => a.id === 'b79');
    const ids = (list) => relatedArticles(article, list).map((a) => a.id);
    expect(ids(result.current.articles)).toEqual(ids(many));
  });

  it('drops the short list when a mounted page moves to another article', async () => {
    inline(many, '/article/b79');
    mockServer();
    const { result, rerender } = renderHook(({ id }) => useArticles(id), { initialProps: { id: 'b79' } });
    expect(result.current.total).toBe(80);
    rerender({ id: 'b1' });
    await waitFor(() => expect(result.current.articles).toHaveLength(rawArticles.length));
  });
});

describe('useArticle', () => {
  it('has the inlined article without a request', () => {
    inline(many, '/article/b79');
    const fetchMock = mockServer();
    const { result } = renderHook(() => useArticle('b79'));
    expect(result.current.article.content).toContain('<p>');
    expect(result.current.article.categories[0]).toHaveProperty('label');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('recovers when back online or on retry, but does not ask again for a missing article', async () => {
    let down = true;
    const fetchMock = mockServer();
    const answer = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url) => (down ? Promise.reject(new TypeError('offline')) : answer(url)));
    const { result } = renderHook(() => useArticle('a-openai'));
    await waitFor(() => expect(result.current.error).toBe('offline'));
    await act(async () => result.current.retry());
    expect(result.current.error).toBe('offline');
    down = false;
    await online();
    await waitFor(() => expect(result.current.article?.id).toBe('a-openai'));

    const missing = renderHook(() => useArticle('gone'));
    await waitFor(() => expect(missing.result.current.missing).toBe(true));
    const calls = fetchMock.mock.calls.length;
    await online();
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });
});
