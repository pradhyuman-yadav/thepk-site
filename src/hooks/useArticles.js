import { useState, useEffect } from 'react';
import { fetchJson } from '../utils/api';

// The production server inlines the article list (bodies omitted except the article being viewed) as
// window.__INITIAL_ARTICLES__ on pages that show articles, so they render without a request. Other
// pages load the same list from /api/articles, once, and every page shares it.
let list = null;
let inflight = null;
let initialised = false;
const bodies = new Map(); // id -> full article

const ensureInitial = () => {
  if (initialised) return;
  initialised = true;
  if (typeof window === 'undefined' || !Array.isArray(window.__INITIAL_ARTICLES__)) return;
  list = window.__INITIAL_ARTICLES__;
  for (const article of list) if (article.content) bodies.set(article.id, article);
};

const loadList = () => {
  inflight ??= fetchJson('/api/articles')
    .then((articles) => {
      list = articles;
      return list;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
};

const bodyRequests = new Map(); // id -> request in flight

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
          return article;
        })
        .finally(() => bodyRequests.delete(id))
    );
  }
  return bodyRequests.get(id);
};

/** Test helper: forget cached articles so each test starts from a clean state. */
export const resetArticlesCache = () => {
  list = null;
  inflight = null;
  initialised = false;
  bodies.clear();
  bodyRequests.clear();
};

/**
 * Categorized articles without bodies, newest first.
 * @returns {{articles: Array, loading: Boolean, error: String|null}}
 */
export const useArticles = () => {
  const [state, setState] = useState(() => {
    ensureInitial();
    return { articles: list || [], loading: !list, error: null };
  });

  useEffect(() => {
    if (!state.loading) return undefined;
    let active = true;
    loadList()
      .then((articles) => active && setState({ articles, loading: false, error: null }))
      .catch((err) => active && setState({ articles: [], loading: false, error: err.message }));
    return () => {
      active = false;
    };
  }, [state.loading]);

  return state;
};

/**
 * One full article.
 * @returns {{article: Object|null, loading: Boolean, missing: Boolean, error: String|null}}
 */
export const useArticle = (id) => {
  ensureInitial();
  const [result, setResult] = useState({ id: null });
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
  }, [id]);

  if (cached) return { article: cached, loading: false, missing: false, error: null };
  const done = result.id === id;
  return { article: null, loading: !done, missing: Boolean(done && result.missing), error: (done && result.error) || null };
};
