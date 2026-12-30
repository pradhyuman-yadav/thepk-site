// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildHeaders, buildUrl, sendRequest } from '../../src/utils/apiRequest.js';
import { decodeText, encodeText, imageFileName, parseImageUrl } from '../../src/utils/base64.js';
import { PALETTES, formatColor, hexToHsl, makePalette, parseHex, readableOn } from '../../src/utils/color.js';
import { buildCommitMessage } from '../../src/utils/commitMessage.js';
import { LANGUAGES, formatCode } from '../../src/utils/formatCode.js';
import { checkJson, duplicateKeys, formatJson, minifyJson } from '../../src/utils/jsonText.js';
import { passwordStrength } from '../../src/utils/passwordStrength.js';
import { makeQrCode } from '../../src/utils/qrCode.js';
import { MAX_LISTED, runRegex } from '../../src/utils/regexRun.js';
import { generateTotp, parseTotpInput, secondsLeft } from '../../src/utils/totp.js';

vi.setConfig({ testTimeout: 15_000 }); // Prettier takes a while to load on a busy machine

describe('commit messages', () => {
  const message = (text, type) => buildCommitMessage(text, type).message;

  it.each([
    ['Fix login bug in UserAPI (JIRA-42)', 'fix: Fix login bug in UserAPI (JIRA-42)'],
    ['Add user authentication system', 'feat: Add user authentication system'],
    ['Update API documentation', 'docs: Update API documentation'],
    ['Refactor database connection logic', 'refactor: Refactor database connection logic'],
    ['Add unit tests for payment module', 'test: Add unit tests for payment module'],
    ['Bump react to 19.2', 'build: Bump react to 19.2'],
  ])('guesses the type of "%s" and keeps its case', (text, expected) => {
    expect(message(text)).toBe(expected);
  });

  it('keeps an existing prefix, and lets a picked type replace it', () => {
    expect(message('feat: Add X')).toBe('feat: Add X');
    expect(message('fix(api)!: Drop v1')).toBe('fix(api)!: Drop v1');
    expect(message('feat(ui): Add X', 'chore')).toBe('chore(ui): Add X');
  });

  it('puts more lines in the body, and is empty without a description', () => {
    expect(message('Add X\nBecause of Y')).toBe('feat: Add X\n\nBecause of Y');
    expect(message('  ')).toBe('');
    expect(message('feat: ')).toBe('');
  });
});

describe('JSON as text', () => {
  it('keeps numbers, repeated keys and strings exactly', () => {
    const text = '{"id":12345678901234567890,"big":1e999,"p":1.0,"id":-0,"s":"a, {b}: \\"c\\" \\\\"}';
    expect(minifyJson(formatJson(text))).toBe(text);
    expect(formatJson(text)).toContain('  "id": 12345678901234567890,\n');
    expect(duplicateKeys(formatJson(text))).toEqual([{ key: 'id', line: 5 }]);
  });

  it('indents like JSON.stringify', () => {
    const value = { a: [], b: {}, c: [1, [2, { d: null }]], 'e:f': 'x' };
    expect(formatJson(JSON.stringify(value))).toBe(JSON.stringify(value, null, 2));
    expect(formatJson(' "x" ')).toBe('"x"');
  });

  it('only counts keys as repeated within one object, however they are written', () => {
    expect(duplicateKeys('[{"a":1},{"a":{"a":2}}]')).toEqual([]);
    expect(duplicateKeys('{"a":1,"\\u0061":2}')).toEqual([{ key: 'a', line: 1 }]);
  });

  it.each([
    ['{\n "a": 1,\n "b": oops\n}', 3, 7, 'oops is not a JSON value'],
    ['{"a":1,}', 1, 8, 'comma before }'],
    ['[1 2]', 1, 4, 'Expected a comma'],
    ['{"a" 1}', 1, 6, 'Expected a colon'],
    ["{'a':1}", 1, 2, 'double quotes'],
    ['{a:1}', 1, 2, 'key in double quotes'],
    ['{"a":}', 1, 6, 'value is missing'],
    ['{"a":1', 1, 7, 'ends too early'],
    ['["a\n"]', 1, 2, 'no closing quote'],
    ['["a', 1, 2, 'no closing quote'],
    ['["\\x"]', 1, 2, 'bad escape'],
    ['{} {}', 1, 4, 'Nothing may follow'],
    ['[1}', 1, 3, 'closes nothing'],
    ['[01]', 1, 2, 'not a JSON value'],
    ['[1,\u00a02]', 1, 4, 'not a JSON value'],
  ])('finds the error in %j', (text, line, column, message) => {
    expect(checkJson(text)).toEqual({ line, column, message: expect.stringContaining(message) });
  });

  it('accepts valid JSON and refuses to indent extreme nesting', () => {
    expect(checkJson('{"a":[1,true,null,"x"]}')).toBeNull();
    const deep = '['.repeat(5000) + ']'.repeat(5000);
    expect(() => formatJson(deep)).toThrow('500 levels');
    expect(minifyJson(deep)).toBe(deep);
  });
});

