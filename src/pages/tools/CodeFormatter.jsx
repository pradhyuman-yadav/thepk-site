import { useRef, useState } from 'react';
import { CopyButton, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { LANGUAGES, formatCode } from '../../utils/formatCode';

const CodeFormatter = () => {
  const [code, setCode] = useState('');
  const [language, setLanguage] = useState('javascript');
  const [result, setResult] = useState({}); // { code } or { error } or { busy }
  const run = useRef(0); // a result that arrives after the input changed is dropped

  const change = (nextCode, nextLanguage = language) => {
    run.current += 1;
    setCode(nextCode);
    setLanguage(nextLanguage);
    setResult({});
  };

  const format = async () => {
    run.current += 1;
    const thisRun = run.current;
    setResult({ busy: true });
    const next = await formatCode(code, language).then(
      (formatted) => ({ code: formatted }),
      (error) => ({ error: error.message })
    );
    if (run.current === thisRun) setResult(next);
  };

  return (
    <ToolPage
      title="Code Formatter"
      intro="Clean up the indentation, spacing and line breaks of your code with Prettier. It runs in your browser and your code is not sent anywhere."
    >
      <div className="tool-group">
        <label htmlFor="language">Language</label>
        <select id="language" className="tool-field" value={language} onChange={(e) => change(code, e.target.value)}>
          {Object.entries(LANGUAGES).map(([id, { label }]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>

      <div className="tool-group">
        <label htmlFor="input-code">Your code</label>
        <textarea
          id="input-code"
          className="tool-field"
          value={code}
          onChange={(e) => change(e.target.value)}
          placeholder="Paste your code here"
          spellCheck={false}
          rows={10}
        />
        <div className="tool-actions">
          <button type="button" className="tool-btn is-main" onClick={format} disabled={!code.trim() || result.busy}>
            {result.busy ? 'Formatting...' : 'Format Code'}
          </button>
          <button type="button" className="tool-btn" onClick={() => change(LANGUAGES[language].example)}>
            Load Example
          </button>
          <button type="button" className="tool-btn" onClick={() => change('')}>
            Clear All
          </button>
        </div>
        <ToolMessage text={result.code !== undefined ? 'Formatted.' : ''} error={result.error} />
      </div>

      <div className="tool-group">
        <label htmlFor="formatted-code">Formatted code</label>
        <textarea
          id="formatted-code"
          className="tool-field"
          value={result.code ?? ''}
          readOnly
          placeholder="The formatted code will appear here"
          spellCheck={false}
          rows={12}
          wrap="off"
        />
        <div className="tool-actions">
          <CopyButton text={result.code} what="formatted code" disabled={!result.code} />
        </div>
      </div>

      <ToolNotes
        title="Supported Languages"
        items={[
          ['JavaScript and JSX', 'Modern syntax, including modules and React components'],
          ['TypeScript', 'Types, interfaces and generics, without JSX'],
          ['HTML', 'Markup with its inline styles and scripts; text inside pre keeps its spaces'],
          ['CSS', 'Rules, media queries and custom properties'],
          ['JSON', 'Numbers and strings stay exactly as they are'],
        ]}
      />
    </ToolPage>
  );
};

export default CodeFormatter;
