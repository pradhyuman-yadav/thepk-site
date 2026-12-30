import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import TopicIndex from '../components/TopicIndex';
import { useArticles } from '../hooks/useArticles';
import { useSeo } from '../hooks/useSeo';
import { getCategory } from '../utils/categorize';
import { WIPE_MS } from '../utils/wordWipe';
import { formatArticleDate } from '../utils/dates';
import { STATIC_ROUTES, topicSeo } from '../seo/siteMeta';

const PAGE_SIZE = 20;

// How far a visitor expanded the list is kept with the browser's history entry, so Back returns to the
// same list and the same place in it
const savedCount = () => window.history.state?.shown || PAGE_SIZE;
const saveCount = (shown) => window.history.replaceState({ ...window.history.state, shown }, '');

const ListSkeleton = () => (
  <div aria-hidden="true">
    {[0, 1, 2, 3, 4].map((i) => (
      <div key={i} className="article-card skeleton">
        <span className="skeleton-line skeleton-line--title" />
        <span className="skeleton-line skeleton-line--meta" />
        <span className="skeleton-line" />
      </div>
    ))}
  </div>
);

const Articles = () => {
  const { articles, loading, error, retry } = useArticles();
  const [searchParams] = useSearchParams();
  const topicSlug = searchParams.get('topic');
  const [shown, setShown] = useState(() => ({ topic: topicSlug, count: savedCount() }));
  const listRef = useRef(null);
  const focusFrom = useRef(null); // index of the first article that 'Show more' added
  const visibleCount = shown.topic === topicSlug ? shown.count : PAGE_SIZE;

  const inTopic = articles.filter((a) => a.categories.some((c) => c.slug === topicSlug));
  const topic = inTopic.length ? getCategory(topicSlug) : null;
  const filtered = topic ? inTopic : articles; // an unknown topic shows everything, like the server does

  useSeo(
    topic
      ? topicSeo(topic, filtered.length)
      : { ...STATIC_ROUTES['/articles'], path: '/articles' }
  );

  const visible = filtered.slice(0, visibleCount);

  const showMore = () => {
    const count = visibleCount + PAGE_SIZE;
    focusFrom.current = visibleCount;
    setShown({ topic: topicSlug, count });
    saveCount(count);
  };

  useEffect(() => {
    if (focusFrom.current === null) return undefined;
    const link = listRef.current?.children[focusFrom.current]?.querySelector('a');
    focusFrom.current = null;
    // New articles are hidden while their words wipe in, and a hidden link cannot take focus
    const timer = setTimeout(() => link?.focus({ preventScroll: true }), WIPE_MS + 30);
    return () => clearTimeout(timer);
  }, [visibleCount]);

  return (
    <div className="articles-page">
      <header className="page-header">
        <h1 className="page-title">{topic ? `${topic.label} articles` : 'Articles'}</h1>
        <p className="page-subtitle">
          {loading ? 'Loading articles' : `${filtered.length} article${filtered.length !== 1 ? 's' : ''}`}
          {topic && (
            <>
              {' '}
              in {topic.label}. <Link to="/articles" className="text-link">Show all</Link>
            </>
          )}
        </p>
      </header>

      {articles.length > 0 && (
        <details className="topic-filter" open={Boolean(topicSlug)}>
          <summary>Browse by topic</summary>
          <TopicIndex articles={articles} active={topicSlug} heading="h2" />
        </details>
      )}

      {loading && <ListSkeleton />}
      {error && (
        <p className="state-msg" role="alert">
          Articles could not be loaded right now.{' '}
          <button type="button" className="text-button" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      {!loading && !error && filtered.length === 0 && (
        <p className="state-msg">No articles published yet.</p>
      )}

      <div className="articles-list" ref={listRef}>
        {visible.map((article) => (
          <article key={article.id} className="article-card">
            <h2 className="article-card-title">
              <Link to={`/article/${article.id}`}>{article.title}</Link>
            </h2>
            <div className="article-card-meta">
              <span>By {article.author}</span>
              <time dateTime={new Date(article.publishDate).toISOString()}>{formatArticleDate(article.publishDate)}</time>
              <span>{article.readingTime} min read</span>
            </div>
            <p className="article-card-excerpt">{article.summary}</p>
            <ul className="article-card-tags" aria-label="Topics">
              {article.categories.map((c) => (
                <li key={c.slug}>
                  <Link to={`/articles?topic=${c.slug}`} className="art-tag">{c.label}</Link>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {filtered.length > visibleCount && (
        <p className="articles-more">
          <button
            type="button"
            className="text-button"
            onClick={showMore}
          >
            Show {Math.min(PAGE_SIZE, filtered.length - visibleCount)} more
          </button>
        </p>
      )}
    </div>
  );
};

export default Articles;
