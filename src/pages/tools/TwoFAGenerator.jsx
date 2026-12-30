import { useEffect, useState } from 'react';
import { CopyButton, Examples, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { randomString } from '../../utils/secureRandom';
import { BASE32_ALPHABET, STEP_SECONDS, generateTotp, parseTotpInput, secondsLeft } from '../../utils/totp';

const EXAMPLES = ['JBSWY3DPEHPK3PXP', 'MFRGG43FMZQXEZLT', 'KRSXG5CTMVRXEZLU'];
const isLink = (text) => /^\s*otpauth:/i.test(text);

const TwoFAGenerator = () => {
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const { secret, digits, period = STEP_SECONDS, algorithm, error } = input.trim() ? parseTotpInput(input) : {};
  const timeLeft = secondsLeft(now, period);

  // Recompute when the key changes and at every tick; codes are made in the browser
  useEffect(() => {
    let active = true;
    const update = async () => {
      const time = Date.now();
      const next = secret ? await generateTotp(secret, time, digits, period, algorithm) : '';
      if (!active) return;
      setNow(time);
      setCode(next);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [secret, digits, period, algorithm]);

  const change = (text) => setInput(isLink(text) ? text : text.toUpperCase());

  return (
    <ToolPage
      title="2FA Code Generator"
      intro="Get the current two-factor code (TOTP) for a secret key. Paste the key, or the otpauth:// link behind a 2FA QR code. Everything stays in your browser."
    >
      <div className="tool-group">
        <label htmlFor="secret">Secret key or otpauth:// link</label>
        <input
          type="text"
          id="secret"
          className="tool-field"
          value={input}
          onChange={(e) => change(e.target.value)}
          placeholder="Your secret key"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={Boolean(error)}
        />
        <div className="tool-actions">
          <CopyButton text={secret} label="Copy Key" disabled={!secret} />
          <button type="button" className="tool-btn generate-button" onClick={() => setInput(randomString(32, BASE32_ALPHABET))}>
            Generate New Secret
          </button>
          <button type="button" className="tool-btn" onClick={() => setInput('')}>
            Clear
          </button>
        </div>
        <Examples label="Example keys" examples={EXAMPLES} onPick={setInput} />
        <ToolMessage
          text={secret && isLink(input) ? `Read from the link: ${digits} digits, a new code every ${period} seconds, ${algorithm}.` : ''}
          error={error}
        />
      </div>

      <div className="tool-group">
        <label htmlFor="code">Current code</label>
        {/* Not a live region: it would read out a new code every 30 seconds */}
        <output id="code" className="tool-code code-text" aria-live="off">
          {code || '------'}
        </output>
        {/* Changes every second: the background keeps clear of the whole area and need not follow it */}
        <div className="tool-countdown-area" data-backdrop-block="">
          <div className="tool-countdown" style={{ width: `${(timeLeft / period) * 100}%` }} />
          <p>{timeLeft} seconds left</p>
        </div>
        <div className="tool-actions">
          <CopyButton text={code} label="Copy Code" disabled={!code} />
        </div>
      </div>

      <ToolNotes
        title="How 2FA Works"
        items={[
          ['Shared key', 'You and the service hold the same secret key, written in Base32'],
          ['Time', 'The key and the current time make the code (TOTP), so your clock has to be right'],
          ['New codes', 'Most services use 6 digits, a new code every 30 seconds and HMAC-SHA1. A link can ask for others'],
          ['Compatibility', 'Gives the same codes as Google Authenticator, Authy and other 2FA apps'],
          ['Care', 'Anyone with the key can make your codes. Keep it as safe as a password'],
        ]}
      />
    </ToolPage>
  );
};

export default TwoFAGenerator;
