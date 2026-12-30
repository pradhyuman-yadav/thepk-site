/**
 * Lists the tools keep in localStorage. Storage can be blocked, full, or hold something another
 * version wrote, so reading never throws and writing reports whether it worked.
 */

/**
 * @param {String} key
 * @param {(item: Object) => (Object|null)} clean - Returns a usable item, or null to drop it
 */
export const loadItems = (key, clean) => {
  try {
    const items = JSON.parse(localStorage.getItem(key));
    if (!Array.isArray(items)) return [];
    return items.map((item) => (item && typeof item === 'object' ? clean(item) : null)).filter(Boolean);
  } catch {
    return [];
  }
};

/** @returns {Boolean} Whether the list was stored */
export const storeItems = (key, items) => {
  try {
    localStorage.setItem(key, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
};