describe('Base64', () => {
  it('matches Node, standard and URL-safe, and reads both back', () => {
    for (const text of ['', ' a ', 'héé 😀 漢字', '>>>???', '\ufeffx']) {
      expect(encodeText(text)).toBe(Buffer.from(text).toString('base64'));
      expect(encodeText(text, { urlSafe: true })).toBe(Buffer.from(text).toString('base64url'));
      expect(decodeText(encodeText(text))).toBe(text);
      expect(decodeText(encodeText(text, { urlSafe: true }))).toBe(text);
    }
  });

  it('reads line-wrapped input', () => {
    expect(decodeText('aGVs\nbG8g\r\nd29y bGQ')).toBe('hello world');
  });

  it('tells wrong input, incomplete input and binary data apart', () => {
    expect(() => decodeText('a$b=')).toThrow('not Base64');
    expect(() => decodeText('aGVsb')).toThrow('incomplete');
    expect(() => decodeText('/9j/4A==')).toThrow('4 bytes of binary data');
  });

  it('recognises images and names them by their type', () => {
    expect(parseImageUrl(' data:image/png;base64,iVBO\nRw0K ')).toBe('data:image/png;base64,iVBORw0K');
    expect(parseImageUrl('iVBORw0K')).toBeNull();
    expect(parseImageUrl('data:text/html,x')).toBeNull();
    expect(imageFileName('data:image/jpeg;base64,x')).toBe('image.jpg');
    expect(imageFileName('data:image/svg+xml,x')).toBe('image.svg');
  });
});

