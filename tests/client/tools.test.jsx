import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import APITester from '../../src/pages/tools/APITester.jsx';
import Base64Converter from '../../src/pages/tools/Base64Converter.jsx';
import CodeFormatter from '../../src/pages/tools/CodeFormatter.jsx';
import ColorPaletteGenerator from '../../src/pages/tools/ColorPaletteGenerator.jsx';
import GitCommitGenerator from '../../src/pages/tools/GitCommitGenerator.jsx';
import JsonValidator from '../../src/pages/tools/JsonValidator.jsx';
import PasswordGenerator from '../../src/pages/tools/PasswordGenerator.jsx';
import QRGenerator from '../../src/pages/tools/QRGenerator.jsx';
import RegexBuilder from '../../src/pages/tools/RegexBuilder.jsx';
import TwoFAGenerator from '../../src/pages/tools/TwoFAGenerator.jsx';
import { formatCode } from '../../src/utils/formatCode.js';
import { runRegex } from '../../src/utils/regexRun.js';

// Loading Prettier or a busy machine can take longer than the default second
configure({ asyncUtilTimeout: 8000 });

const show = (Page) => render(createElement(MemoryRouter, null, createElement(Page)));
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const alertText = () => screen.getAllByRole('alert').map((el) => el.textContent).join('');

let writeText;
let workers;
beforeEach(() => {
  writeText = vi.fn().mockResolvedValue();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  workers = [];
  vi.stubGlobal('Worker', class {
    constructor() {
      workers.push(this);
      this.terminate = vi.fn();
      setTimeout(() => this.onmessage?.({ data: 'ready' }));
    }
    postMessage(job) {
      if (job.pattern !== 'slow') setTimeout(() => this.onmessage?.({ data: runRegex(job) }));
    }
  });
});

vi.setConfig({ testTimeout: 15_000 });

