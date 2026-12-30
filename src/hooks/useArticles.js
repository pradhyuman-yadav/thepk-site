import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { fetchJson } from '../utils/api';
import { countCategories, getCategory } from '../utils/categorize';

// One article list for the whole app. The production server inlines what the first page shows as
// window.__INITIAL_ARTICLES__ (see initialDataScript in server/render.js): the full list on /articles, a
// short one on / and /article/x. Everything else comes from /api/articles, once, and reaches every user
// of useArticles, however long ago it mounted.
const EMPTY = { articles: [], total: 0, topics: [], loading: true, error: null };
const PREFETCH_MS = 1500; // the first page has settled by then
let store = EMPTY;
let short = null; // the inlined short list, and the path it was made for
let inflight = null;
let initialised = false;
const listeners = new Set();
const bodies = new Map(); // id -> full article
const bodyRequests = new Map(); // id -> request in flight

const setStore = (next) => {
  store = next;
  listeners.forEach((notify) => notify());
};
const subscribe = (notify) => {
  listeners.add(notify);
  return () => listeners.delete(notify);
};
const getStore = () => store;

const listState = (articles) => ({ articles, total: articles.length, topics: countCategories(articles), loading: false, error: null });

// Inlined categories are slugs, except in an article sent whole
const unpack = (article) => ({ ...article, categories: article.categories.map((c) => (typeof c === 'string' ? getCategory(c) : c)) });

const ensureInitial = () => {
  if (initialised) return;
  initialised = true;
  const inlined = typeof window === 'undefined' ? null : window.__INITIAL_ARTICLES__;
  if (Array.isArray(inlined)) {
    store = listState(inlined.map(unpack));
  } else if (inlined) {
    short = {
      path: inlined.path,
      state: {
        articles: inlined.articles.map(unpack),
        total: inlined.total,
        topics: inlined.topics.map(([slug, count]) => ({ ...getCategory(slug), count })),
        loading: false,
        error: null,
      },
    };
  }
  for (const article of (short?.state ?? store).articles) if (article.content) bodies.set(article.id, article);
};

/** Load the full list unless it is here already. Never rejects: a failure is part of the shared state. */
const loadList = () => {
  if (store.articles.length) return Promise.resolve();
  if (!inflight) {
    if (store.error) setStore(EMPTY);
    inflight = fetchJson('/api/articles')
      .then((articles) => setStore(listState(articles)))
      .catch((err) => setStore({ ...EMPTY, loading: false, error: err.message }))
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

/** Load one full article, sharing a request that is already on its way. */
export const loadArticle = (id) => {
  ensureInitial();
  if (bodies.has(id)) return Promise.resolve(bodies.get(id));
  if (!bodyRequests.has(id)) {
    bodyRequests.set(
      id,
      fetchJson(`/api/articles/${encodeURIComponent(id)}`)
        .then((article) => {
          bodies.set(id, article);
          if (store.error) loadList(); // the server is back, so the list can be had too
          return article;
        })
        .finally(() => bodyRequests.delete(id))
    );
  }
  return bodyRequests.get(id);
};

/** Test helper: forget cached articles so each test starts from a clean state. */
export const resetArticlesCache = () => {
  store = EMPTY;
  short = null;
  inflight = null;
  initialised = false;
  bodies.clear();
  bodyRequests.clear();
};

const useOnline = (callback) => {
  useEffect(() => {
    window.addEventListener('online', callback);
    return () => window.removeEventListener('online', callback);
  }, [callback]);
};
const retryList = () => {
  loadList();
};
const retryListAfterError = () => {
  if (store.error) loadList();
};

/**
 * Categorized articles without bodies, newest first.
 *
 * On a direct visit to / or an article, `articles` holds only the newest headlines plus what that page shows.
 * Use `total` and `topics` for counts: they always cover the whole archive. A component keeps its short list
 * while it stays mounted, so nothing on the page is drawn twice; components mounted later get the full list.
 * @param {String} [page] - For a component that stays mounted while its page changes: something that changes
 *   with the page, such as the article id. The short list is dropped when it does.
 * @returns {{articles: Array, total: Number, topics: Array<{slug: String, label: String, kind: String, count: Number}>, loading: Boolean, error: String|null, retry: Function}}
 */
export const useArticles = (page = '') => {
  const [first] = useState(() => {
    ensureInitial();
    const useShort = short && !store.articles.length && short.path === window.location.pathname;
    return { page, short: useShort ? short.state : null };
  });
  const shared = useSyncExternalStore(subscribe, getStore);
  const own = first.short && first.page === page ? first.short : null;
  const [asked, setAsked] = useState(false);

  useEffect(() => {
    // With enough to show, the full list can wait until the page has settled
    const timer = own ? setTimeout(loadList, PREFETCH_MS) : null;
    if (!own) loadList();
    setAsked(true);
    return () => clearTimeout(timer);
  }, [own]);
  useOnline(retryListAfterError);

  // An old failure is not this page's news: it is being tried again
  const state = own ?? (shared.error && !asked ? EMPTY : shared);
  return { ...state, retry: retryList };
};

/**
 * One full article.
 * @returns {{article: Object|null, loading: Boolean, missing: Boolean, error: String|null, retry: Function}}
 */
export const useArticle = (id) => {
  ensureInitial();
  const [result, setResult] = useState({ id: null });
  const [attempt, setAttempt] = useState(0);
  const cached = bodies.get(id);

  useEffect(() => {
    if (bodies.has(id)) return undefined;
    let active = true;
    loadArticle(id)
      .then(() => active && setResult({ id }))
      .catch((err) => active && setResult({ id, missing: err.status === 404, error: err.status === 404 ? null : err.message }));
    return () => {
      active = false;
    };
  }, [id, attempt]);

  const retry = useCallback(() => {
    setResult({ id: null });
    setAttempt((n) => n + 1);
  }, []);
  const failed = Boolean(result.id === id && result.error);
  const retryAfterError = useCallback(() => {
    if (failed) retry();
  }, [failed, retry]);
  useOnline(retryAfterError);

  if (cached) return { article: cached, loading: false, missing: false, error: null, retry };
  const done = result.id === id;
  return { article: null, loading: !done, missing: Boolean(done && result.missing), error: (done && result.error) || null, retry };
};
