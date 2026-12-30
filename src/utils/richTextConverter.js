/**
 * Utility functions for converting Squidex rich text format to HTML
 * This module provides reusable functions for converting complex rich text
 * content objects to properly formatted HTML
 */

import { SQUIDEX_URL, SQUIDEX_APP_NAME } from '../services/squidexClient.js';
import { categorizeArticle } from './categorize.js';
import { isValidDate } from './dates.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Only web, mail and same-site addresses. Anything else (javascript:, data:) becomes the fallback.
const safeUrl = (value, fallback = '#') => {
  const url = String(value ?? '').trim();
  return /^(https?:\/\/|mailto:|\/(?!\/)|#)/i.test(url) ? escapeHtml(url) : fallback;
};

/**
 * Converts a rich text content object to HTML string. Text and attributes are escaped: article text is
 * written from outside sources, so it must never be able to add markup of its own.
 * @param {Object|String} contentObj - The rich text object or string to convert
 * @returns {String} HTML representation of the content
 */
export const convertRichTextToHTML = (contentObj) => {
  if (typeof contentObj === 'string') {
    return contentObj
      .split(/\n{2,}/)
      .filter((block) => block.trim())
      .map((block) => `<p>${escapeHtml(htmlToPlainText(block))}</p>`)
      .join('');
  }
  if (!contentObj || typeof contentObj !== 'object') return '';

  if (contentObj.iv) {
    return convertRichTextToHTML(contentObj.iv);
  }

  return contentObj.type === 'doc' ? childrenToHTML(contentObj) : '';
};

const childrenToHTML = (node) => (Array.isArray(node.content) ? node.content.map(convertNodeToHTML).join('') : '');

/**
 * Converts a single rich text node to HTML
 * @param {Object} node - The node to convert
 * @returns {String} HTML representation of the node
 */
export const convertNodeToHTML = (node) => {
  if (!node || !node.type) return '';

  switch (node.type) {
    case 'paragraph': {
      const paragraphContent = childrenToHTML(node);
      return `<p>${paragraphContent}</p>`;
    }

    case 'text': {
      let text = escapeHtml(node.text);
      if (Array.isArray(node.marks)) {
        node.marks.forEach(mark => {
          switch (mark?.type) {
            case 'bold':
              text = `<strong>${text}</strong>`;
              break;
            case 'italic':
              text = `<em>${text}</em>`;
              break;
            case 'underline':
              text = `<u>${text}</u>`;
              break;
            case 'code':
              text = `<code>${text}</code>`;
              break;
            case 'link':
              text = `<a href="${safeUrl(mark.attrs?.href)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
              break;
            default:
              // Handle other mark types gracefully
              break;
          }
        });
      }
      return text;
    }

    case 'bulletList': {
      const listItems = childrenToHTML(node);
      return `<ul>${listItems}</ul>`;
    }

    case 'orderedList': {
      const orderedItems = childrenToHTML(node);
      return `<ol>${orderedItems}</ol>`;
    }

    case 'listItem': {
      const itemContent = childrenToHTML(node);
      return `<li>${itemContent}</li>`;
    }

    case 'heading': {
      const headingContent = childrenToHTML(node);
      // The page title is the only h1
      const level = Math.min(6, Math.max(2, Number(node.attrs?.level) || 2));
      return `<h${level}>${headingContent}</h${level}>`;
    }

    case 'image': {
      const imageSrc = safeUrl(node.attrs?.src, '');
      if (!imageSrc) return '';
      const imageAlt = escapeHtml(node.attrs?.alt);
      const imageTitle = escapeHtml(node.attrs?.title);
      const imageAlign = node.attrs?.align || 'center';

      let imageStyle = 'max-width: 100%; height: auto; margin: 2rem auto; display: block;';

      if (imageAlign === 'left') {
        imageStyle = 'max-width: 50%; height: auto; margin: 0 1.5rem 1rem 0; float: left;';
      } else if (imageAlign === 'right') {
        imageStyle = 'max-width: 50%; height: auto; margin: 0 0 1rem 1.5rem; float: right;';
      }

      return `<img src="${imageSrc}" alt="${imageAlt}" title="${imageTitle}" style="${imageStyle}" loading="lazy" decoding="async" />`;
    }

    case 'hardBreak':
      return '<br>';

    case 'codeBlock': {
      const codeContent = childrenToHTML(node);
      const language = String(node.attrs?.language || '').replace(/[^\w-]/g, '');
      return `<pre tabindex="0"><code class="language-${language}">${codeContent}</code></pre>`;
    }

    case 'blockquote': {
      const quoteContent = childrenToHTML(node);
      return `<blockquote>${quoteContent}</blockquote>`;
    }

    case 'horizontalRule':
      return '<hr>';

    case 'table': {
      const tableContent = childrenToHTML(node);
      return `<table style="width: 100%; border-collapse: collapse; margin: 1rem 0;">${tableContent}</table>`;
    }

    case 'tableRow': {
      const rowContent = childrenToHTML(node);
      return `<tr>${rowContent}</tr>`;
    }

    case 'tableCell': {
      const cellContent = childrenToHTML(node);
      return `<td style="border: 1px solid var(--border-color); padding: 0.5rem;">${cellContent}</td>`;
    }

    case 'tableHeader': {
      const headerContent = childrenToHTML(node);
      return `<th style="border: 1px solid var(--border-color); padding: 0.5rem; font-weight: bold;">${headerContent}</th>`;
    }

    default:
      // Handle unknown node types gracefully
      return childrenToHTML(node);
  }
};

/**
 * Convert Squidex asset ID to asset URL
 * @param {String|Array} assetData - Asset ID or array containing asset ID
 * @returns {String|null} Asset URL or null
 */
const convertAssetToUrl = (assetData) => {
  if (!assetData) return null;

  // Handle array of assets (Squidex returns arrays for asset fields)
  if (Array.isArray(assetData)) {
    if (assetData.length === 0) return null;
    assetData = assetData[0]; // Get first asset
  }

  // If it's already a URL, return it
  if (typeof assetData === 'string' && /^https?:\/\//i.test(assetData)) {
    return assetData;
  }

  // If it's an object with ID property
  if (typeof assetData === 'object' && assetData?.id) {
    return `${SQUIDEX_URL}/api/assets/${SQUIDEX_APP_NAME}/${assetData.id}`;
  }

  // If it's just an asset ID string
  if (typeof assetData === 'string') {
    return `${SQUIDEX_URL}/api/assets/${SQUIDEX_APP_NAME}/${assetData}`;
  }

  return null;
};

// Text fields as text: an object here would crash the page that prints it
const asText = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

/**
 * Process article data from Squidex API to standard format
 * @param {Object} rawArticle - Raw article from API
 * @returns {Object} Processed article with converted content
 */
export const processArticleData = (rawArticle) => {
  const content = normalizeDashes(convertRichTextToHTML(rawArticle.data?.content?.iv)) || 'No content available';
  const title = normalizeDashes(asText(rawArticle.data?.title?.iv)) || 'Untitled';
  const excerpt = normalizeDashes(asText(rawArticle.data?.excerpt?.iv));
  const tags = [rawArticle.data?.tags?.iv || []].flat(2).filter((t) => typeof t === 'string' && t.trim());
  const text = htmlToPlainText(content);
  const dates = [rawArticle.data?.publishDate?.iv, rawArticle.lastModified, rawArticle.created];

  return {
    id: rawArticle.id,
    title,
    content,
    excerpt,
    // Excerpt when the CMS has one, otherwise the opening of the article. Used for cards and meta descriptions.
    summary: excerpt || truncateWords(text, 32),
    author: asText(rawArticle.data?.author?.iv) || 'Unknown',
    publishDate: dates.find(isValidDate) ?? null,
    slug: asText(rawArticle.data?.slug?.iv),
    tags,
    categories: categorizeArticle({ title, text, tags }),
    featuredImage: convertAssetToUrl(rawArticle.data?.featuredImage?.iv),
    status: rawArticle.data?.status?.iv || rawArticle.status || 'draft',
    created: rawArticle.created,
    lastModified: isValidDate(rawArticle.lastModified) ? rawArticle.lastModified : null,
    // Additional metadata for complete display
    wordCount: countWords(content),
    readingTime: estimateReadingTime(content)
  };
};

/**
 * Process and sort a list of raw articles, newest first. An item that cannot be read is left out and
 * logged, so one bad entry in the CMS never hides the others.
 * @param {Array} rawArticles - Raw items from the Squidex blog schema
 * @param {{ error: Function }} log
 * @returns {Array} Processed articles
 * @throws {Error} when there are items but none can be read (callers then keep their last good copy)
 */
export const processArticleList = (rawArticles, log = console) => {
  const articles = rawArticles.flatMap((raw, i) => {
    try {
      const article = processArticleData(raw);
      if (typeof article.id !== 'string' || !article.id) throw new Error('it has no id');
      if (!article.publishDate) throw new Error('it has no readable date');
      return [article];
    } catch (err) {
      log.error(`Skipped article ${raw?.id ?? `at position ${i}`}:`, err.message);
      return [];
    }
  });
  if (rawArticles.length && !articles.length) throw new Error('no article could be read');
  return articles.sort((a, b) => new Date(b.publishDate) - new Date(a.publishDate));
};

/**
 * Replace em and en dashes with a plain hyphen (house style bans them in visible text).
 * @param {String} value - Text or HTML
 * @returns {String} Normalized text
 */
export const normalizeDashes = (value) =>
  typeof value === 'string'
    ? value.replace(/\s*[\u2014\u2015]\s*/g, ' - ').replace(/\u2013/g, '-')
    : value;

/**
 * Strip tags and decode the common entities to get readable plain text.
 * @param {String} html - HTML string
 * @returns {String} Plain text
 */
export const htmlToPlainText = (html) =>
  (html || '')
    .replace(/<\/(p|h[1-6]|li|blockquote|pre)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&') // last, so "&amp;lt;" stays "&lt;"
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Cut text to a word limit, adding an ellipsis when shortened.
 * @param {String} text - Plain text
 * @param {Number} limit - Max words
 * @returns {String} Shortened text
 */
export const truncateWords = (text, limit) => {
  const words = (text || '').split(/\s+/).filter(Boolean);
  return words.length <= limit ? words.join(' ') : `${words.slice(0, limit).join(' ').replace(/[,.;:]$/, '')}...`;
};

/**
 * Count words in HTML content (strips HTML tags)
 * @param {String} html - HTML string
 * @returns {Number} Word count
 */
const countWords = (html) => {
  const text = html.replace(/<[^>]*>/g, '').trim();
  return text.split(/\s+/).length;
};

/**
 * Estimate reading time based on word count
 * Assumes average reading speed of 200 words per minute
 * @param {String} html - HTML string
 * @returns {Number} Reading time in minutes
 */
const estimateReadingTime = (html) => {
  const wordCount = countWords(html);
  return Math.max(1, Math.ceil(wordCount / 200));
};

export default {
  convertRichTextToHTML,
  convertNodeToHTML,
  processArticleData,
  processArticleList,
  countWords,
  estimateReadingTime
};