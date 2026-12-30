/** What the regex worker does. Kept apart from the worker so it can be tested without one. */

export const MAX_LISTED = 200; // matches sent back; the count covers all of them
const MAX_TEXT = 300; // characters shown of one match or group
const MAX_REPLACED = 1_000_000; // characters

const short = (text) => (text?.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}...` : text);

const describe = (match) => ({
  text: short(match[0]),
  index: match.index,
  groups: [
    ...match.slice(1).map((text, i) => [`$${i + 1}`, short(text)]),
    ...Object.entries(match.groups ?? {}).map(([name, text]) => [`$<${name}>`, short(text)]),
  ],
});

/**
 * @param {{pattern: String, flags: String, text: String, replacement: String}} job
 * @returns {{matches: Array, count: Number, replaced: String|null}|{error: String}}
 *   `replaced` is null when the result is too long to show
 */
export const runRegex = ({ pattern, flags, text, replacement }) => {
  try {
    const regex = new RegExp(pattern, flags);
    const matches = [];
    let count = 0;
    // matchAll steps past empty matches by itself, which a loop over exec() does not
    const found = flags.includes('g') ? text.matchAll(regex) : [regex.exec(text)].filter(Boolean);
    for (const match of found) {
      if (count < MAX_LISTED) matches.push(describe(match));
      count += 1;
    }
    regex.lastIndex = 0;
    const replaced = text.replace(regex, replacement);
    return { matches, count, replaced: replaced.length > MAX_REPLACED ? null : replaced };
  } catch (error) {
    return { error: error.message };
  }
};
