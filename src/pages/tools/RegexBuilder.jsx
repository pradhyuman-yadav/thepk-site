import { useEffect, useState } from 'react';
import { CopyButton, SavedList, ToggleGroup, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { startRegexJob } from '../../utils/regexJob';
import { useSavedItems } from '../../utils/useSavedItems';

const TYPING_PAUSE_MS = 150;

const FLAGS = {
  g: 'Global: find all matches',
  i: 'Ignore case',
  m: 'Multiline: ^ and $ match at line breaks',
  s: 'Dot all: . matches line breaks too',
  u: 'Unicode: full characters and \\p{...} classes',
};

const EXAMPLES = [
  { name: 'Email Address', pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$', text: 'user@example.com', flags: 'i' },
  { name: 'URL', pattern: 'https?://[^\\s]+', text: 'Visit https://example.com for more info', flags: 'g' },
  { name: 'Phone Number', pattern: '^\\+?1?\\d{9,15}$', text: '+1234567890', flags: '' },
  { name: 'Hex Color Code', pattern: '#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})', text: 'Use #FF5733 or #F57 for colors', flags: 'g' },
  { name: 'IP Address', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', text: 'Server at 192.168.1.1 is active', flags: 'g' },
  { name: 'Username (letters, digits, underscore)', pattern: '^[a-zA-Z0-9_]{3,20}$', text: 'user_name_123', flags: '' },
];

const CHEATSHEET = {
  'Character Classes': [
    ['.', 'Any character except a line break'],
    ['[abc]', 'a, b, or c'],
    ['[^abc]', 'Not a, b, or c'],
    ['[a-z]', 'a to z'],
    ['\\d', 'Digit (0 to 9)'],
    ['\\w', 'Letter, digit or underscore'],
    ['\\s', 'Whitespace'],
  ],
  Quantifiers: [
    ['*', '0 or more'],
    ['+', '1 or more'],
    ['?', '0 or 1'],
    ['{n}', 'Exactly n times'],
    ['{n,}', 'At least n times'],
    ['{n,m}', 'Between n and m times'],
  ],
  'Anchors and Boundaries': [
    ['^', 'Start of the text'],
    ['$', 'End of the text'],
    ['\\b', 'Word boundary'],
    ['\\B', 'Not a word boundary'],
  ],
  'Groups and Alternation': [
    ['(abc)', 'Capture group'],
    ['(?:abc)', 'Group without capture'],
    ['a|b', 'a or b'],
    ['(?<name>abc)', 'Named capture group'],
  ],
};

const cleanSaved = ({ id, pattern, flags, timestamp, createdAt }) =>
  id && typeof pattern === 'string' && typeof flags === 'string'
    ? { id, pattern, flags, timestamp: String(timestamp ?? createdAt ?? '') }
    : null;

const describeCount = ({ count, matches }) => {
  if (!count) return 'No matches found.';
  const found = `${count} ${count === 1 ? 'match' : 'matches'} found.`;
  return count > matches.length ? `${found} The first ${matches.length} are listed.` : found;
};

const RegexBuilder = () => {
  const [pattern, setPattern] = useState('');
  const [flags, setFlags] = useState('g');
  const [text, setText] = useState('');
  const [replacement, setReplacement] = useState('');
  const [tab, setTab] = useState('test');
  const [result, setResult] = useState(null); // from runRegex, with the key of the input it belongs to
  const [notice, setNotice] = useState({}); // about saving
  const saved = useSavedItems('savedRegex', cleanSaved);

  const key = JSON.stringify([pattern, flags, text, replacement]);
  const ready = pattern !== '' && text !== '';
  const stale = result?.key !== key;

  // Test while typing, in a worker so that a slow pattern cannot freeze the page
  useEffect(() => {
    if (!ready) {
      setResult(null);
      return undefined;
    }
    let cancel;
    const timer = setTimeout(() => {
      cancel = startRegexJob({ pattern, flags, text, replacement }, (next) => setResult({ ...next, key }));
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, [ready, key, pattern, flags, text, replacement]);

  const load = (item) => {
    setPattern(item.pattern);
    setFlags(item.flags);
    if (item.text) setText(item.text);
    setNotice({});
    setTab('test');
  };

  const save = () =>
    setNotice(
      saved.add({ pattern, flags })
        ? { text: `Saved /${pattern}/${flags} in this browser.` }
        : { error: 'The pattern was not saved: this browser has no storage left for this site, or blocks it.' }
    );

  const matches = result?.matches ?? [];
  const working = tab === 'test' || tab === 'replace';

  return (
    <ToolPage
      title="Regex Builder"
      intro="Write a regular expression and see what it matches while you type. Try replacements, and save the patterns you use often."
    >
      <div className="tool-group">
        <label htmlFor="pattern">Pattern and flags</label>
        <div className="tool-row">
          <span aria-hidden="true">/</span>
          <input
            type="text"
            id="pattern"
            className="tool-field"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="[a-z]+@[a-z]+\.com"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
          <span aria-hidden="true">/</span>
          <input
            type="text"
            className="tool-field tool-flags"
            value={flags}
            onChange={(e) => setFlags(e.target.value)}
            maxLength="8"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-label="Flags"
          />
        </div>
        {Object.entries(FLAGS).map(([flag, description]) => (
          <label key={flag} className="tool-check">
            <input
              type="checkbox"
              checked={flags.includes(flag)}
              onChange={() => setFlags(flags.includes(flag) ? flags.replaceAll(flag, '') : flags + flag)}
            />
            <span>
              <code>{flag}</code> {description}
            </span>
          </label>
        ))}
        <div className="tool-actions">
          <button type="button" className="tool-btn" onClick={save} disabled={!pattern}>
            Save Pattern
          </button>
        </div>
        <ToolMessage {...notice} />
      </div>

      <ToggleGroup
        label="View"
        value={tab}
        onChange={setTab}
        options={[
          ['test', 'Test'],
          ['replace', 'Replace'],
          ['saved', `Saved (${saved.items.length})`],
          ['examples', 'Examples'],
        ]}
      />

      {/* The results stay mounted and only change their content, so they are not animated on every key */}
      <div className="tool-group" hidden={!working}>
        <label htmlFor="test-string">Text to search</label>
        <textarea
          id="test-string"
          className="tool-field"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Text to try the pattern on"
          spellCheck={false}
          rows={5}
        />
        <div className="tool-group" hidden={tab !== 'replace'}>
          <label htmlFor="replace-with">Replace with</label>
          <input
            id="replace-with"
            type="text"
            className="tool-field"
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            placeholder="New text; $1, $2 and $& insert what was matched"
            spellCheck={false}
          />
        </div>

        <div className={result && stale ? 'tool-group is-stale' : 'tool-group'}>
          {/* A half-typed pattern is not an alarm, so its error is a quiet status too */}
          <ToolMessage
            text={ready ? result && (result.error ?? describeCount(result)) : 'Enter a pattern and some text to see the matches.'}
          />

          <table className="tool-table" hidden={tab !== 'test' || !matches.length}>
            <thead>
              <tr>
                <th scope="col" className="is-narrow">Position</th>
                <th scope="col">Match</th>
                <th scope="col">Groups</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((match, i) => (
                <tr key={i}>
                  <td>{match.index}</td>
                  <td>{match.text || '(empty)'}</td>
                  <td>{match.groups.map(([name, value]) => `${name}: ${value ?? '(not matched)'}`).join('\n')}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="tool-group" hidden={tab !== 'replace' || !result || Boolean(result.error)}>
            <label htmlFor="replaced">Text after replacing</label>
            <textarea
              id="replaced"
              className="tool-field"
              value={result?.replaced ?? ''}
              readOnly
              placeholder={result?.replaced === null ? 'The result is too long to show' : 'Nothing is left'}
              rows={5}
            />
            <p>{flags.includes('g') ? 'Every match is replaced.' : 'Only the first match is replaced. Add the g flag to replace all of them.'}</p>
            <div className="tool-actions">
              <CopyButton text={result?.replaced} label="Copy Result" disabled={!result?.replaced || stale} />
            </div>
          </div>
        </div>
      </div>

      {tab === 'saved' && (
        <SavedList
          items={saved.items}
          empty="No saved patterns yet."
          describe={(item) => `/${item.pattern}/${item.flags}`}
          onLoad={load}
          onDelete={saved.remove}
        />
      )}

      {tab === 'examples' && (
        <div className="tool-columns">
          {EXAMPLES.map((example) => (
            <div key={example.name} className="tool-saved">
              <h2>{example.name}</h2>
              <code>{example.pattern}</code>
              <p>{example.text}</p>
              <div className="tool-actions">
                <button type="button" className="tool-btn" onClick={() => load(example)}>
                  Load <span className="visually-hidden">{example.name}</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ToolNotes
        title="Regex Builder Features"
        items={[
          ['Live results', 'Matches and replacements follow what you type'],
          ['Groups', 'Shows what each numbered and named group caught'],
          ['Slow patterns', 'A test that takes longer than 1 second is stopped, so the page never freezes'],
          ['Long lists', 'All matches are counted and the first 200 are listed'],
          ['Saved patterns', 'Kept in this browser only'],
        ]}
      />

      <section className="tool-notes">
        <h2>Regex Cheatsheet</h2>
        <div className="tool-columns">
          {Object.entries(CHEATSHEET).map(([title, rows]) => (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {rows.map(([syntax, meaning]) => (
                  <li key={syntax}>
                    <code>{syntax}</code> {meaning}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </ToolPage>
  );
};

export default RegexBuilder;
