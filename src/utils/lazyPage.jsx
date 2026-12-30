import { useEffect, useState } from 'react';
import LoadingSpinner from '../components/LoadingSpinner';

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
        () => active && setState('failed')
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
