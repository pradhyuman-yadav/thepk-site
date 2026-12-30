import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from './contexts/ThemeContext';
import Layout from './components/Layout';
import PageErrorBoundary from './components/PageErrorBoundary';
import { ROUTES, preloadPage, preloadRoute } from './routes';
import { NAV_LINKS } from './seo/siteMeta';
import { RouteSeo } from './hooks/useSeo';
import { WIPE_MS, wipeElement, watchForNewContent } from './utils/wordWipe';
import { applySkin } from './utils/skins';
import './styles/App.css';
import './styles/tools.css';

const routeKey = (location) => location.pathname + location.search;


const SLOW_MS = 300; // a page whose code takes longer than this shows its loading state meanwhile

const safeDecode = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

const scrollToHash = (hash) => {
  if (hash) document.getElementById(safeDecode(hash.slice(1)))?.scrollIntoView();
};

const FOCUS_FOR_MS = 15_000; // content can take this long on a bad connection

/**
 * Move keyboard and screen reader users to the new page's heading. Content that arrives later can bring
 * the real heading, so this keeps going until then, or until the visitor does something themselves.
 * @returns {Function} stop
 */
const followHeading = (root) => {
  const before = document.activeElement; // usually the link that was used
  let ours = null; // the heading we focused last
  let timer = null;
  const focusNow = () => {
    const now = document.activeElement;
    if (now !== document.body && now !== before && now !== ours) return stop();
    const heading = root.querySelector('h1');
    if (!heading || heading === now) return undefined;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    ours = heading;
    return undefined;
  };
  // New content is hidden while its words wipe in, and hidden headings cannot take focus
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(focusNow, WIPE_MS + 40);
  };
  const observer = new MutationObserver(soon);
  const limit = setTimeout(() => stop(), FOCUS_FOR_MS);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    clearTimeout(limit);
    for (const type of ['keydown', 'pointerdown']) document.removeEventListener(type, stop, true);
  }
  observer.observe(root, { childList: true, subtree: true });
  for (const type of ['keydown', 'pointerdown']) document.addEventListener(type, stop, true);
  soon();
  return stop;
};

// The new page replaces the old one as soon as its code is here, and its words wipe in. Later
// content (loaded data, show more, new messages) wipes in as it appears.
function AnimatedRoutes() {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const rootRef = useRef(null);
  const firstRender = useRef(true);

  useEffect(() => {
    if (location === displayLocation) return undefined;
    if (routeKey(location) === routeKey(displayLocation)) {
      scrollToHash(location.hash);
      return undefined;
    }
    let cancelled = false;
    // Usually loaded already (see preloadOnIntent), so this resolves straight away
    const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS));
    Promise.race([preloadRoute(location.pathname), slow]).then(() => {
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
    scrollToHash(displayLocation.hash);
    // On a first visit the server's text is already on screen: hiding it to animate it back in
    // would only make the site look slow
    let stopFollowing = () => {};
    if (firstRender.current) firstRender.current = false;
    else {
      stopFollowing = followHeading(root);
      wipeElement(root);
    }
    return () => {
      stopFollowing();
      stopWatching();
    };
  }, [displayLocation]);

  return (
    <div ref={rootRef} className="route-root">
      <RouteSeo location={displayLocation} />
      <PageErrorBoundary key={routeKey(displayLocation)}>
        <Routes location={displayLocation}>
          {ROUTES.map((route) => (
            <Route key={route.path} path={route.path} element={<route.Page />} />
          ))}
        </Routes>
      </PageErrorBoundary>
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
        <Layout>
          <AnimatedRoutes />
        </Layout>
      </Router>
    </ThemeProvider>
  );
}

export default App;
