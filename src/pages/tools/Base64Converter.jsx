import { useState } from 'react';
import { CopyButton, SavedList, ToggleGroup, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { decodeText, encodeText, imageFileName, parseImageUrl } from '../../utils/base64';
import { download } from '../../utils/download';
import { useSavedItems } from '../../utils/useSavedItems';

const MODES = {
  encode: { label: 'Encode Text', convert: encodeText, about: 'Turns text into standard Base64. Any language and symbol works.' },
  decode: { label: 'Decode Text', convert: decodeText, about: 'Turns Base64 back into text.' },
  encodeURL: {
    label: 'URL-Safe Encode',
    convert: (text) => encodeText(text, { urlSafe: true }),
    about: 'Uses - and _ instead of + and /, and leaves out the padding (=), so the result fits in a web address.',
  },
  decodeURL: { label: 'URL-Safe Decode', convert: decodeText, about: 'Turns URL-safe Base64 back into text.' },
};

const OLD_LIMIT = 50; // earlier versions of this page kept only this many characters

const cleanSaved = ({ id, mode, input, output, timestamp, complete }) => {
  if (!id || !Object.hasOwn(MODES, mode) || typeof input !== 'string' || typeof output !== 'string') return null;
  const cut = !complete && (input.length === OLD_LIMIT || output.length === OLD_LIMIT);
  return { id, mode, input, output, complete: !cut, timestamp: String(timestamp ?? '') };
};

const describeSaved = ({ mode, input }) => `${MODES[mode].label}: ${input.length > 80 ? `${input.slice(0, 80)}...` : input}`;

const TextConverter = ({ mode, setMode, input, setInput, result, setResult, saved }) => {
  const change = (text, nextMode = mode) => {
    setInput(text);
    setMode(nextMode);
    setResult({});
  };

  const convert = () => {
    try {
      setResult({ output: MODES[mode].convert(input), text: 'Done.' });
    } catch (error) {
      setResult({ error: error.message });
    }
  };

  const save = () =>
    setResult({
      output: result.output,
      ...(saved.add({ mode, input, output: result.output, complete: true })
        ? { text: 'Saved in this browser.' }
        : { error: 'Not saved: this browser has no storage left for this site, or blocks it.' }),
    });

  return (
    <>
      <div className="tool-group">
        <ToggleGroup
          label="Conversion"
          value={mode}
          onChange={(next) => change(input, next)}
          options={Object.entries(MODES).map(([id, { label }]) => [id, label])}
        />
        <p>{MODES[mode].about}</p>
      </div>
      <div className="tool-group">
        <label htmlFor="input-text">Input</label>
        <textarea
          id="input-text"
          className="tool-field"
          value={input}
          onChange={(e) => change(e.target.value)}
          placeholder={mode.startsWith('encode') ? 'Text to encode' : 'Base64 to decode'}
          spellCheck={false}
          rows={6}
        />
        <div className="tool-actions">
          <button type="button" className="tool-btn is-main" onClick={convert} disabled={!input}>
            {mode.startsWith('encode') ? 'Encode' : 'Decode'}
          </button>
          <button type="button" className="tool-btn" onClick={() => change('')}>
            Clear All
          </button>
        </div>
        <ToolMessage text={result.text} error={result.error} />
      </div>
      <div className="tool-group">
        <label htmlFor="output-text">Output</label>
        <textarea
          id="output-text"
          className="tool-field"
          value={result.output ?? ''}
          readOnly
          placeholder="The result will appear here"
          spellCheck={false}
          rows={6}
        />
        <div className="tool-actions">
          <CopyButton text={result.output} label="Copy Output" disabled={!result.output} />
          <button type="button" className="tool-btn" onClick={save} disabled={!result.output}>
            Save Conversion
          </button>
        </div>
      </div>
    </>
  );
};

const ImageConverter = () => {
  const [pasted, setPasted] = useState('');
  const [image, setImage] = useState({}); // { url, name } or { error }

  const readFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setImage({ error: `${file.name} is not an image.` });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage({ url: reader.result, name: file.name });
    reader.onerror = () => setImage({ error: `${file.name} could not be read.` });
    reader.readAsDataURL(file);
  };

  const showPasted = () => {
    const url = parseImageUrl(pasted);
    setImage(url ? { url, name: imageFileName(url) } : { error: 'Image data has to start with "data:image/", such as data:image/png;base64,' });
  };

  return (
    <>
      <div className="tool-group">
        <label htmlFor="image-input">Image to Base64</label>
        <input id="image-input" type="file" accept="image/*" className="tool-field" onChange={(e) => readFile(e.target.files[0])} />
      </div>
      <div className="tool-group">
        <label htmlFor="base64-input">Base64 to image</label>
        <textarea
          id="base64-input"
          className="tool-field"
          value={pasted}
          onChange={(e) => {
            setPasted(e.target.value);
            setImage({});
          }}
          placeholder="data:image/png;base64,..."
          spellCheck={false}
          rows={4}
        />
        <div className="tool-actions">
          <button type="button" className="tool-btn is-main" onClick={showPasted} disabled={!pasted.trim()}>
            Show Image
          </button>
        </div>
      </div>
      <ToolMessage text={image.url && `Image ready: ${image.name}`} error={image.error} />
      {image.url && (
        <div className="tool-group">
          <img
            src={image.url}
            alt="The converted file"
            className="tool-image"
            onError={() => setImage({ error: 'This data does not hold an image that this browser can show.' })}
          />
          <label htmlFor="image-output">Base64 of the image</label>
          <textarea id="image-output" className="tool-field" value={image.url} readOnly rows={5} />
          <div className="tool-actions">
            <CopyButton text={image.url} label="Copy Base64" />
            <button type="button" className="tool-btn" onClick={() => download(image.url, image.name)}>
              Download Image
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const Base64Converter = () => {
  const [tab, setTab] = useState('text');
  const [mode, setMode] = useState('encode');
  const [input, setInput] = useState('');
  const [result, setResult] = useState({}); // { output, text, error }
  const saved = useSavedItems('base64Conversions', cleanSaved);

  const load = (item) => {
    setMode(item.mode);
    setInput(item.input);
    setResult(
      item.complete
        ? { output: item.output, text: 'Loaded.' }
        : { text: `Loaded. This is an older entry: only the first ${OLD_LIMIT} characters were kept.` }
    );
    setTab('text');
  };

  return (
    <ToolPage
      title="Base64 Converter"
      intro="Turn text and images into Base64 and back, standard or URL-safe. Everything happens in your browser."
    >
      <ToggleGroup
        label="View"
        value={tab}
        onChange={setTab}
        options={[
          ['text', 'Text'],
          ['image', 'Images'],
          ['saved', `Saved (${saved.items.length})`],
        ]}
      />

      {tab === 'text' && <TextConverter {...{ mode, setMode, input, setInput, result, setResult, saved }} />}
      {tab === 'image' && <ImageConverter />}
      {tab === 'saved' && (
        <SavedList items={saved.items} empty="No saved conversions yet." describe={describeSaved} onLoad={load} onDelete={saved.remove} />
      )}

      <ToolNotes
        title="What Is Base64?"
        intro="Base64 writes any data, such as an image, with 64 plain characters, so that it survives in places that only accept text. The result is about a third longer than the original."
        items={[
          ['Email', 'Attachments travel as Base64'],
          ['Data URLs', 'Small images can sit inside HTML or CSS'],
          ['APIs', 'Files can be sent inside JSON'],
          ['Characters', 'A to Z, a to z, 0 to 9, + and /, with = to fill up the end'],
          ['URL-safe', 'Uses - for + and _ for /, without the = at the end'],
          ['Not encryption', 'Anyone can decode Base64. Do not use it to protect passwords or other secrets'],
        ]}
      />
    </ToolPage>
  );
};

export default Base64Converter;
