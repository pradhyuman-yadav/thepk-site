// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  renderPage,
  renderNotFound,
  renderRobots,
  renderSitemap,
  renderRss,
  renderLlmsTxt,
  initialDataScript,
  HOME_HEADLINE,
} from '../../server/render.js';
import { processArticleList } from '../../src/utils/richTextConverter.js';
import { relatedArticles } from '../../src/utils/categorize.js';
import { SHARE_IMAGE, STATIC_ROUTES } from '../../src/seo/siteMeta.js';
import { rawArticles } from '../fixtures/articles.js';

const articles = processArticleList(rawArticles);
const page = (path, search = '') => renderPage({ path, searchParams: new URLSearchParams(search), articles });
const jsonLd = (head) =>
  [...head.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const types = (head) => jsonLd(head).flatMap((d) => d['@graph'].map((g) => g['@type']));
const canonical = (head) => head.match(/<link rel="canonical" href="([^"]+)"/)[1];
const title = (head) => head.match(/<title>([^<]*)<\/title>/)[1];

describe('renderPage', () => {
  it('renders the home page with crawlable article links', () => {
    const p = page('/');
    expect(p.status).toBe(200);
    expect(title(p.head)).toBe('Pradhyuman Yadav: AI/Software Engineer');
    expect(canonical(p.head)).toBe('https://thepk.in/');
    expect(types(p.head)).toEqual(['WebSite', 'Person', 'ProfilePage']);
    expect(p.body).toContain(`<h1>${HOME_HEADLINE}</h1>`);
    expect(p.body).toContain('href="/article/a-openai"');
    expect(p.body).toContain('href="/articles?topic=openai"');
  });

  it('renders an article with BlogPosting and breadcrumbs', () => {
    const p = page('/article/a-anthropic');
    expect(p.status).toBe(200);
    expect(title(p.head)).toBe('Anthropic is operating a lab that conducts biology experiments | Pradhyuman Yadav');
    expect(canonical(p.head)).toBe('https://thepk.in/article/a-anthropic');
    expect(p.head).toContain('<meta property="og:type" content="article" />');
    const graph = jsonLd(p.head)[0]['@graph'];
    const post = graph.find((g) => g['@type'] === 'BlogPosting');
    expect(post).toMatchObject({ headline: 'Anthropic is operating a lab that conducts biology experiments', author: { '@id': 'https://thepk.in/#person' } });
    expect(post.keywords).toContain('Anthropic');
    expect(graph.find((g) => g['@type'] === 'BreadcrumbList').itemListElement[0].name).toBe('Home');
    expect(p.body).toContain('<p>Anthropic operates a wet lab.</p>');
    const description = p.head.match(/name="description" content="([^"]*)"/)[1];
    expect(description.length).toBeLessThanOrEqual(160);
  });

  it('returns 404 with noindex for missing articles and unknown paths', () => {
    for (const p of [page('/article/nope'), page('/no-such-page')]) {
      expect(p.status).toBe(404);
      expect(p.head).toContain('noindex,follow');
    }
  });

  it('filters the index by topic and canonicalises unknown topics', () => {
    const openai = page('/articles', 'topic=openai');
    expect(canonical(openai.head)).toBe('https://thepk.in/articles?topic=openai');
    expect(title(openai.head)).toBe('OpenAI AI News | Pradhyuman Yadav');
    expect(openai.body).toContain('a-openai');
    expect(openai.body).not.toContain('href="/article/a-nvidia"');

    const unknown = page('/articles', 'topic=bogus');
    expect(canonical(unknown.head)).toBe('https://thepk.in/articles');
    expect(unknown.body).toContain(`<h2>${articles.length} articles</h2>`);
  });

  it('describes tool pages as web applications', () => {
    const p = page('/tools/regex-builder');
    expect(types(p.head)).toContain('WebApplication');
    expect(title(p.head)).toBe(`${STATIC_ROUTES['/tools/regex-builder'].title} | Pradhyuman Yadav`);
  });

  it('renders every static route with status 200', () => {
    for (const path of Object.keys(STATIC_ROUTES)) expect(page(path).status, path).toBe(200);
  });

  it('escapes HTML in titles and keeps JSON-LD from closing the script tag', () => {
    const evil = processArticleList([
      { ...rawArticles[0], id: 'evil', data: { ...rawArticles[0].data, title: { iv: '</script><script>alert(1)</script>' } } },
    ]);
    const p = renderPage({ path: '/article/evil', searchParams: new URLSearchParams(), articles: evil });
    expect(p.head).not.toContain('<script>alert(1)</script>');
    expect(p.head).toContain('&lt;/script&gt;');
    expect(p.head).toContain('\\u003c/script>');
    expect(() => jsonLd(p.head)).not.toThrow();
  });

  it('never outputs em or en dashes', () => {
    const outputs = [page('/'), page('/articles'), page('/article/a-dash'), renderNotFound('/x')]
      .map((p) => p.head + p.body)
      .concat([renderRobots(), renderSitemap(articles), renderRss(articles), renderLlmsTxt(articles)]);
    for (const out of outputs) expect(out).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('feeds', () => {
  it('robots.txt allows search and AI crawlers and lists the sitemap', () => {
    const robots = renderRobots();
    for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) expect(robots).toContain(`User-agent: ${bot}`);
    expect(robots).toContain('Sitemap: https://thepk.in/sitemap.xml');
    expect(robots).not.toMatch(/Disallow: \/\s/);
  });

  it('sitemap lists static routes, topics and every article', () => {
    const xml = renderSitemap(articles);
    for (const path of Object.keys(STATIC_ROUTES)) expect(xml).toContain(`<loc>https://thepk.in${path === '/' ? '/' : path}</loc>`);
    for (const a of articles) expect(xml).toContain(`<loc>https://thepk.in/article/${a.id}</loc>`);
    expect(xml).toContain('topic=openai');
    expect(xml.match(/<url>/g).length).toBe(xml.match(/<\/url>/g).length);
  });

  it('rss has one item per article (max 30) with categories', () => {
    const rss = renderRss(articles);
    expect(rss.match(/<item>/g).length).toBe(Math.min(30, articles.length));
    expect(rss).toContain('<category>OpenAI</category>');
    expect(rss).toContain('<atom:link href="https://thepk.in/rss.xml"');
  });

  it('llms.txt has the expected sections', () => {
    const txt = renderLlmsTxt(articles);
    for (const heading of ['# Pradhyuman Yadav', '## Articles', '## Topics', '## Tools', '## About', '## Optional']) {
      expect(txt).toContain(heading);
    }
    expect(txt).toContain('(https://thepk.in/article/a-openai)');
  });
});

describe('initialDataScript', () => {
  const inlined = (script) => JSON.parse(script.match(/__INITIAL_ARTICLES__=(.*);<\/script>/)[1]);
  const archive = (n) => processArticleList(Array.from({ length: n }, (_, i) => ({ ...rawArticles[i % 8], id: `b${i}` })));

  it('sends an article page that article, its related ones and the counts', () => {
    const data = inlined(initialDataScript(articles, '/article/a-meta'));
    expect(data.path).toBe('/article/a-meta');
    expect(data.total).toBe(articles.length);
    expect(data.topics).toContainEqual(['meta', 1]);
    expect(data.articles.find((a) => a.id === 'a-meta').content).toContain('Meta launched');
    expect(data.articles.filter((a) => a.content || a.summary)).toHaveLength(1);
    const ids = data.articles.map((a) => a.id);
    for (const a of relatedArticles(articles.find((x) => x.id === 'a-meta'), articles)) expect(ids).toContain(a.id);
  });

  it('gives the article index every article, and other or missing pages none', () => {
    const list = inlined(initialDataScript(articles, '/articles'));
    expect(list).toHaveLength(articles.length);
    expect(list.every((a) => a.summary && !a.content)).toBe(true);
    for (const p of ['/tools', '/article/nope', '/nope']) expect(initialDataScript(articles, p), p).toBe('');
  });

  it('does not grow with the archive on the home page and on articles', () => {
    const [small, large] = [archive(100), archive(1000)];
    for (const p of ['/', '/article/b0']) {
      const [a, b] = [small, large].map((list) => initialDataScript(list, p).length);
      expect(b, p).toBeLessThan(a * 1.1);
      expect(b, p).toBeLessThan(20_000);
      expect(inlined(initialDataScript(large, p)).total).toBe(1000);
    }
    // Old articles stay linked for crawlers, without their summaries
    const body = renderPage({ path: '/articles', searchParams: new URLSearchParams(), articles: large }).body;
    expect(body.match(/<a href="\/article\//g)).toHaveLength(1000);
    expect(body.match(/<time /g)).toHaveLength(20);
  });

  it('cannot break out of its script tag', () => {
    const tricky = [{ ...articles[0], title: 'x</script><script>bad()</script>\u2028y' }];
    const script = initialDataScript(tricky, '/');
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).not.toContain('\u2028');
  });
});

describe('services', () => {
  it('appear as links in the pipeline page HTML and in llms.txt', async () => {
    const { SERVICES } = await import('../../src/seo/siteMeta.js');
    const p = page('/pipeline');
    const txt = renderLlmsTxt(articles);
    expect(txt).toContain('## Services');
    for (const s of SERVICES) {
      expect(p.body).toContain(`<a href="${s.url}">${s.name}</a>`);
      expect(txt).toContain(`- [${s.name}](${s.url}):`);
    }
    // Only the pipeline page carries the list
    expect(page('/tools').body).not.toContain('Live services');
  });
});

describe('infrastructure flow', () => {
  it('is part of the pipeline page HTML for crawlers', async () => {
    const { INFRA_PATH, INFRA_GROUPS } = await import('../../src/seo/infrastructure.js');
    const body = page('/pipeline').body;
    for (const n of [...INFRA_PATH, ...INFRA_GROUPS.flatMap((g) => g.nodes)]) expect(body).toContain(n.name);
    expect(body).not.toMatch(/https:\/\/(api|portainer|proxy)\.thepk\.in/);
    expect(body).toContain('<a href="/llm-chat">SLM / LLM</a>');
    expect(page('/').body).not.toContain('Edge proxy');
  });
});

describe('privacy policy', () => {
  it('is fully readable without JavaScript, with an anchor per app', async () => {
    const { APPS, SECTIONS, CONTACT_EMAIL } = await import('../../src/seo/privacy.js');
    const p = page('/privacy');
    expect(p.status).toBe(200);
    expect(title(p.head)).toBe('App Privacy Policy | Pradhyuman Yadav');
    for (const s of SECTIONS) expect(p.body).toContain(`<h2>${s.heading}</h2>`);
    for (const a of APPS) expect(p.body).toContain(`<article id="${a.id}">`);
    expect(p.body).toContain(`mailto:${CONTACT_EMAIL}`);
    expect(renderSitemap(articles)).toContain('<loc>https://thepk.in/privacy</loc>');
  });
});

describe('share image', () => {
  const image = (head) => head.match(/<meta property="og:image" content="([^"]*)"/)[1];
  const withImage = (featuredImage) =>
    renderPage({
      path: '/article/x',
      searchParams: new URLSearchParams(),
      articles: processArticleList([{ ...rawArticles[0], id: 'x', data: { ...rawArticles[0].data, featuredImage: { iv: featuredImage } } }]),
    }).head;

  it('is on every page, with its size, and is a real PNG of that size', () => {
    for (const p of ['/', '/articles', '/about', '/tools/qr-generator', '/article/a-openai', '/nope']) {
      const { head } = page(p);
      expect(image(head), p).toBe('https://thepk.in/og-image.png');
      expect(head).toContain('<meta property="og:image:width" content="1200" />');
      expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />');
      expect(head).toContain('<meta name="twitter:image" content="https://thepk.in/og-image.png" />');
    }
    const png = readFileSync(new URL(`../../public${SHARE_IMAGE.url}`, import.meta.url));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([SHARE_IMAGE.width, SHARE_IMAGE.height]);
  });

  it("is the article's own picture when that is a web address", () => {
    const head = withImage(['https://cdn.test/a b.png?x="1"']);
    expect(image(head)).toBe('https://cdn.test/a%20b.png?x=%221%22');
    expect(head).not.toContain('og:image:width');
    expect(image(withImage('http'))).toMatch(/^https:\/\/squidex\.thepk\.in\/api\/assets\//);
    expect(image(withImage('https://'))).toBe('https://thepk.in/og-image.png');
  });
});

describe('odd content', () => {
  it('keeps feeds readable when a title has control characters or half an emoji', () => {
    const odd = processArticleList([{ ...rawArticles[0], data: { ...rawArticles[0].data, title: { iv: 'A\u000bB\ud83d C\uffff \u{1F600}' } } }]);
    const xml = renderRss(odd);
    expect(xml).toContain('<title>AB C \u{1F600}</title>');
    expect(xml.isWellFormed()).toBe(true);
    // eslint-disable-next-line no-control-regex
    expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/);
  });

  it('counts one article as one', () => {
    const { head, body } = page('/articles', 'topic=meta');
    expect(head).toContain('content="1 short brief about Meta from');
    expect(body).toContain('<h2>1 article</h2>');
    expect(renderLlmsTxt(articles)).toMatch(/topic=meta\): 1 article\n/);
  });
});
