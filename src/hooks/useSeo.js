import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { STATIC_ROUTES, metaTags, pageTitle, canonicalUrl } from '../seo/siteMeta';

const setMeta = (attr, key, value) => {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (value === undefined) return el?.remove(); // for example the size of an image we do not know
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  return el.setAttribute('content', value);
};

const setCanonical = (href) => {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
};

// The server describes the page it sent in JSON-LD and article:* tags. They are wrong on any other page.
const dropOldPageData = (path) => {
  const data = document.head.querySelector('script[type="application/ld+json"]');
  if (!data || data.dataset.path === path) return;
  data.remove();
  document.head.querySelectorAll('meta[property^="article:"]').forEach((el) => el.remove());
};

// Pages the site knows, and articles, may be indexed. "Page not found" and messages about an article may not.
const isKnownPage = ({ path, type }) => Object.hasOwn(STATIC_ROUTES, path) || type === 'article';

/**
 * Keep the document title, canonical and meta tags in sync after client-side navigation.
 * The server writes the same tags into the first HTML response (server/render.js).
 * @param {{title?: String, description?: String, path: String, search?: String, type?: String, image?: {url: String, width?: Number, height?: Number, alt?: String}, noindex?: Boolean}} seo
 *   Pass null to skip. `image` defaults to the site's share image, `noindex` to true for addresses that are not a page.
 */
export const useSeo = (seo) => {
  const key = seo ? JSON.stringify(seo) : '';

  useEffect(() => {
    if (!key) return;
    const page = JSON.parse(key);

    dropOldPageData(page.path);
    document.title = pageTitle(page.title);
    setCanonical(canonicalUrl(page.path, page.search));
    for (const [attr, name, content] of metaTags({ noindex: !isKnownPage(page), ...page })) setMeta(attr, name, content);
  }, [key]);
};

/**
 * Applies STATIC_ROUTES meta on navigation. Render it before <Routes> so page-level useSeo calls run after it.
 */
export const RouteSeo = () => {
  const { pathname } = useLocation();
  const route = STATIC_ROUTES[pathname];
  useSeo(route ? { ...route, path: pathname } : null);
  return null;
};
