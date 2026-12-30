/**
 * Turns raw Squidex items into the About page data. Pure functions, used by the server (server/index.js).
 */

import { SQUIDEX_APP_NAME, SQUIDEX_URL } from './squidexClient.js';
import { isValidDate } from '../utils/dates.js';
import { normalizeDashes } from '../utils/richTextConverter.js';

// CMS lists can hold empty entries, or be something else entirely
const asList = (value) => (Array.isArray(value) ? value.filter((v) => v !== null && v !== undefined) : []);

/**
 * Format a date string to readable format
 * @param {String} dateString - ISO date string
 * @returns {String} Formatted date (e.g., "May 2025")
 */
export const formatDate = (dateString) => {
  if (!isValidDate(dateString)) return typeof dateString === 'string' ? dateString : '';
  return new Date(dateString).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/**
 * Format a date range for display
 * @param {String} startDate - Start date ISO string
 * @param {String} endDate - End date ISO string or "Present"
 * @returns {String} Formatted date range (e.g., "July 2025 - Present")
 */
export const formatDateRange = (startDate, endDate) => {
  const start = formatDate(startDate);
  const end = (endDate === 'Present' || !endDate) ? 'Present' : formatDate(endDate);
  return `${start} - ${end}`;
};

/**
 * Helper function to convert Squidex assets to URLs
 * @param {*} assetData - Asset data from Squidex
 * @returns {string|null} URL to the asset
 */
const convertAssetToUrl = (assetData) => {
  if (!assetData) return null;
  if (Array.isArray(assetData)) {
    if (assetData.length === 0) return null;
    assetData = assetData[0];
  }
  if (typeof assetData === 'string' && /^https?:\/\//i.test(assetData)) {
    return assetData;
  }
  if (typeof assetData === 'object' && assetData?.id) {
    return `${SQUIDEX_URL}/api/assets/${SQUIDEX_APP_NAME}/${assetData.id}`;
  }
  if (typeof assetData === 'string') {
    return `${SQUIDEX_URL}/api/assets/${SQUIDEX_APP_NAME}/${assetData}`;
  }
  return null;
};

/**
 * Normalize URL by adding protocol if missing
 * @param {string} url - The URL to normalize
 * @returns {string} The normalized URL with protocol
 */
const normalizeUrl = (url) => {
  if (!url || url === '#') return url;
  if (typeof url !== 'string') return '#';

  // If it already has a protocol, return as is
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return '#'; // javascript:, data: and the like

  // Add https:// protocol if missing
  return `https://${url}`;
};

/**
 * Transform Squidex about data to component-friendly format
 * @param {Object} squidexData - Raw Squidex about item
 * @returns {Object} Transformed about data
 */
export const transformAboutData = (squidexData) => {
  if (!squidexData || !squidexData.data) {
    return {
      name: 'Pradhyuman Yadav',
      currentRole: '',
      tagline: '',
      location: '',
      phone: '',
      email: '',
      bio: '',
      socialLinks: [],
      profileImage: null,
      resumeFile: null
    };
  }

  return {
    name: squidexData.data?.fullName?.iv || 'Pradhyuman Yadav',
    currentRole: squidexData.data?.currentRole?.iv || '',
    tagline: squidexData.data?.tagline?.iv || '',
    location: squidexData.data?.location?.iv || '',
    phone: squidexData.data?.phone?.iv || '',
    email: squidexData.data?.email?.iv || '',
    bio: squidexData.data?.bio?.iv || '',
    socialLinks: asList(squidexData.data?.SocialLinks?.iv).map((link) => ({ ...link, url: normalizeUrl(link.url) || '#' })),
    profileImage: convertAssetToUrl(squidexData.data?.profileImage?.iv),
    resumeFile: convertAssetToUrl(squidexData.data?.resumeFile?.iv)
  };
};

/**
 * Transform education data from Squidex
 * @param {Array} items - Array of education items from Squidex
 * @returns {Array} Transformed education data
 */
export const transformEducation = (items) => {
  return asList(items)
    .sort((a, b) => (a.data?.displayOrder?.iv || 0) - (b.data?.displayOrder?.iv || 0))
    .map(item => {
      // Extract achievements - they are objects with 'achievement' property
      const achievements = asList(item.data?.achievements?.iv).map(a => a.achievement || a);

      // Extract coursework - they are objects with 'course' property
      const relevantCoursework = asList(item.data?.relevantCoursework?.iv).map(c => c.course || c);

      return {
        degree: item.data?.degree?.iv || '',
        fieldOfStudy: item.data?.fieldOfStudy?.iv || '',
        institution: item.data?.institution?.iv || '',
        institutionLogo: convertAssetToUrl(item.data?.institutionLogo?.iv),
        location: item.data?.location?.iv || '',
        startDate: formatDate(item.data?.startDate?.iv),
        endDate: formatDate(item.data?.endDate?.iv),
        gpa: item.data?.gpa?.iv || '',
        achievements: achievements,
        relevantCoursework: relevantCoursework
      };
    });
};

/**
 * Transform work experience data from Squidex
 * @param {Array} items - Array of work experience items from Squidex
 * @returns {Array} Transformed experience data
 */
export const transformWorkExperience = (items) => {
  return asList(items)
    .sort((a, b) => (a.data?.displayOrder?.iv || 0) - (b.data?.displayOrder?.iv || 0))
    .map(item => {
      const endDate = item.data?.isCurrent?.iv ? 'Present' : item.data?.endDate?.iv;

      // Extract achievements - they are objects with 'achievement' property
      const achievements = asList(item.data?.achievements?.iv).map(a => a.achievement || a);

      return {
        role: item.data?.role?.iv || '',
        company: item.data?.company?.iv || '',
        companyLogo: convertAssetToUrl(item.data?.companyLogo?.iv),
        employmentType: item.data?.employmentType?.iv || 'Full-time',
        period: formatDateRange(item.data?.startDate?.iv, endDate),
        location: item.data?.location?.iv || '',
        description: item.data?.description?.iv || '',
        achievements: achievements,
        technologies: asList(item.data?.technologies?.iv),
        isCurrent: item.data?.isCurrent?.iv || false
      };
    });
};

/**
 * Transform projects data from Squidex
 * @param {Array} items - Array of project items from Squidex
 * @returns {Array} Transformed projects data
 */
export const transformProjects = (items) => {
  return asList(items)
    .sort((a, b) => (a.data?.displayOrder?.iv || 0) - (b.data?.displayOrder?.iv || 0))
    .map(item => {
      const endDate = item.data?.endDate?.iv || item.data?.startDate?.iv;
      return {
        title: item.data?.title?.iv || '',
        slug: item.data?.slug?.iv || '',
        shortDescription: item.data?.shortDescription?.iv || '',
        fullDescription: item.data?.fullDescription?.iv || '',
        thumbnail: convertAssetToUrl(item.data?.thumbnail?.iv),
        images: asList(item.data?.images?.iv).map(convertAssetToUrl).filter(Boolean),
        projectUrl: normalizeUrl(item.data?.projectUrl?.iv) || '#',
        githubUrl: normalizeUrl(item.data?.githubUrl?.iv) || '#',
        technologies: asList(item.data?.technologies?.iv),
        highlights: asList(item.data?.highlights?.iv),
        startDate: formatDate(item.data?.startDate?.iv),
        endDate: formatDate(endDate),
        isFeatured: item.data?.isFeatured?.iv || false,
        category: item.data?.category?.iv || ''
      };
    });
};

/**
 * Transform skills data from Squidex
 * @param {Array} items - Array of skill items from Squidex
 * @returns {Object} Skills grouped by category
 */
export const transformSkills = (items) => {
  const byCategory = new Map(); // not an object: a category named "constructor" is only a name

  asList(items).forEach(item => {
    const category = String(item.data?.category?.iv || 'Other');
    if (!byCategory.has(category)) byCategory.set(category, []);

    byCategory.get(category).push({
      name: item.data?.name?.iv || '',
      category: category,
      proficiencyLevel: item.data?.proficiencyLevel?.iv || 'Intermediate',
      yearsOfExperience: item.data?.yearsOfExperience?.iv || 0,
      displayOrder: item.data?.displayOrder?.iv || 0,
      isHighlighted: item.data?.isHighlighted?.iv || false
    });
  });

  // Sort skills within each category by displayOrder
  byCategory.forEach(skills => skills.sort((a, b) => a.displayOrder - b.displayOrder));

  return Object.fromEntries(byCategory);
};

// Apply the house dash style to every string (CMS text can contain em dashes)
const normalizeDashesDeep = (value) => {
  if (typeof value === 'string') return normalizeDashes(value);
  if (Array.isArray(value)) return value.map(normalizeDashesDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeDashesDeep(v)]));
  }
  return value;
};

/**
 * Everything the About page shows.
 * @param {{about: Array, education: Array, workexperience: Array, projects: Array, skills: Array}} raw - Raw items per schema
 */
export const buildAboutData = (raw) =>
  normalizeDashesDeep({
    about: transformAboutData(raw.about?.[0]),
    education: transformEducation(raw.education),
    experience: transformWorkExperience(raw.workexperience),
    projects: transformProjects(raw.projects),
    skills: transformSkills(raw.skills),
  });
