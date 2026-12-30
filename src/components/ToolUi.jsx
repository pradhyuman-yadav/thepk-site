/** Building blocks shared by the pages under /tools. Styles are in styles/tools.css. */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { copyText } from '../utils/copyText';

export const ToolPage = ({ title, intro, children }) => (
  <div className="tool-page">
    <Link to="/tools" className="tool-btn">
      <span aria-hidden="true">←</span> Back to Tools
    </Link>
    <h1 className="tool-page-title">{title}</h1>
    <p>{intro}</p>
    {children}
  </div>
);

/** Closing notes: a heading and a list of [term, explanation]. */
export const ToolNotes = ({ title, intro, items }) => (
  <section className="tool-notes">
    <h2>{title}</h2>
    {intro && <p>{intro}</p>}
    <ul>
      {items.map(([term, text]) => (
        <li key={term}>
          <strong>{term}:</strong> {text}
        </li>
      ))}
    </ul>
  </section>
);

/**
 * Tells everyone, screen readers included, what happened. Keep it mounted and change its text:
 * a live region that arrives together with its message is often not read out.
 */
export const ToolMessage = ({ text = '', error = '' }) => (
  <div className="tool-message">
    <p role="status">{error ? '' : text}</p>
    <p role="alert">{error && `Error: ${error}`}</p>
  </div>
);

/** Copies `text`. `what` completes the button's name when the label alone is not clear. */
export const CopyButton = ({ text, label = 'Copy', what = '', disabled = false }) => {
  const [result, setResult] = useState('');
  const timer = useRef();
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    const copied = await copyText(text);
    setResult(copied ? 'Copied' : 'Copy failed');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setResult(''), 2500);
  };

  return (
    <span className="tool-copy">
      <button type="button" className="tool-btn" onClick={copy} disabled={disabled}>
        {result || label}
        {what && ' '}
        {what && <span className="visually-hidden">{what}</span>}
      </button>
      <span role="status" className="visually-hidden">
        {result === 'Copy failed' ? 'Copy failed. Select the text and copy it yourself.' : result}
      </span>
    </span>
  );
};

/** A row of buttons of which one is on. `options` is a list of [value, label]. */
export const ToggleGroup = ({ label, options, value, onChange }) => (
  <div className="tool-actions" role="group" aria-label={label}>
    {options.map(([option, text]) => (
      <button key={option} type="button" className="tool-btn" aria-pressed={option === value} onClick={() => onChange(option)}>
        {text}
      </button>
    ))}
  </div>
);

/** Buttons that fill in something to try. `examples` is a list of texts, or of [label, value]. */
export const Examples = ({ label = 'Examples', examples, onPick }) => (
  <div className="tool-actions" role="group" aria-label={label}>
    <span aria-hidden="true">{label}:</span>
    {examples.map((example) => {
      const [text, value] = Array.isArray(example) ? example : [example, example];
      return (
        <button key={text} type="button" className="tool-btn" onClick={() => onPick(value)}>
          {text}
        </button>
      );
    })}
  </div>
);

/** Items from useSavedItems. `describe` returns what to show for one of them. */
export const SavedList = ({ items, empty, describe, onLoad, onDelete }) => {
  const list = useRef(null);
  const remove = (id) => {
    onDelete(id);
    list.current.focus(); // the button that had the focus is about to go
  };
  return (
    <div ref={list} tabIndex={-1} className="tool-group" aria-label="Saved items" role="group">
      {items.length === 0 && <p>{empty}</p>}
      {items.map((item) => (
        <div key={item.id} className="tool-saved">
          <code>{describe(item)}</code>
          <small>{item.timestamp}</small>
          <div className="tool-actions">
            <button type="button" className="tool-btn" onClick={() => onLoad(item)}>
              Load <span className="visually-hidden">{describe(item)}</span>
            </button>
            <button type="button" className="tool-btn" onClick={() => remove(item.id)}>
              Delete <span className="visually-hidden">{describe(item)}</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
