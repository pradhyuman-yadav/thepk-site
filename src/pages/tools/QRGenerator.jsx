import { useRef, useState } from 'react';
import { Examples, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { download } from '../../utils/download';
import { makeQrCode } from '../../utils/qrCode';

const EXAMPLES = [
  'https://thepk.in',
  'Hello World!',
  'mailto:example@email.com',
  'tel:+1234567890',
  'WIFI:T:WPA;S:MyNetwork;P:password123;;',
];

const QRGenerator = () => {
  const [text, setText] = useState('');
  const [size, setSize] = useState(300);
  const [result, setResult] = useState({}); // from makeQrCode, or { error }
  const run = useRef(0); // a code that is ready after the input changed is dropped

  const change = (nextText, nextSize = size) => {
    run.current += 1;
    setText(nextText);
    setSize(nextSize);
    setResult({});
  };

  // Made in the browser: codes often hold passwords, so the text never leaves the page
  const generate = async () => {
    run.current += 1;
    const thisRun = run.current;
    const next = await makeQrCode(text, size).catch(() => ({ error: 'This text is too long for a QR code.' }));
    if (run.current === thisRun) setResult(next);
  };

  const describe = () => {
    if (!result.url) return '';
    const made = `QR code made, ${result.size} by ${result.size} pixels.`;
    return result.raised ? `${made} That is larger than you asked for: with this much text, a smaller code would be hard to scan.` : made;
  };

  return (
    <ToolPage
      title="QR Code Generator"
      intro="Make QR codes for links, text, contacts and WiFi logins. Codes are made in your browser and nothing you type is sent anywhere."
    >
      <div className="tool-group">
        <label htmlFor="text">Text or link</label>
        <textarea
          id="text"
          className="tool-field"
          value={text}
          onChange={(e) => change(e.target.value)}
          placeholder="https://example.com"
          rows={4}
        />
        <Examples examples={EXAMPLES} onPick={(example) => change(example)} />
      </div>

      <div className="tool-group">
        <label htmlFor="size">Largest size: {size} pixels</label>
        <input type="range" id="size" min="100" max="800" step="10" value={size} onChange={(e) => change(text, Number(e.target.value))} />
      </div>

      <div className="tool-actions">
        <button type="button" className="tool-btn is-main generate-button" onClick={generate} disabled={!text.trim()}>
          Generate QR Code
        </button>
        <button type="button" className="tool-btn" onClick={() => change('')}>
          Clear All
        </button>
      </div>

      <div className="tool-group">
        <ToolMessage text={describe()} error={result.error} />
        {result.url && (
          <>
            <img src={result.url} alt={`QR code for: ${text.slice(0, 100)}`} className="tool-image qr-image" width={result.size} height={result.size} />
            <div className="tool-actions">
              <button type="button" className="tool-btn download-button" onClick={() => download(result.url, 'qrcode.png')}>
                Download PNG
              </button>
            </div>
          </>
        )}
      </div>

      <ToolNotes
        title="What a QR Code Can Hold"
        items={[
          ['Link', 'https://example.com'],
          ['Email', 'mailto:name@example.com'],
          ['Phone', 'tel:+1234567890'],
          ['Text message', 'sms:+1234567890'],
          ['WiFi', 'WIFI:T:WPA;S:NetworkName;P:Password;;'],
          ['Contact', 'A vCard, starting with BEGIN:VCARD'],
          ['Plain text', 'Anything else. Shorter text makes a code that is easier to scan'],
        ]}
      />
    </ToolPage>
  );
};

export default QRGenerator;
