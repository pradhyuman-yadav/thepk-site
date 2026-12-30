import { useState } from 'react';
import { CopyButton, Examples, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { checkJson, duplicateKeys, formatJson, minifyJson } from '../../utils/jsonText';

const EXAMPLES = [
  ['Simple Object', '{"name":"John","age":30,"city":"New York"}'],
  ['Array of Objects', '[{"id":1,"name":"Alice"},{"id":2,"name":"Bob"}]'],
  ['Nested Structure', '{"user":{"name":"John","profile":{"age":30,"email":"john@example.com"}}}'],
];

const describeDuplicates = (found) => {
  if (!found.length) return '';
  const listed = found.slice(0, 5).map(({ key, line }) => `"${key}" (line ${line})`).join(', ');
  const more = found.length > 5 ? ` and ${found.length - 5} more` : '';
  return ` Repeated keys in the same object: ${listed}${more}. Most programs keep only the last one.`;
};

const JsonValidator = () => {
  const [input, setInput] = useState('');
  const [result, setResult] = useState({}); // { text, output } or { error }

  // The old result belongs to the old text
  const change = (text) => {
    setInput(text.replace(/^\uFEFF/, '')); // an invisible mark some editors put at the start of a file
    setResult({});
  };

  const run = (convert) => {
    const problem = checkJson(input);
    if (problem) {
      setResult({ error: `Line ${problem.line}, column ${problem.column}: ${problem.message}.` });
      return;
    }
    const text = `Valid JSON.${describeDuplicates(duplicateKeys(input))}`;
    try {
      setResult({ text, output: convert(input) });
    } catch (error) {
      setResult({ text: `${text} ${error.message}` });
    }
  };

  return (
    <ToolPage
      title="JSON Validator"
      intro="Check JSON for mistakes, indent it or make it compact. It runs in your browser, and numbers and text come out exactly as they went in."
    >
      <div className="tool-group">
        <label htmlFor="json-input">Your JSON</label>
        <textarea
          id="json-input"
          className="tool-field"
          value={input}
          onChange={(e) => change(e.target.value)}
          placeholder="Paste your JSON here"
          spellCheck={false}
          rows={10}
        />
        <div className="tool-actions">
          <button type="button" className="tool-btn is-main" onClick={() => run(formatJson)} disabled={!input.trim()}>
            Validate JSON
          </button>
          <button type="button" className="tool-btn is-main" onClick={() => run(minifyJson)} disabled={!input.trim()}>
            Minify JSON
          </button>
          <button type="button" className="tool-btn" onClick={() => change('')}>
            Clear All
          </button>
        </div>
        <Examples examples={EXAMPLES} onPick={change} />
        <ToolMessage text={result.text} error={result.error} />
      </div>

      <div className="tool-group">
        <label htmlFor="formatted-json">Result</label>
        <textarea
          id="formatted-json"
          className="tool-field"
          value={result.output ?? ''}
          readOnly
          placeholder="Indented or compact JSON will appear here"
          spellCheck={false}
          rows={12}
          wrap="off"
        />
        <div className="tool-actions">
          <CopyButton text={result.output} what="JSON" disabled={!result.output} />
        </div>
      </div>

      <ToolNotes
        title="JSON Validation Features"
        items={[
          ['Validation', 'Finds the first mistake and says what is wrong, with its line and column'],
          ['Repeated keys', 'Points out keys that appear twice in one object'],
          ['Indenting', 'Two spaces for each level'],
          ['Minifying', 'Removes the spaces between values, not those inside text'],
          ['Exact numbers', 'Long numbers such as 12345678901234567890 are not rounded'],
        ]}
      />
    </ToolPage>
  );
};

export default JsonValidator;
