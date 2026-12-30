import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LLMChat from '../../src/pages/LLMChat.jsx';
import SingleArticle from '../../src/pages/SingleArticle.jsx';
import About from '../../src/pages/About.jsx';
import PageErrorBoundary from '../../src/components/PageErrorBoundary.jsx';
import MotionToggle from '../../src/components/MotionToggle.jsx';
import { resetArticlesCache } from '../../src/hooks/useArticles.js';
import { resetAboutCache } from '../../src/hooks/useAboutPage.js';

beforeEach(() => {
  resetArticlesCache();
  resetAboutCache();
});
afterEach(() => vi.unstubAllGlobals());

describe('chat', () => {
  const start = async () => {
    let signal;
    vi.stubGlobal('fetch', vi.fn((url, init) => {
      if (url.endsWith('models')) return Promise.resolve(Response.json({ models: [{ name: 'm' }] }));
      signal = init.signal;
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))));
    }));
    const view = render(<LLMChat />);
    await screen.findByRole('option', { name: 'm' });
    const box = screen.getByLabelText('Message');
    fireEvent.change(box, { target: { value: 'hi' } });
    fireEvent.submit(box.closest('form'));
    await waitFor(() => expect(signal).toBeDefined());
    return { ...view, box, signal: () => signal };
  };

  it('stops the reply when the visitor leaves', async () => {
    const { unmount, signal } = await start();
    unmount();
    expect(signal().aborted).toBe(true);
  });

  it('keeps the message box usable and stops without an error message', async () => {
    const { box } = await start();
    expect(box).toBeEnabled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stop' })));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('does not send the next message when the visitor presses Stop', async () => {
    const { box } = await start();
    fireEvent.change(box, { target: { value: 'half a tho' } });
    const stop = screen.getByRole('button', { name: 'Stop' });
    await act(async () => stop.click());
    expect(stop.isConnected).toBe(false); // a different button took its place
    expect(box).toHaveValue('half a tho');
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('stream'))).toHaveLength(1);
  });

  it('moves focus to the message box when the pressed button disappears', async () => {
    let finish;
    vi.stubGlobal('fetch', vi.fn((url, init) => {
      if (url.endsWith('models')) return Promise.resolve(Response.json({ models: [{ name: 'm' }] }));
      return new Promise((resolve, reject) => {
        finish = () => resolve(new Response('data: {"text":"Hi"}\n\n'));
        init.signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
      });
    }));
    render(<LLMChat />);
    await screen.findByRole('option', { name: 'm' });
    const box = screen.getByLabelText('Message');
    const send = () => {
      fireEvent.change(box, { target: { value: 'hi' } });
      const button = screen.getByRole('button', { name: 'Send' });
      button.focus();
      fireEvent.click(button);
    };
    send();
    expect(box).toHaveFocus();
    const stop = await screen.findByRole('button', { name: 'Stop' });
    stop.focus();
    await act(async () => stop.click());
    expect(box).toHaveFocus();
    send();
    (await screen.findByRole('button', { name: 'Stop' })).focus();
    await act(async () => finish());
    await screen.findByText('Hi');
    await waitFor(() => expect(box).toHaveFocus());
  });

  it('gives the message back when it could not be sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (url.endsWith('models') ? Response.json({ models: [{ name: 'm' }] }) : Response.json({ error: 'Busy.' }, { status: 503 }))));
    render(<LLMChat />);
    await screen.findByRole('option', { name: 'm' });
    const box = screen.getByLabelText('Message');
    fireEvent.change(box, { target: { value: 'my question' } });
    fireEvent.submit(box.closest('form'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Busy.');
    expect(box).toHaveValue('my question');
  });

  it('offers to try again when the models cannot be loaded', async () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(Response.json({ models: [{ name: 'm' }] }));
    vi.stubGlobal('fetch', fetchMock);
    render(<LLMChat />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('option', { name: 'm' })).toBeInTheDocument();
  });
});

describe('failures stay on their own page', () => {
  it('shows a message instead of an empty site', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('boom');
    };
    render(<PageErrorBoundary><Broken /></PageErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent('The rest of the site still works');
    quiet.mockRestore();
  });

  it('names a missing article in the heading and the tab', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'x' }, { status: 404 })));
    render(
      <MemoryRouter initialEntries={['/article/none']}>
        <Routes>
          <Route path="/article/:id" element={<SingleArticle />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Article not found' })).toBeInTheDocument();
    expect(document.title).toMatch(/^Article not found/);
  });

  it('lets a visitor retry the About page', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    render(<About />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe('background motion button', () => {
  it('remembers that the visitor stopped it', () => {
    render(<MotionToggle />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop background words changing' }));
    expect(localStorage.getItem('backdropPaused')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Let background words change' }));
    expect(localStorage.getItem('backdropPaused')).toBe('false');
  });
});