describe('every tool page', () => {
  it.each([APITester, Base64Converter, CodeFormatter, ColorPaletteGenerator, GitCommitGenerator, JsonValidator, PasswordGenerator, QRGenerator, RegexBuilder, TwoFAGenerator].map((Page) => [Page.name, Page]))(
    '%s names its fields, has live regions and uses no dashes',
    (_, Page) => {
      const { container } = show(Page);
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      for (const field of container.querySelectorAll('input, select, textarea')) {
        expect(field.labels.length > 0 || field.hasAttribute('aria-label'), field.outerHTML).toBe(true);
      }
      expect(container.querySelector('[role=status]')).not.toBeNull();
      expect(container.querySelector('[role=alert]')).not.toBeNull();
      expect(container.textContent).not.toMatch(/[\u2013\u2014]|\{'n/);
    }
  );
});

describe('saved lists', () => {
  const pages = [['apiRequests', APITester], ['savedRegex', RegexBuilder], ['base64Conversions', Base64Converter]];

  it.each(pages)('%s survives broken storage', (key, Page) => {
    for (const bad of ['{oops', '{"a":1}', '[null]', '[{"id":1}]', '[{"id":1,"mode":"toString","input":"a","output":"b"}]']) {
      localStorage.setItem(key, bad);
      const { unmount } = show(Page);
      press('Saved (0)');
      expect(screen.getByText(/^No saved/)).toBeInTheDocument();
      unmount();
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    show(Page);
    expect(screen.getByRole('button', { name: 'Saved (0)' })).toBeInTheDocument();
  });

  it('says so when there is no room to save', () => {
    show(RegexBuilder);
    type('Pattern and flags', 'a');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    press('Save Pattern');
    expect(alertText()).toContain('not saved');
    expect(screen.getByRole('button', { name: 'Saved (0)' })).toBeInTheDocument();
  });

  it('keeps a saved request as it was when the open one is edited', () => {
    show(APITester);
    type('Request URL', 'https://a.test/');
    type('Header 1 name', 'X-A');
    type('Header 1 value', 'ONE');
    press('Save Request');
    type('Header 1 value', 'TWO');
    press('Save Request');
    const values = () => JSON.parse(localStorage.getItem('apiRequests')).map((r) => r.headers[0].value);
    expect(values()).toEqual(['TWO', 'ONE']);
    press('Saved (2)');
    fireEvent.click(screen.getAllByRole('button', { name: /^Load/ })[1]);
    expect(screen.getByLabelText('Header 1 value')).toHaveValue('ONE');
    expect(screen.getByText(/plain text, including headers such as Authorization/)).toBeInTheDocument();
  });

  it('stores conversions in full and loads them again', () => {
    show(Base64Converter);
    const long = 'abc '.repeat(50);
    type('Input', long);
    press('Encode');
    press('Save Conversion');
    press('Clear All');
    press('Saved (1)');
    press(/^Load/);
    expect(screen.getByLabelText('Input')).toHaveValue(long);
    expect(screen.getByLabelText('Output')).toHaveValue(btoa(long));
  });

  it('explains entries that an older version cut short', () => {
    localStorage.setItem('base64Conversions', JSON.stringify([{ id: 1, mode: 'encode', input: 'a'.repeat(50), output: 'b'.repeat(50) }]));
    show(Base64Converter);
    press('Saved (1)');
    press(/^Load/);
    expect(screen.getByText(/only the first 50 characters/)).toBeInTheDocument();
    expect(screen.getByLabelText('Output')).toHaveValue('');
  });
});

describe('copying', () => {
  it('reports success only when it worked', async () => {
    show(PasswordGenerator);
    press('Generate Password');
    press('Copy password');
    expect(await screen.findByRole('button', { name: 'Copied password' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(screen.getByLabelText('Your password').value);
    writeText.mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    fireEvent.click(screen.getByRole('button', { name: 'Copied password' }));
    expect(await screen.findByText(/Copy failed. Select/)).toBeInTheDocument();
  });

  it('copies the color of its own swatch', () => {
    show(ColorPaletteGenerator);
    press('Copy #3498DB');
    expect(writeText).toHaveBeenCalledWith('#3498DB');
    expect(screen.getAllByRole('button', { name: /^Copy #/ })).toHaveLength(5);
  });
});

describe('results follow the input', () => {
  it('JSON: a change clears the old verdict, and minify reports errors', () => {
    show(JsonValidator);
    type('Your JSON', '{"id":12345678901234567890}');
    press('Validate JSON');
    expect(screen.getByText('Valid JSON.')).toBeInTheDocument();
    expect(screen.getByLabelText('Result')).toHaveValue('{\n  "id": 12345678901234567890\n}');
    type('Your JSON', '{"a":1,}');
    expect(screen.queryByText('Valid JSON.')).toBeNull();
    press('Minify JSON');
    expect(alertText()).toContain('Line 1, column 8');
  });

  it('QR: a change removes the old code', async () => {
    show(QRGenerator);
    type('Text or link', 'one');
    press('Generate QR Code');
    expect(await screen.findByAltText('QR code for: one')).toBeInTheDocument();
    type('Text or link', 'two');
    expect(screen.queryByRole('button', { name: 'Download PNG' })).toBeNull();
  });

  it('palette: exports match the choices, and bad colors are explained', () => {
    show(ColorPaletteGenerator);
    type('Base color, as hex', 'fff');
    type('Palette type', 'triadic');
    press('Copy as JSON');
    expect(JSON.parse(writeText.mock.lastCall[0])).toMatchObject({ paletteType: 'triadic', baseColor: '#FFFFFF' });
    type('Base color, as hex', 'red');
    expect(alertText()).toContain('hex color');
    expect(screen.queryByRole('button', { name: 'Copy as CSS' })).toBeNull();
  });

  it('formatter: clearing while it works is not undone', async () => {
    await formatCode('a', 'javascript'); // loaded now, so the dropped result would arrive within the wait below
    show(CodeFormatter);
    type('Your code', 'let  a=1');
    press('Format Code');
    press('Clear All');
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(screen.getByLabelText('Formatted code')).toHaveValue('');
    type('Your code', 'let  a=1');
    press('Format Code');
    await waitFor(() => expect(screen.getByLabelText('Formatted code')).toHaveValue('let a = 1;\n'));
  });

  it('commit: guesses, and a picked type wins', () => {
    show(GitCommitGenerator);
    type('Describe your changes', 'Fix the UserAPI');
    expect(screen.getByLabelText('Commit message')).toHaveValue('fix: Fix the UserAPI');
    type('Type', 'chore');
    expect(screen.getByLabelText('Commit message')).toHaveValue('chore: Fix the UserAPI');
  });
});

describe('regex builder', () => {
  it('says nothing about matches before a test, then follows the typing', async () => {
    show(RegexBuilder);
    type('Text to search', 'aXaX');
    expect(screen.queryByText('No matches found.')).toBeNull();
    type('Pattern and flags', 'a');
    expect(await screen.findByText('2 matches found.')).toBeInTheDocument();
    type('Pattern and flags', 'q');
    expect(await screen.findByText('No matches found.')).toBeInTheDocument();
    type('Pattern and flags', '(');
    expect(await screen.findByText(/Unterminated group/)).toBeInTheDocument();
  });

  it('shows an empty replacement and warns without the g flag', async () => {
    show(RegexBuilder);
    press('Replace');
    type('Text to search', 'aa');
    type('Pattern and flags', 'a+');
    type('Flags', '');
    await waitFor(() => expect(screen.getByText(/Only the first match is replaced/)).toBeVisible());
    expect(screen.getByLabelText('Text after replacing')).toHaveValue('');
  });

  it('stops a slow pattern', async () => {
    show(RegexBuilder);
    type('Text to search', 'x');
    type('Pattern and flags', 'slow');
    expect(await screen.findByText(/Stopped after 1 second/)).toBeInTheDocument();
    expect(workers.at(-1).terminate).toHaveBeenCalled();
  });

  it('opens the test tab with the example and its own flags', () => {
    show(RegexBuilder);
    press('Examples');
    press('Load Phone Number');
    expect(screen.getByLabelText('Flags')).toHaveValue('');
    expect(screen.getByLabelText('Text to search')).toHaveValue('+1234567890');
    expect(screen.getByRole('button', { name: 'Test' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('{n,m}')).toBeInTheDocument();
  });
});

describe('API tester', () => {
  it('does not send bad addresses', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    show(APITester);
    type('Request URL', 'example.com/users');
    press('Send');
    await waitFor(() => expect(alertText()).toContain('starts with https://'));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('removes rows by name and keeps the focus nearby', () => {
    show(APITester);
    press('Add Header');
    type('Header 2 name', 'X-B');
    press('Remove header 1');
    expect(screen.getByLabelText('Header 1 name')).toHaveValue('X-B');
    expect(screen.getByRole('button', { name: 'Add Header' })).toHaveFocus();
  });
});

describe('other tools', () => {
  it('2FA: a pasted link gives a code, a bad key an error', async () => {
    show(TwoFAGenerator);
    type('Secret key or otpauth:// link', 'otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&digits=8');
    await waitFor(() => expect(screen.getByLabelText('Current code').textContent).toMatch(/^\d{8}$/));
    type('Secret key or otpauth:// link', '018');
    expect(alertText()).toContain('not a valid key');
  });

  it('password: asks for a kind of character', () => {
    show(PasswordGenerator);
    for (const box of screen.getAllByRole('checkbox').slice(0, 4)) fireEvent.click(box);
    press('Generate Password');
    expect(alertText()).toContain('at least one');
  });

  it('Base64: refuses files that are not images', () => {
    show(Base64Converter);
    press('Images');
    fireEvent.change(screen.getByLabelText('Image to Base64'), { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(alertText()).toContain('a.txt is not an image');
  });
});
