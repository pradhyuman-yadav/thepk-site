import { useState, useEffect } from 'react';
import { fetchJson } from '../utils/api';

let cached = null;
let inflight = null;

/** Load the About data once, sharing a request that is already on its way. */
export const loadAbout = () => {
  if (cached) return Promise.resolve(cached);
  inflight ??= fetchJson('/api/about')
    .then((data) => {
      cached = data;
      return data;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
};

/** Test helper: forget the loaded About data. */
export const resetAboutCache = () => {
  cached = null;
  inflight = null;
};

/**
 * About page data from the CMS, through this site's server. A direct visit gets it inlined as
 * window.__INITIAL_ABOUT__. If it cannot be loaded, `data` stays null: never show made-up details here.
 * @returns {{data: Object|null, loading: Boolean, error: String|null, retry: Function}}
 */
export const useAboutPage = () => {
  const [state, setState] = useState(() => {
    cached ??= window.__INITIAL_ABOUT__ || null;
    return { data: cached, loading: !cached, error: null };
  });

  useEffect(() => {
    if (!state.loading) return undefined;
    let active = true;
    loadAbout()
      .then((data) => active && setState({ data, loading: false, error: null }))
      .catch((err) => active && setState({ data: null, loading: false, error: err.message }));
    return () => {
      active = false;
    };
  }, [state.loading]);

  const retry = () => setState({ data: null, loading: true, error: null });
  return { ...state, retry };
};

export default useAboutPage;
