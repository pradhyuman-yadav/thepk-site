// Articles publish late evening US Pacific time, so dates are shown in the author's timezone.
// A fixed zone also keeps the server-rendered HTML and the browser in agreement.
const SITE_TIME_ZONE = 'America/Los_Angeles';

/**
 * Whether a CMS value can be read as a date. Empty values do not count (new Date(null) is 1970).
 * @param {*} value
 * @returns {Boolean}
 */
export const isValidDate = (value) =>
  Boolean(value) && ['string', 'number'].includes(typeof value) && !Number.isNaN(new Date(value).getTime());

/**
 * Article date as "September 21, 2026".
 * @param {String|Number} value
 * @returns {String} Empty when there is no readable date
 */
export const formatArticleDate = (value) =>
  isValidDate(value)
    ? new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: SITE_TIME_ZONE })
    : '';
