// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTES } from '../../src/routes.js';
import { STATIC_ROUTES } from '../../src/seo/siteMeta.js';
import { convertRichTextToHTML } from '../../src/utils/richTextConverter.js';
import { randomFromSets, randomInt } from '../../src/utils/secureRandom.js';
import { decodeBase32, generateTotp, secondsLeft } from '../../src/utils/totp.js';

const doc = (...content) => ({ type: 'doc', content });
const text = (value, ...marks) => ({ type: 'text', text: value, marks });

describe('article text cannot add markup', () => {
  it('escapes text, attributes and code', () => {
    const html = convertRichTextToHTML(
      doc(
        { type: 'paragraph', content: [text('<img src=x onerror=alert(1)> & "q"', { type: 'bold' })] },
        { type: 'codeBlock', attrs: { language: '"><script>' }, content: [text('<script>x</script>')] },
        { type: 'image', attrs: { src: 'https://x.test/a.png"onload="x', alt: '"><script>' } }
      )
    );
    expect(html).toContain('<strong>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;</strong>');
    expect(html).not.toMatch(/<script|<img src=x|"onload="/);
  });

  it('drops links that are not web, mail or same-site addresses', () => {
    const link = (href) => convertRichTextToHTML(doc({ type: 'paragraph', content: [text('a', { type: 'link', attrs: { href } })] }));
    for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', '//evil.test', undefined]) expect(link(bad)).toContain('href="#"');
    expect(link('https://a.test/?a=1&b=2')).toContain('href="https://a.test/?a=1&amp;b=2"');
    expect(link('mailto:a@b.test')).toContain('href="mailto:a@b.test"');
  });

  it('turns markup in plain-string content into text', () => {
    expect(convertRichTextToHTML('<p>Hi</p><script>x()</script>')).not.toMatch(/<script/);
  });

  it('leaves the page title as the only h1', () => {
    expect(convertRichTextToHTML(doc({ type: 'heading', attrs: { level: 1 }, content: [text('T')] }))).toBe('<h2>T</h2>');
  });
});

describe('no credentials in browser code', () => {
  const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name));
  it('keeps secrets, keys and internal hosts out of src/', () => {
    for (const file of files('src').filter((f) => /\.(js|jsx)$/.test(f))) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/client_secret|CLIENT_SECRET|x-api-key|api\.thepk\.in|portainer\.thepk\.in|proxy\.thepk\.in/i);
    }
  });
});

describe('secureRandom', () => {
  it('covers the whole range and stays inside it', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => randomInt(10)));
    expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(() => randomInt(0)).toThrow(RangeError);
  });

  it('uses every chosen character type', () => {
    for (let i = 0; i < 200; i += 1) {
      const value = randomFromSets(8, ['ABC', 'abc', '123', '!?']);
      expect(value).toHaveLength(8);
      for (const set of [/[ABC]/, /[abc]/, /[123]/, /[!?]/]) expect(value).toMatch(set);
    }
    expect(randomFromSets(2, ['A', 'b', '1'])).toHaveLength(2);
  });
});

describe('totp', () => {
  // RFC 6238 appendix B, SHA-1, secret "12345678901234567890"
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches the RFC at %i seconds', async (time, code) => {
    expect(await generateTotp(secret, time * 1000, 8)).toBe(code);
    expect(await generateTotp(secret, time * 1000)).toBe(code.slice(-6));
  });

  it('accepts spaces, dashes, case and padding, and rejects bad keys', async () => {
    expect(await generateTotp('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq==', 59000)).toBe('287082');
    for (const bad of ['', 'not a key!', '0189']) expect(decodeBase32(bad)).toBeNull();
    expect(await generateTotp('0189')).toBeNull();
    expect(secondsLeft(59_000)).toBe(1);
  });
});

describe('routes', () => {
  it('match the pages the server knows about', () => {
    const paths = ROUTES.map((r) => r.path).filter((p) => !/[:*]/.test(p));
    expect(paths.sort()).toEqual(Object.keys(STATIC_ROUTES).sort());
  });
});
