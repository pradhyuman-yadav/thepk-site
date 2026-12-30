import React, { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useArticle, useArticles } from '../hooks/useArticles';
import { useSeo } from '../hooks/useSeo';
import { relatedArticles } from '../utils/categorize';
import { formatArticleDate } from '../utils/dates';
import { articleImage, clampDescription } from '../seo/siteMeta';

const ArticleSkeleton = () => (
  <div className="article-display skeleton" aria-hidden="true">
    <span className="skeleton-line skeleton-line--meta" />
    {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="skeleton-line" />)}
  </div>
);

const Breadcrumb = ({ section }) => (
  <nav className="breadcrumb" aria-label="Breadcrumb">
    <ol>
      <li><Link to="/">Home</Link></li>
      <li><Link to="/articles">Articles</Link></li>
      {section && <li><Link to={`/articles?topic=${section.slug}`}>{section.label}</Link></li>}
    </ol>
  </nav>
);

const SingleArticle = () => {
  const { id } = useParams();
  const { articles } = useArticles(id);
  const { article, loading, error, retry } = useArticle(id);
  const preview = articles.find((a) => a.id === id); // title and date are often known before the text
  const section = article && (article.categories.find((c) => c.kind === 'topic') || article.categories[0]);
  const related = article ? relatedArticles(article, articles) : [];
  // Stable object: React 19 rewrites innerHTML whenever a new dangerouslySetInnerHTML object arrives,
  // even with identical HTML, which would re-run the wipe and delay LCP
  const bodyHtml = useMemo(() => ({ __html: article?.content || '' }), [article?.content]);

  useSeo(
    article
      ? { title: article.title, description: clampDescription(article.summary), path: `/article/${article.id}`, type: 'article', image: articleImage(article) }
      : { title: preview?.title || (loading ? 'Article' : error ? 'Article not loaded' : 'Article not found'), path: `/article/${id}`, type: 'article', noindex: !loading }
  );

  if (loading) {
    return (
      <div className="single-article-page">
        <Breadcrumb />
        {preview ? (
          <header className="art-header">
            <h1 className="art-title">{preview.title}</h1>
          </header>
        ) : (
          <h1 className="visually-hidden">Loading article</h1>
        )}
        <ArticleSkeleton />
      </div>
    );
  }

  if (error || !article) {
    return (
      <div className="single-article-page">
        <Breadcrumb />
        <header className="art-header">
          <h1 className="art-title">{error ? preview?.title || 'Article not loaded' : 'Article not found'}</h1>
        </header>
        <p className="state-msg" role="alert">
          {error ? 'This article could not be loaded right now.' : 'This article does not exist or was removed.'}{' '}
          {error && (
            <>
              <button type="button" className="text-button" onClick={retry}>
                Try again
              </button>{' '}
              or{' '}
            </>
          )}
          <Link to="/articles" className="text-link">Browse all articles</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="single-article-page">
      <Breadcrumb section={section} />

      <article className="article-display">
        {article.featuredImage && (
          <figure className="article-featured-image">
            <img src={article.featuredImage} alt="" decoding="async" fetchPriority="high" />
          </figure>
        )}

        <header className="art-header">
          <h1 className="art-title">{article.title}</h1>
          <div className="art-meta">
            <span>By <Link to="/about" rel="author">{article.author}</Link></span>
            <time dateTime={new Date(article.publishDate).toISOString()}>{formatArticleDate(article.publishDate)}</time>
            <span>{article.readingTime} min read</span>
          </div>
          {article.excerpt && <p className="art-excerpt">{article.excerpt}</p>}
        </header>

        <div className="art-body article-content" dangerouslySetInnerHTML={bodyHtml} />

        <footer className="art-footer">
          <p className="art-filed">
            Filed under{' '}
            {article.categories.map((c, i) => (
              <React.Fragment key={c.slug}>
                {i > 0 && ', '}
                <Link to={`/articles?topic=${c.slug}`} className="text-link">{c.label}</Link>
              </React.Fragment>
            ))}
          </p>
          {article.lastModified && (
            <p className="art-updated">Last updated {formatArticleDate(article.lastModified)}</p>
          )}
        </footer>
      </article>

      {related.length > 0 && (
        <section className="related-articles" aria-labelledby="related-heading">
          <h2 id="related-heading" className="section-heading">Related articles</h2>
          <ul className="home-more">
            {related.map((a) => (
              <li key={a.id} className="home-more-item">
                <Link to={`/article/${a.id}`} className="home-more-title">{a.title}</Link>
                <time dateTime={new Date(a.publishDate).toISOString()} className="home-more-date">
                  {formatArticleDate(a.publishDate)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

export default SingleArticle;
