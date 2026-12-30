/**
 * Checks and re-indents JSON as text. Values are never turned into JavaScript numbers and back, so
 * 12345678901234567890 and 1.0 come out exactly as they went in, and repeated keys are kept.
 */

const SPACE = /[ \t\n\r]/;
const PUNCTUATION = '{}[]:,';
const MAX_DEPTH = 500; // indenting deeper than this makes output far larger than the input

/** Tokens of a JSON text with their positions. Tolerates broken input. */
function* tokens(text) {
  let at = 0;
  while (at < text.length) {
    const char = text[at];
    if (SPACE.test(char)) {
      at += 1;
      continue;
    }
    let end = at + 1;
    if (char === '"') {
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      end += 1;
    } else if (!PUNCTUATION.includes(char)) {
      while (end < text.length && text[end] !== '"' && !SPACE.test(text[end]) && !PUNCTUATION.includes(text[end])) end += 1;
    }
    yield { value: text.slice(at, end), at };
    at = end;
  }
}

const lineOf = (text, at) => {
  const before = text.slice(0, at).split('\n');
  return { line: before.length, column: before.at(-1).length + 1 };
};

const isValue = (value) => {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
};

/** Where broken JSON goes wrong. Browsers word this differently, and some give no position. */
const findError = (text) => {
  const open = []; // the brackets we are inside
  let want = 'value'; // value | key | colon | comma
  let last = ''; // previous token
  const fail = (at, message) => ({ ...lineOf(text, at), message });

  for (const { value, at } of tokens(text)) {
    const shown = value.length > 20 ? `${value.slice(0, 20)}...` : value;
    if (value === '}' || value === ']') {
      const opener = value === '}' ? '{' : '[';
      if (open.at(-1) !== opener) return fail(at, `${value} closes nothing that is open`);
      if (last === ',') return fail(at, `Remove the comma before ${value}`);
      if (want !== 'comma' && last !== opener) return fail(at, `A value is missing before ${value}`);
      open.pop();
      want = 'comma';
    } else if (want === 'comma') {
      if (!open.length) return fail(at, `Nothing may follow the end of the data, but found ${shown}`);
      if (value !== ',') return fail(at, `Expected a comma before ${shown}`);
      want = open.at(-1) === '{' ? 'key' : 'value';
    } else if (want === 'colon') {
      if (value !== ':') return fail(at, `Expected a colon after the key, but found ${shown}`);
      want = 'value';
    } else if (want === 'value' && (value === '{' || value === '[')) {
      open.push(value);
      want = value === '{' ? 'key' : 'value';
    } else if (value.startsWith("'")) {
      return fail(at, 'Text needs double quotes, not single quotes');
    } else if (value.startsWith('"') && !isValue(value)) {
      return fail(at, value.length > 1 && value.endsWith('"') && !value.includes('\n') ? 'This text has a bad escape or control character' : 'This text has no closing quote on its line');
    } else if (want === 'key' && !value.startsWith('"')) {
      return fail(at, `Expected a key in double quotes, but found ${shown}`);
    } else if (!isValue(value)) {
      return fail(at, `${shown} is not a JSON value`);
    } else {
      want = want === 'key' ? 'colon' : 'comma';
    }
    last = value;
  }
  return fail(text.trimEnd().length, 'The data ends too early');
};

/**
 * @returns {{line: Number, column: Number, message: String}|null} The first error, or null when valid
 */
export const checkJson = (text) => {
  try {
    JSON.parse(text);
    return null;
  } catch {
    return findError(text);
  }
};

/** Re-indent valid JSON. Throws RangeError when it is nested too deeply to indent. */
export const formatJson = (text) => {
  const out = [];
  let depth = 0;
  let last = '';
  const newline = () => `\n${'  '.repeat(depth)}`;
  for (const { value } of tokens(text)) {
    const closes = value === '}' || value === ']';
    const opened = last === '{' || last === '[';
    if (closes) depth -= 1;
    if (closes ? !opened : opened || last === ',') out.push(newline());
    out.push(value === ':' ? ': ' : value);
    if (value === '{' || value === '[') depth += 1;
    if (depth > MAX_DEPTH) throw new RangeError(`This JSON is nested more than ${MAX_DEPTH} levels deep, too deep to indent.`);
    last = value;
  }
  return out.join('');
};

/** Valid JSON without the spaces between its parts. */
export const minifyJson = (text) => Array.from(tokens(text), (token) => token.value).join('');

/**
 * Keys that appear twice in the same object of valid JSON. Most programs silently keep only the last.
 * @returns {Array<{key: String, line: Number}>}
 */
export const duplicateKeys = (text) => {
  const found = [];
  const scopes = []; // the keys seen in each open object, or null for an array
  let previous = null;
  for (const token of tokens(text)) {
    if (token.value === '{') scopes.push(new Set());
    else if (token.value === '[') scopes.push(null);
    else if (token.value === '}' || token.value === ']') scopes.pop();
    else if (token.value === ':') {
      const key = JSON.parse(previous.value);
      if (scopes.at(-1).has(key)) found.push({ key, line: lineOf(text, previous.at).line });
      scopes.at(-1).add(key);
    }
    previous = token;
  }
  return found;
};
