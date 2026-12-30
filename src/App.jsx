import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import Layout from './components/Layout';
import { ROUTES, preloadRoute } from './routes';
import { RouteSeo } from './hooks/useSeo';
import { wipeElement, watchForNewContent } from './utils/wordWipe';
import { applySkin } from './utils/skins';
import './styles/App.css';

const routeKey = (location) => location.pathname + location.search;


// Old page wipes out word by word, then the new page wipes in. Later content (loaded data,
// show more, new messages) wipes in as it appears.
function AnimatedRoutes() {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const rootRef = useRef(null);

  useEffect(() => {
    if (routeKey(location) === routeKey(displayLocation)) return undefined;
    let cancelled = false;
    // The background type wipes out together with the page
    window.dispatchEvent(new Event('pageexit'));
    // Fetch the next page's code while the old page leaves
    Promise.all([wipeElement(rootRef.current, 'out'), preloadRoute(location.pathname)]).then(() => {
      if (cancelled) return;
      window.scrollTo(0, 0);
      setDisplayLocation(location);
    });
    return () => {
      cancelled = true;
    };
  }, [location, displayLocation]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    root.style.visibility = '';
    // Swap the palette while the page is blank: the old page wiped out in its colours, the new one wipes in with its own
    applySkin(displayLocation.pathname);
    // Lets the background fill drop the old page's layout and re-measure straight away
    window.dispatchEvent(new Event('pagechange'));
    const stopWatching = watchForNewContent(root);
    wipeElement(root, 'in');
    return stopWatching;
  }, [displayLocation]);

  return (
    <div ref={rootRef} className="route-root">
      <Routes location={displayLocation}>
        {ROUTES.map((route) => (
          <Route key={route.path} path={route.path} element={<route.Page />} />
        ))}
      </Routes>
    </div>
  );
}

// Start loading a page's code as soon as the visitor points at, focuses or touches its link
const preloadOnIntent = (event) => {
  const link = event.target.closest?.('a[href^="/"]');
  if (link) preloadRoute(new URL(link.href).pathname);
};

function App() {
  useEffect(() => {
    const events = ['pointerover', 'focusin', 'touchstart'];
    for (const name of events) document.addEventListener(name, preloadOnIntent, { passive: true });
    return () => {
      for (const name of events) document.removeEventListener(name, preloadOnIntent);
    };
  }, []);

  return (
    <ThemeProvider>
      <Router>
        <RouteSeo />
        <Layout>
          <AnimatedRoutes />
        </Layout>
      </Router>
    </ThemeProvider>
  );
}

export default App;
