import { useEffect, useState } from 'react';
import LoadingSpinner from '../components/LoadingSpinner';

// After a deploy an open tab asks for files that no longer exist; one reload fetches the new ones.
// Returns false if that was already tried in the last minute, so it can never loop.
const RELOAD_KEY = 'pageCodeReload';
const reloadOnce = () => {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOAD_KEY)) < 60_000 || navigator.onLine === false) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

/**
 * A page whose code loads on demand. Unlike React.lazy it renders straight away once loaded, so a page
 * that was preloaded (see preloadRoute in src/routes.js) appears without a loading flash.
 * @param {() => Promise<{default: React.ComponentType}>} load
 */
export const lazyPage = (load) => {
  let Loaded = null;
  let pending = null;
  const preload = () => {
    pending ??= load().then(
      (module) => {
        Loaded = module.default;
      },
      (err) => {
        pending = null; // allow another try
        throw err;
      }
    );
    return pending;
  };

  const LazyPage = () => {
    const [state, setState] = useState(Loaded ? 'ready' : 'loading');
    useEffect(() => {
      if (Loaded) return undefined;
      let active = true;
      preload().then(
        () => active && setState('ready'),
        () => active && !reloadOnce() && setState('failed')
      );
      return () => {
        active = false;
      };
    }, []);

    if (Loaded) return <Loaded />;
    if (state === 'failed') {
      return (
        <p className="state-msg" role="alert">
          This page could not be loaded.{' '}
          <button type="button" className="text-button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </p>
      );
    }
    return <LoadingSpinner />;
  };
  LazyPage.preload = preload;
  return LazyPage;
};
