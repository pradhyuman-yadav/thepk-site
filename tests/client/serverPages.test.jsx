import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import About from '../../src/pages/About.jsx';
import LLMChat from '../../src/pages/LLMChat.jsx';
import { resetAboutCache } from '../../src/hooks/useAboutPage.js';
import { buildAboutData } from '../../src/services/cmsService.js';
import { failing, mockServer } from './helpers.js';

const aboutData = buildAboutData({
  about: [{ data: { fullName: { iv: 'Test Person' }, bio: { iv: 'A real bio.' } } }],
  education: [{ data: { degree: { iv: 'MS' }, institution: { iv: 'Test University' } } }],
  workexperience: [],
  projects: [],
  skills: [],
});

describe('About', () => {
  beforeEach(() => {
    resetAboutCache();
    delete window.__INITIAL_ABOUT__;
  });

  it('shows the CMS data', async () => {
    mockServer({ routes: { '/api/about': () => Response.json(aboutData) } });
    render(<About />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Test Person' })).toBeInTheDocument();
    expect(screen.getByText('A real bio.')).toBeInTheDocument();
  });

  it('renders at once from inlined data, without a request', () => {
    window.__INITIAL_ABOUT__ = aboutData;
    const fetchMock = mockServer();
    render(<About />);
    expect(screen.getByText('Test University')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says it could not load, and never shows placeholder education or jobs', async () => {
    mockServer({ routes: { '/api/about': failing } });
    const { container } = render(<About />);
    expect(await screen.findByText(/could not be loaded right now/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/VIT University|Tech Company|Education|Work Experience/);
  });
});

describe('AI Chat', () => {
  const models = () => Response.json({ models: [{ name: 'llama' }] });
  const sse = (...events) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
  const send = async (text) => {
    const input = screen.getByRole('textbox', { name: 'Message' });
    await waitFor(() => expect(input).not.toBeDisabled());
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  };

  it('streams a reply through this site only, with no key in any request', async () => {
    const fetchMock = mockServer({ routes: { '/api/chat/models': models, '/api/chat/stream': () => sse({ text: 'Hel' }, { text: 'lo!' }, { done: true }) } });
    render(<LLMChat />);
    await send('hi');
    expect(await screen.findByText('Hello!')).toBeInTheDocument();
    for (const [url, options] of fetchMock.mock.calls) {
      expect(url).toMatch(/^\/api\/chat\//);
      expect(JSON.stringify(options)).not.toMatch(/key|authorization/i);
    }
  });

  it('keeps every message when several are sent', async () => {
    let n = 0;
    mockServer({ routes: { '/api/chat/models': models, '/api/chat/stream': () => sse({ text: `reply ${(n += 1)}` }) } });
    render(<LLMChat />);
    await send('first');
    expect(await screen.findByText('reply 1')).toBeInTheDocument();
    await send('second');
    expect(await screen.findByText('reply 2')).toBeInTheDocument();
    for (const text of ['first', 'reply 1', 'second']) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('explains a limit or an outage without leaving an empty bubble', async () => {
    mockServer({ routes: { '/api/chat/models': models, '/api/chat/stream': () => Response.json({ error: 'Too many messages.' }, { status: 429 }) } });
    const { container } = render(<LLMChat />);
    await send('hi');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many messages.');
    expect([...container.querySelectorAll('.msg-bubble')].every((b) => b.textContent)).toBe(true);
  });
});

describe('Tools', () => {
  it('links only to pages that exist', async () => {
    const { default: Tools } = await import('../../src/pages/Tools.jsx');
    const { ROUTES } = await import('../../src/routes.js');
    render(<MemoryRouter><Tools /></MemoryRouter>);
    const known = new Set(ROUTES.map((r) => r.path));
    const internal = screen.getAllByRole('link').map((a) => a.getAttribute('href')).filter((h) => h.startsWith('/'));
    expect(internal.length).toBeGreaterThan(9);
    for (const href of internal) expect(known.has(href), href).toBe(true);
  });

  it('makes QR codes without sending the text anywhere', async () => {
    const { default: QRGenerator } = await import('../../src/pages/tools/QRGenerator.jsx');
    const { default: source } = await import('../../src/pages/tools/QRGenerator.jsx?raw');
    render(<MemoryRouter><QRGenerator /></MemoryRouter>);
    expect(source).not.toMatch(/qrserver|fetch\(/);
  });
});
