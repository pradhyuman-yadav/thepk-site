/** Conventional commit messages (conventionalcommits.org) from a plain description. */

export const COMMIT_TYPES = {
  feat: 'A new feature',
  fix: 'A bug fix',
  docs: 'Documentation only changes',
  style: 'Changes that do not affect the meaning of the code',
  refactor: 'A code change that neither fixes a bug nor adds a feature',
  perf: 'A code change that makes something faster',
  test: 'Adding missing tests or correcting existing tests',
  build: 'Changes to dependencies or the build',
  ci: 'Changes to CI files and scripts',
  chore: 'Other changes that do not touch the code or its tests',
  revert: 'Undoes an earlier commit',
};

const PREFIX = new RegExp(`^(${Object.keys(COMMIT_TYPES).join('|')})(\\([^)]*\\))?(!?):\\s*`, 'i');

// The first rule that fits wins. Opening verbs say the most, so they come first.
const RULES = [
  ['revert', /^revert/i],
  ['fix', /^(fix|repair|resolve|correct|prevent|patch)/i],
  ['refactor', /^(refactor|rename|simplif|extract|clean|restructure|reorgani[sz]e|move)/i],
  ['perf', /^(optimi[sz]e|speed)|\b(performance|faster)\b/i],
  ['style', /^(format|lint|reindent)|\b(whitespace|code style)\b/i],
  ['test', /\b(tests?|test cases?|coverage)\b/i],
  ['docs', /\b(docs?|documentation|readme|changelog)\b/i],
  ['ci', /\b(ci|github actions|jenkins|pipeline)\b/i],
  ['build', /\b(dependenc(y|ies)|webpack|vite|dockerfile)\b|^(bump|upgrade)/i],
  ['fix', /\b(bugs?|crash(es)?|regression|broken|typos?)\b/i],
  ['chore', /^(remove|delete|update)\b.*\b(config|configuration|settings|version|license)\b/i],
];

export const guessType = (text) => RULES.find(([, rule]) => rule.test(text.trim()))?.[0] ?? 'feat';

/**
 * @param {String} description - What changed; a prefix such as "fix(api): " is recognised
 * @param {String} [picked] - Type chosen by the visitor; empty keeps the prefix or guesses
 * @returns {{ message: String, type: String }} Empty when there is no description
 */
export const buildCommitMessage = (description, picked = '') => {
  const text = description.trim();
  const [prefix = '', given = '', scope = '', bang = ''] = text.match(PREFIX) ?? [];
  const [subject, ...rest] = text.slice(prefix.length).split('\n');
  if (!subject.trim()) return { message: '', type: '' };
  const type = picked || given.toLowerCase() || guessType(text);
  const body = rest.join('\n').trim();
  return { type, message: `${type}${scope}${bang}: ${subject.trim()}${body && `\n\n${body}`}` };
};
