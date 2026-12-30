/**
 * Word-by-word wipe transitions.
 *
 * The words of an element wipe in at the same moment, each from a random direction. A page never
 * waits for a wipe: the new one replaces the old one at once.
 * The live React DOM is never split or mutated: we clone the element, split the clone's text into
 * word spans, lay the clone exactly over the original, hide the original while the clone animates,
 * then remove the clone. That keeps interactive pages (tools, chat) safe mid-animation.
 */

export const WIPE_MS = 240; // keep in step with --wipe-ms in App.css
const MAX_WORDS = 160; // each word is its own animation; beyond this, text fades in with the page
const SKIP = 'svg, canvas, iframe, textarea, select, option, script, style, input, [data-no-wipe]';

// clip-path a word starts from, per direction
export const DIRECTIONS = [
  'inset(0 100% 0 0)', // from left
  'inset(0 0 0 100%)', // from right
  'inset(100% 0 0 0)', // from bottom
  'inset(0 0 100% 0)', // from top
];

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const randomDirection = () => DIRECTIONS[Math.floor(Math.random() * DIRECTIONS.length)];

const textNodes = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeValue.trim() && !node.parentElement?.closest(SKIP)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
};

/**
 * Which text nodes of the live element are on screen. Off-screen words cannot be seen during the
 * half-second wipe, so skipping them keeps long pages cheap. Clone and original share node order.
 */
const visibleFlags = (original) => {
  const top = -100;
  const bottom = window.innerHeight + 100;
  return textNodes(original).map((node) => {
    const rect = node.parentElement.getBoundingClientRect();
    return rect.bottom >= top && rect.top <= bottom;
  });
};

/** Wrap each word of the on-screen text nodes under `root` in a span with a random wipe direction. */
export const splitWords = (root, visible) => {
  const nodes = textNodes(root);

  let count = 0;
  for (const [index, node] of nodes.entries()) {
    if (count >= MAX_WORDS) break;
    if (visible && visible[index] === false) continue;
    const text = node.nodeValue;
    const fragment = document.createDocumentFragment();
    let done = 0; // characters already copied
    for (const { 0: word, index: at } of text.matchAll(/\S+/g)) {
      if (count >= MAX_WORDS) break; // one text can hold thousands of words
      if (at > done) fragment.appendChild(document.createTextNode(text.slice(done, at)));
      const span = document.createElement('span');
      span.className = 'wipe-word';
      span.style.setProperty('--wipe-edge', randomDirection());
      span.textContent = word;
      fragment.appendChild(span);
      done = at + word.length;
      count += 1;
    }
    if (done < text.length) fragment.appendChild(document.createTextNode(text.slice(done)));
    node.parentNode.replaceChild(fragment, node);
  }
};

/** Swap media that should not be duplicated (iframes reload, canvases clone blank) for empty boxes. */
const neutralizeMedia = (clone) => {
  clone.querySelectorAll('iframe, canvas, video').forEach((el) => {
    const box = document.createElement('div');
    box.style.width = `${el.offsetWidth || el.width || 0}px`;
    box.style.height = `${el.offsetHeight || el.height || 0}px`;
    el.replaceWith(box);
  });
  clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  clone.removeAttribute('id');
};

const running = new WeakMap(); // element -> finish its current wipe now

/**
 * Animate `el` in by laying a word-split clone over it.
 * @param {HTMLElement} el - element to animate (stays in place, hidden during the animation)
 * @returns {Promise<void>} resolves when the animation has finished and the clone is gone
 */
export const wipeElement = (el) =>
  new Promise((resolve) => {
    // A second wipe while one runs must not mistake the first one's hiding for the normal state
    if (el) running.get(el)?.();
    if (!el?.isConnected || prefersReducedMotion() || !el.offsetParent) {
      resolve();
      return;
    }

    const visible = visibleFlags(el);
    const clone = el.cloneNode(true);
    neutralizeMedia(clone);
    splitWords(clone, visible);
    clone.setAttribute('aria-hidden', 'true');
    clone.dataset.wipeClone = '';
    clone.classList.add('wipe-layer');
    Object.assign(clone.style, {
      position: 'absolute',
      top: `${el.offsetTop}px`,
      left: `${el.offsetLeft}px`,
      width: `${el.offsetWidth}px`,
      margin: '0',
      pointerEvents: 'none',
      visibility: 'visible',
    });

    el.insertAdjacentElement('afterend', clone);
    const previousVisibility = el.style.visibility;
    el.style.visibility = 'hidden';

    let timer = null;
    const finish = () => {
      clearTimeout(timer);
      running.delete(el);
      clone.remove();
      el.style.visibility = previousVisibility;
      resolve();
    };
    running.set(el, finish);
    timer = setTimeout(finish, WIPE_MS);
  });

/**
 * Watch `root` for elements React adds later (loaded data, "show more", new chat messages)
 * and wipe each one in. Returns a disconnect function.
 */
export const watchForNewContent = (root) => {
  if (prefersReducedMotion()) return () => {};
  let lastKeyAt = 0;
  const onKey = () => {
    lastKeyAt = Date.now();
  };
  document.addEventListener('keydown', onKey, true);

  const observer = new MutationObserver((records) => {
    // Typing in a tool re-renders results on every keystroke; don't animate those
    if (Date.now() - lastKeyAt < 700) return;
    const added = new Set();
    for (const record of records) {
      record.addedNodes.forEach((node) => {
        if (node.nodeType !== 1 || 'wipeClone' in node.dataset) return;
        if (!node.textContent.trim() || node.closest('[data-no-wipe]')) return;
        if (/^(TR|TD|TH|TBODY|THEAD|OPTION)$/.test(node.nodeName)) return;
        added.add(node);
      });
    }
    // Only animate the outermost new elements
    for (const node of added) {
      let parent = node.parentElement;
      let nested = false;
      while (parent && parent !== root) {
        if (added.has(parent)) {
          nested = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!nested && node.isConnected) wipeElement(node);
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    document.removeEventListener('keydown', onKey, true);
  };
};
