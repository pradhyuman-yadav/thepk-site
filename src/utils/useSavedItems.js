import { useState } from 'react';
import { loadItems, storeItems } from './savedItems';

/**
 * A list kept in this browser, newest first.
 * @param {String} key - localStorage key
 * @param {Function} clean - See loadItems; must not change between renders
 * @returns {{items: Object[], add: (item: Object) => Boolean, remove: (id) => Boolean}}
 *   add and remove return whether the change was stored; when it was not, the list stays as it was
 */
export const useSavedItems = (key, clean) => {
  const [items, setItems] = useState(() => loadItems(key, clean));
  const change = (update) => {
    // Read again first: another tab may have changed the list
    const next = update(loadItems(key, clean));
    if (!storeItems(key, next)) return false;
    setItems(next);
    return true;
  };
  return {
    items,
    add: (item) => change((list) => [{ ...item, id: Date.now(), timestamp: new Date().toLocaleString() }, ...list]),
    remove: (id) => change((list) => list.filter((item) => item.id !== id)),
  };
};