describe('colors', () => {
  it('normalises hex colors and rejects the rest', () => {
    expect(parseHex('#fff')).toBe('#FFFFFF');
    expect(parseHex(' 3498db ')).toBe('#3498DB');
    for (const bad of ['', 'red', '#ff', '#12345678', '#ggg']) expect(parseHex(bad)).toBeNull();
  });

  it('makes five valid colors that include the base, for every type', () => {
    for (const type of Object.keys(PALETTES)) {
      for (const base of ['#3498DB', '#FFFFFF', '#000000', '#FF0000']) {
        const colors = makePalette(type, base);
        expect(colors).toHaveLength(5);
        expect(colors).toContain(base);
        for (const color of colors) expect(color).toMatch(/^#[0-9A-F]{6}$/);
      }
    }
    expect(makePalette('triadic', '#FF0000').slice(0, 3)).toEqual(['#FF0000', '#00FF00', '#0000FF']);
    expect(makePalette('complementary', '#FF0000')[3]).toBe('#00FFFF');
    expect(makePalette('analogous', '#FF0000').map((c) => hexToHsl(c)[0])).toEqual([330, 0, 30, 300, 60]);
  });

  it('writes RGB and HSL and picks readable text', () => {
    expect(formatColor('#3498DB', 'rgb')).toBe('rgb(52, 152, 219)');
    expect(formatColor('#3498DB', 'hsl')).toBe('hsl(204, 70%, 53%)');
    expect([readableOn('#000080'), readableOn('#FFFF00')]).toEqual(['#FFFFFF', '#000000']);
  });
});

describe('regex', () => {
  const run = (pattern, flags, text, replacement = '') => runRegex({ pattern, flags, text, replacement });

  it('steps past empty matches', () => {
    expect(run('a*', 'g', 'baac').matches.map((m) => [m.index, m.text])).toEqual([[0, ''], [1, 'aa'], [3, ''], [4, '']]);
    expect(run('^', 'g', 'abc').count).toBe(1);
    expect(run('x*', 'gu', '😀').count).toBe(2);
  });

  it('counts everything but lists only the first matches', () => {
    const result = run('a', 'g', 'a'.repeat(50_000));
    expect(result.count).toBe(50_000);
    expect(result.matches).toHaveLength(MAX_LISTED);
  });

  it('reports groups, and only the first match without g', () => {
    expect(run('(?<y>\\d+)(x)?', '', '12 34').matches).toEqual([
      { text: '12', index: 0, groups: [['$1', '12'], ['$2', undefined], ['$<y>', '12']] },
    ]);
  });

  it('replaces like JavaScript does, also to nothing', () => {
    expect(run('a', '', 'aXaX', 'b').replaced).toBe('bXaX');
    expect(run('a', 'g', 'aXaX', 'b').replaced).toBe('bXbX');
    expect(run('.', 'g', 'abc').replaced).toBe('');
    expect(run(' ', 'g', '   ').count).toBe(3);
    expect(run('a', 'g', 'a'.repeat(2000), 'b'.repeat(1000)).replaced).toBeNull();
  });

  it('returns pattern and flag errors', () => {
    expect(run('(', 'g', 'x').error).toMatch(/regular expression/i);
    expect(run('a', 'gg', 'x').error).toMatch(/flags/i);
  });
});

describe('API requests', () => {
  it('requires a full https address, or http on localhost', () => {
    for (const bad of ['example.com/users', 'not a url', '', '/api']) expect(() => buildUrl(bad)).toThrow('https://');
    expect(() => buildUrl('ftp://a.test')).toThrow('Only https://');
    expect(() => buildUrl('http://a.test')).toThrow('cannot call http://');
    expect(() => buildUrl('https://u:p@a.test')).toThrow('Authorization');
    expect(buildUrl(' http://localhost:3000/x ')).toBe('http://localhost:3000/x');
  });

  it('adds parameters before the fragment and keeps empty values', () => {
    const params = [{ key: 'a b', value: 'c&d' }, { key: 'e', value: '' }, { key: '', value: 'dropped' }];
    expect(buildUrl('https://a.test/x#frag', params)).toBe('https://a.test/x?a%20b=c%26d&e=#frag');
    expect(buildUrl('https://a.test/?q&r=%20', params.slice(1))).toBe('https://a.test/?q&r=%20&e=');
  });

  it('marks JSON bodies as JSON unless a type is set', () => {
    expect(buildHeaders([], '{"a":1}').get('content-type')).toBe('application/json');
    expect(buildHeaders([], 'plain').has('content-type')).toBe(false);
    expect(buildHeaders([{ key: 'content-type', value: 'text/x' }], '{}').get('content-type')).toBe('text/x');
    expect(() => buildHeaders([{ key: 'bad name', value: 'x' }])).toThrow('"bad name"');
  });

  const request = { url: 'https://a.test/', method: 'GET', headers: [], params: [], body: '' };
  const answer = (body, init) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, init));

  it('shows status and body even when JSON is broken or empty', async () => {
    answer('<html>oops', { status: 500, headers: { 'content-type': 'application/json' } });
    expect(await sendRequest(request)).toMatchObject({ status: '500', body: '<html>oops', size: 10 });
    answer('', { status: 201, statusText: 'Created', headers: { 'content-type': 'application/json' } });
    expect(await sendRequest(request)).toMatchObject({ status: '201 Created', body: '', size: 0 });
  });

  it('counts real bytes and keeps numbers', async () => {
    answer('héé😀');
    expect((await sendRequest(request)).size).toBe(9);
    answer('{"id":12345678901234567890,"p":1.0}');
    expect((await sendRequest(request)).body).toBe('{\n  "id": 12345678901234567890,\n  "p": 1.0\n}');
  });

  it('explains blocked requests', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(sendRequest(request)).rejects.toThrow('CORS');
  });
});

