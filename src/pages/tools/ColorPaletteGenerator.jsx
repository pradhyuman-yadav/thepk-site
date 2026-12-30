import { useState } from 'react';
import { CopyButton, ToolMessage, ToolNotes, ToolPage } from '../../components/ToolUi';
import { PALETTES, formatColor, makePalette, parseHex, readableOn } from '../../utils/color';
import { download } from '../../utils/download';

const asCss = (colors) => `:root {\n${colors.map((color, i) => `  --color-${i + 1}: ${color};\n`).join('')}}`;

const asJson = (paletteType, baseColor, colors) =>
  JSON.stringify(
    {
      paletteType,
      baseColor,
      colors: colors.map((hex, i) => ({ id: `color-${i + 1}`, hex, rgb: formatColor(hex, 'rgb'), hsl: formatColor(hex, 'hsl') })),
    },
    null,
    2
  );

const downloadSwatch = (paletteType, colors) => {
  const width = 200;
  const height = 120;
  const canvas = document.createElement('canvas');
  canvas.width = width * colors.length;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 12px Arial';
  ctx.textAlign = 'center';
  colors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(i * width, 0, width, height);
    ctx.fillStyle = readableOn(color);
    ctx.fillText(color, (i + 0.5) * width, height - 15);
  });
  download(canvas.toDataURL('image/png'), `${paletteType}-palette.png`);
};

const ColorPaletteGenerator = () => {
  const [paletteType, setPaletteType] = useState('complementary');
  const [input, setInput] = useState('#3498DB');
  const [format, setFormat] = useState('hex');

  const baseColor = parseHex(input);
  const colors = baseColor ? makePalette(paletteType, baseColor) : [];
  const { label, about } = PALETTES[paletteType];

  return (
    <ToolPage
      title="Color Palette Generator"
      intro="Pick a color and get five that go with it, based on the color wheel. The palette follows your choices as you make them."
    >
      <div className="tool-group">
        <label htmlFor="base-color">Base color, as hex</label>
        <div className="tool-row">
          <input
            type="color"
            className="tool-color-picker"
            value={(baseColor ?? '#000000').toLowerCase()}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            aria-label="Pick the base color"
          />
          <input
            type="text"
            id="base-color"
            className="tool-field"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="#3498DB"
            spellCheck={false}
            aria-invalid={!baseColor}
          />
        </div>
        <ToolMessage error={baseColor ? '' : 'Enter a hex color with 3 or 6 digits, such as #FFF or #3498DB.'} />
      </div>

      <div className="tool-group">
        <label htmlFor="palette-type">Palette type</label>
        <select id="palette-type" className="tool-field" value={paletteType} onChange={(e) => setPaletteType(e.target.value)}>
          {Object.entries(PALETTES).map(([id, palette]) => (
            <option key={id} value={id}>
              {palette.label}
            </option>
          ))}
        </select>
      </div>

      <div className="tool-group">
        <label htmlFor="color-format">Show and copy colors as</label>
        <select id="color-format" className="tool-field" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="hex">HEX</option>
          <option value="rgb">RGB</option>
          <option value="hsl">HSL</option>
        </select>
      </div>

      {baseColor && (
        <section className="tool-group">
          <h2>{label} palette</h2>
          <p>{about}</p>
          <div className="tool-swatches">
            {colors.map((color, i) => (
              <div key={i} className="tool-swatch">
                <div className="tool-swatch-color" style={{ backgroundColor: color }} />
                <code>{formatColor(color, format)}</code>
                <CopyButton text={formatColor(color, format)} what={formatColor(color, format)} />
              </div>
            ))}
          </div>
          <div className="tool-actions" role="group" aria-label="Export the palette">
            <CopyButton text={asCss(colors)} label="Copy as CSS" />
            <CopyButton text={asJson(paletteType, baseColor, colors)} label="Copy as JSON" />
            <button type="button" className="tool-btn" onClick={() => downloadSwatch(paletteType, colors)}>
              Download PNG
            </button>
          </div>
        </section>
      )}

      <ToolNotes title="Color Theory Explained" items={Object.values(PALETTES).map((palette) => [palette.label, palette.about])} />
    </ToolPage>
  );
};

export default ColorPaletteGenerator;
