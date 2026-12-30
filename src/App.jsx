import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import Layout from './components/Layout';
import { ROUTES, preloadPage, preloadRoute } from './routes';
import { NAV_LINKS } from './seo/siteMeta';
import { RouteSeo } from './hooks/useSeo';
import { wipeElement, watchForNewContent } from './utils/wordWipe';
import { applySkin } from './utils/skins';
import './styles/App.css';
import './styles/tools.css';

const routeKey = (location) => location.pathname + location.search;


// The new page replaces the old one as soon as its code is here, and its words wipe in. Later
// content (loaded data, show more, new messages) wipes in as it appears.
function AnimatedRoutes() {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const rootRef = useRef(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (routeKey(location) === routeKey(displayLocation)) return undefined;
    let cancelled = false;
    // Usually loaded already (see preloadOnIntent), so this resolves straight away
    preloadRoute(location.pathname).then(() => {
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
    applySkin(displayLocation.pathname);
    // Lets the background fill drop the old page's layout and re-measure straight away
    window.dispatchEvent(new Event('pagechange'));
    const stopWatching = watchForNewContent(root);
    // On a first visit the server's text is already on screen: hiding it to animate it back in
    // would only make the site look slow
    if (firstRender.current) firstRender.current = false;
    else wipeElement(root);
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
  if (link) preloadPage(new URL(link.href).pathname);
};

// Once the first page has settled, fetch the code of the pages in the main menu
const preloadMenu = () => NAV_LINKS.forEach((link) => preloadRoute(link.path));

function App() {
  useEffect(() => {
    const events = ['pointerover', 'focusin', 'touchstart'];
    for (const name of events) document.addEventListener(name, preloadOnIntent, { passive: true });
    const menuTimer = setTimeout(preloadMenu, 1500);
    return () => {
      clearTimeout(menuTimer);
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