describe('code formatter', () => {
  it('leaves strings, comments and templates alone', async () => {
    const out = await formatCode('const s = "a; b, {c}"; // go; stop()\nconst t=`x;  {y}`', 'javascript');
    expect(out).toBe('const s = "a; b, {c}"; // go; stop()\nconst t = `x;  {y}`;\n');
  });

  it('keeps data URLs in CSS and spaces in pre', async () => {
    expect(await formatCode('a{background:url(data:image/png;base64,AA==)}', 'css')).toContain('url(data:image/png;base64,AA==)');
    expect(await formatCode('<div><pre>a\n   b</pre></div>', 'html')).toContain('<pre>\na\n   b</pre');
  });

  it('formats every example with indentation', async () => {
    for (const [id, { example }] of Object.entries(LANGUAGES)) {
      const out = await formatCode(example, id);
      expect(out, id).not.toBe(example);
      if (id !== 'json') expect(out, id).toMatch(/\n {2}\S/);
    }
  });

  it('says where code is broken', async () => {
    await expect(formatCode('let a = ;', 'javascript')).rejects.toThrow('Line 1, column 9: Unexpected token');
  });
});

describe('passwords, QR codes and 2FA', () => {
  it('rates passwords by the guesses they take', () => {
    expect(passwordStrength(4, 88).level).toBe('Weak');
    expect(passwordStrength(10, 88).level).toBe('Medium');
    expect(passwordStrength(50, 26).level).toBe('Strong');
  });

  it('never makes QR modules smaller than 4 pixels', async () => {
    expect(await makeQrCode('hi', 300)).toMatchObject({ size: 290, raised: false });
    const long = await makeQrCode('x'.repeat(300), 100);
    expect(long.raised).toBe(true);
    expect(long.size % 4).toBe(0);
    await expect(makeQrCode('x'.repeat(5000), 100)).rejects.toThrow();
  });

  it('reads otpauth links and refuses what it cannot do', () => {
    const link = 'otpauth://totp/Acme:me%40a.test?secret=jbswy3dpehpk3pxp&issuer=Acme&digits=8&period=60&algorithm=SHA256';
    expect(parseTotpInput(link)).toEqual({ secret: 'jbswy3dpehpk3pxp', digits: 8, period: 60, algorithm: 'SHA-256' });
    expect(parseTotpInput('JBSW Y3DP')).toMatchObject({ digits: 6, period: 30, algorithm: 'SHA-1' });
    expect(parseTotpInput('otpauth://hotp/a?secret=JBSWY3DP').error).toContain('HOTP');
    expect(parseTotpInput('otpauth://totp/a').error).toContain('no secret');
    expect(parseTotpInput('otpauth://totp/a?secret=JBSWY3DP&algorithm=MD5').error).toContain('not supported');
    expect(parseTotpInput('018').error).toContain('not a valid key');
  });

  it('matches RFC 6238 for SHA-256 and SHA-512', async () => {
    const key = (length) => Buffer.from('1234567890'.repeat(7).slice(0, length));
    const base32 = (bytes) => {
      const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
      return bits.match(/.{1,5}/g).map((b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(b.padEnd(5, '0'), 2)]).join('');
    };
    expect(await generateTotp(base32(key(32)), 59_000, 8, 30, 'SHA-256')).toBe('46119246');
    expect(await generateTotp(base32(key(64)), 59_000, 8, 30, 'SHA-512')).toBe('90693936');
    expect(secondsLeft(59_000, 60)).toBe(1);
  });
});
