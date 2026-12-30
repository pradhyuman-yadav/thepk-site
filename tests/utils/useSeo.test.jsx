import { beforeEach, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { renderNotFound, renderPage } from '../../server/render.js';
import { useSeo } from '../../src/hooks/useSeo.js';
import { STATIC_ROUTES } from '../../src/seo/siteMeta.js';
import { processArticleList } from '../../src/utils/richTextConverter.js';
import { rawArticles } from '../fixtures/articles.js';

const articles = processArticleList(rawArticles);
const page = (path) => renderPage({ path, searchParams: new URLSearchParams(), articles });
const Seo = ({ seo }) => useSeo(seo) ?? null;
const go = (seo) => render(<Seo seo={seo} />);
const content = (selector) => document.head.querySelector(selector)?.getAttribute('content');
const land = ({ head }) => {
  document.head.innerHTML = head;
};
const toRoute = (path) => go({ ...STATIC_ROUTES[path], path });

describe('useSeo after in-app navigation', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
  });

  it('makes a page indexable again after a missing one', () => {
    land(renderNotFound('/nope'));
    go({ title: 'Page not found', description: 'x', path: '/nope' });
    expect(content('meta[name="robots"]')).toBe('noindex,follow');
    toRoute('/articles');
    expect(content('meta[name="robots"]')).toBe('index,follow,max-image-preview:large');
  });

  it('drops the image and structured data of the page that was left', () => {
    land(page('/flightline'));
    toRoute('/flightline');
    expect(document.head.querySelector('script[type="application/ld+json"]')).not.toBeNull();
    expect(content('meta[property="og:image"]')).toContain('/flightline/');
    toRoute('/articles');
    expect(document.head.querySelector('script[type="application/ld+json"]')).toBeNull();
    for (const s of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) expect(content(s)).toBe('https://thepk.in/og-image.png');
  });

  it('drops article dates, and uses an article picture without a made-up size', () => {
    land(page('/article/a-openai'));
    expect(content('meta[property="article:published_time"]')).toBeDefined();
    go({ title: 'T', description: 'd', path: '/article/b', type: 'article', image: { url: 'https://cdn.test/b.png', alt: 'T' } });
    expect(content('meta[property="article:published_time"]')).toBeUndefined();
    expect(content('meta[property="og:image"]')).toBe('https://cdn.test/b.png');
    expect(content('meta[property="og:image:width"]')).toBeUndefined();
    expect(content('meta[name="robots"]')).toMatch(/^index/);
  });

  it('keeps messages about an article out of search results', () => {
    go({ title: 'Article not found', description: 'x', path: '/article/gone' });
    expect(document.title).toBe('Article not found | Pradhyuman Yadav');
    expect(content('meta[name="robots"]')).toBe('noindex,follow');
  });

  it('ends with exactly the tags the server sends', () => {
    const tags = () =>
      [...document.head.querySelectorAll('meta')].map((m) => m.outerHTML).sort();
    land(page('/flightline'));
    toRoute('/tools');
    const client = tags();
    land(page('/tools'));
    expect(client).toEqual(tags());
  });
});
