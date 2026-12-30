import { useState } from 'react';
import { CopyButton, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { passwordStrength } from '../../utils/passwordStrength';
import { randomFromSets } from '../../utils/secureRandom';

const SETS = [
  ['uppercase', 'Uppercase letters (A to Z)', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
  ['lowercase', 'Lowercase letters (a to z)', 'abcdefghijklmnopqrstuvwxyz'],
  ['numbers', 'Numbers (0 to 9)', '0123456789'],
  ['symbols', 'Symbols (such as !@#$%^&*)', '!@#$%^&*()_+-=[]{}|;:,.<>?'],
];

const PasswordGenerator = () => {
  const [length, setLength] = useState(12);
  const [chosen, setChosen] = useState(SETS.map(([id]) => id));
  const [excludeSimilar, setExcludeSimilar] = useState(false);
  const [result, setResult] = useState({}); // { password, strength } or { error }

  const toggle = (id) => setChosen(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);

  const generate = () => {
    const sets = SETS.filter(([id]) => chosen.includes(id)).map(([, , chars]) =>
      excludeSimilar ? chars.replace(/[0O1lI|]/g, '') : chars
    );
    if (!sets.length) {
      setResult({ error: 'Choose at least one kind of character.' });
      return;
    }
    setResult({ password: randomFromSets(length, sets), strength: passwordStrength(length, sets.join('').length) });
  };

  return (
    <ToolPage
      title="Password Generator"
      intro="Make a random password in your browser. It is not sent or stored anywhere."
    >
      <div className="tool-group">
        <label htmlFor="length">Length: {length} characters</label>
        <input type="range" id="length" min="4" max="50" value={length} onChange={(e) => setLength(Number(e.target.value))} />
      </div>

      <div className="tool-group" role="group" aria-label="Characters to use">
        {SETS.map(([id, label]) => (
          <label key={id} className="tool-check">
            <input type="checkbox" checked={chosen.includes(id)} onChange={() => toggle(id)} />
            {label}
          </label>
        ))}
        <label className="tool-check">
          <input type="checkbox" checked={excludeSimilar} onChange={(e) => setExcludeSimilar(e.target.checked)} />
          Leave out characters that look alike (0, O, 1, l, I, |)
        </label>
      </div>

      <div className="tool-actions">
        <button type="button" className="tool-btn is-main generate-button" onClick={generate}>
          Generate Password
        </button>
        <button type="button" className="tool-btn" onClick={() => setResult({})}>
          Clear
        </button>
      </div>

      <div className="tool-group">
        <label htmlFor="password">Your password</label>
        <input
          type="text"
          id="password"
          className="tool-field"
          value={result.password ?? ''}
          readOnly
          placeholder="Your password will appear here"
          spellCheck={false}
        />
        <div className="tool-actions">
          <CopyButton text={result.password} what="password" disabled={!result.password} />
        </div>
        <ToolMessage
          text={result.strength ? `Password made. Strength: ${result.strength.level}, about ${result.strength.bits} bits.` : ''}
          error={result.error}
        />
      </div>

      <ToolNotes
        title="Password Security Tips"
        items={[
          ['Length', 'Matters most. Use at least 12 characters, and more if the site allows it'],
          ['Variety', 'Mixing kinds of characters makes each one harder to guess'],
          ['Strength', 'Each extra bit doubles the number of guesses needed. Below 50 bits is weak, from 75 bits is strong'],
          ['Uniqueness', 'Use a different password for every account'],
          ['Changes', 'Change a password when a site reports a breach or someone else has seen it'],
          ['Storage', 'Keep passwords in a password manager'],
        ]}
      />
    </ToolPage>
  );
};

export default PasswordGenerator;
