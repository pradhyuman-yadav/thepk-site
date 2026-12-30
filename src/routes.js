import Home from './pages/Home';
import Articles from './pages/Articles';
import SingleArticle from './pages/SingleArticle';
import NotFound from './pages/NotFound';
import { lazyPage } from './utils/lazyPage';
import { loadArticle } from './hooks/useArticles';
import { loadAbout } from './hooks/useAboutPage';

/**
 * Every page. The article pages ship in the main bundle because most visits start there; the rest
 * load when needed. A new page also needs an entry in STATIC_ROUTES (src/seo/siteMeta.js).
 */
export const ROUTES = [
  { path: '/', Page: Home },
  { path: '/articles', Page: Articles },
  { path: '/article/:id', Page: SingleArticle },
  { path: '/tools', Page: lazyPage(() => import('./pages/Tools')) },
  { path: '/about', Page: lazyPage(() => import('./pages/About')) },
  { path: '/llm-chat', Page: lazyPage(() => import('./pages/LLMChat')) },
  { path: '/pipeline', Page: lazyPage(() => import('./pages/Pipeline')) },
  { path: '/dc-metro', Page: lazyPage(() => import('./pages/DCMetro')) },
  { path: '/privacy', Page: lazyPage(() => import('./pages/Privacy')) },
  { path: '/flightline', Page: lazyPage(() => import('./pages/Flightline')) },
  { path: '/tools/git-commit-generator', Page: lazyPage(() => import('./pages/tools/GitCommitGenerator')) },
  { path: '/tools/code-formatter', Page: lazyPage(() => import('./pages/tools/CodeFormatter')) },
  { path: '/tools/json-validator', Page: lazyPage(() => import('./pages/tools/JsonValidator')) },
  { path: '/tools/password-generator', Page: lazyPage(() => import('./pages/tools/PasswordGenerator')) },
  { path: '/tools/2fa-generator', Page: lazyPage(() => import('./pages/tools/TwoFAGenerator')) },
  { path: '/tools/qr-generator', Page: lazyPage(() => import('./pages/tools/QRGenerator')) },
  { path: '/tools/color-palette', Page: lazyPage(() => import('./pages/tools/ColorPaletteGenerator')) },
  { path: '/tools/api-tester', Page: lazyPage(() => import('./pages/tools/APITester')) },
  { path: '/tools/regex-builder', Page: lazyPage(() => import('./pages/tools/RegexBuilder')) },
  { path: '/tools/base64-converter', Page: lazyPage(() => import('./pages/tools/Base64Converter')) },
  { path: '*', Page: NotFound },
];

const byPath = new Map(ROUTES.map((r) => [r.path, r.Page]));

/** Load a page's code ahead of time. Never rejects: the page itself reports a failed load. */
export const preloadRoute = (pathname) => Promise.resolve(byPath.get(pathname)?.preload?.()).catch(() => {});

/** Load a page's code and its content ahead of time, when a visitor is about to open it. */
export const preloadPage = (pathname) => {
  const article = pathname.match(/^\/article\/([^/]+)$/);
  if (article) loadArticle(decodeURIComponent(article[1])).catch(() => {});
  if (pathname === '/about') loadAbout().catch(() => {});
  return preloadRoute(pathname);
};
