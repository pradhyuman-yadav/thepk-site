// @vitest-environment node
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientIp, createChatProxy } from '../../server/chat.js';

const KEY = 'test-only-key';
const servers = [];
const listen = async (handler) => {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${server.address().port}`;
};
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

// A stand-in for the LLM backend that insists on the key
const setup = async ({ limits, onStream, apiKey = KEY } = {}) => {
  const seen = [];
  const apiUrl = await listen(async (req, res) => {
    if (req.headers['x-api-key'] !== KEY) return res.writeHead(401).end(`bad key, wanted ${KEY}`);
    if (req.url === '/api/llm/models') return res.end(JSON.stringify({ models: [{ name: 'llama', digest: 'x' }] }));
    let body = '';
    for await (const c of req) body += c;
    seen.push(JSON.parse(body));
    if (onStream) return onStream(req, res);
    res.write('data: {"text":"Hi"}\n\n');
    return res.end('data: {"done":true}\n\n');
  });
  const log = { error: vi.fn() };
  const chat = createChatProxy({ apiUrl, apiKey, limits, log });
  const base = await listen(async (req, res) => (await chat(req, res, req.url)) || res.writeHead(404).end());
  const post = (body, headers = {}) =>
    fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { base, post, seen, log };
};
const ok = { model: 'llama', prompt: 'hello' };

describe('chat proxy', () => {
  it('lists model names and streams a reply, adding the key itself', async () => {
    const { base, post, seen } = await setup();
    expect(await (await fetch(`${base}/api/chat/models`)).json()).toEqual({ models: [{ name: 'llama' }] });
    const res = await post(ok);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(await res.text()).toContain('"text":"Hi"');
    expect(seen).toEqual([{ model: 'llama', prompt: 'hello', stream: true }]);
  });

  it('never reveals the key or backend details on failure', async () => {
    const { base, log } = await setup({ apiKey: 'wrong' });
    const res = await fetch(`${base}/api/chat/models`);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain(KEY);
    expect(log.error).toHaveBeenCalled();
  });

  it('is unavailable, not open, without a key', async () => {
    const { post } = await setup({ apiKey: '' });
    expect((await post(ok)).status).toBe(503);
  });

  it('rejects bad input before it reaches the backend', async () => {
    const { base, post, seen } = await setup({ limits: { promptChars: 10, bodyBytes: 200 } });
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ model: 'llama', prompt: '  ' })).status).toBe(400);
    expect((await post({ model: 'other', prompt: 'hi' })).status).toBe(400);
    expect((await post({ model: 'llama', prompt: 'x'.repeat(11) })).status).toBe(413);
    expect((await post({ model: 'llama', prompt: 'x'.repeat(500) })).status).toBe(413);
    expect((await post(ok, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await fetch(`${base}/api/chat/stream`)).status).toBe(405);
    expect(seen).toHaveLength(0);
  });

  it('limits each visitor and all visitors together', async () => {
    const { post } = await setup({ limits: { perVisitor: 2, total: 3 } });
    const from = async (ip) => {
      const res = await post(ok, { 'X-Forwarded-For': ip });
      await res.text();
      return res;
    };
    expect((await from('1.1.1.1')).status).toBe(200);
    expect((await from('9.9.9.9, 1.1.1.1')).status).toBe(200); // a forged first entry does not help
    const limited = await from('8.8.8.8, 1.1.1.1');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await from('2.2.2.2')).status).toBe(200);
    expect((await from('3.3.3.3')).status).toBe(429);
  });

  it('caps parallel replies, and frees the place when a visitor leaves', async () => {
    const closed = vi.fn();
    const { post } = await setup({
      limits: { concurrent: 1 },
      onStream: (req, res) => {
        res.write('data: {"text":"a"}\n\n');
        res.on('close', closed);
      },
    });
    const first = await post(ok);
    expect((await post(ok)).status).toBe(503);
    await first.body.cancel();
    await vi.waitFor(() => expect(closed).toHaveBeenCalled());
    await vi.waitFor(async () => {
      const again = await post(ok);
      expect(again.status).toBe(200);
      await again.body.cancel();
    });
  });

  it('ends a reply that takes too long', async () => {
    const { post } = await setup({ limits: { timeoutMs: 80 }, onStream: (req, res) => res.write('data: {"text":"a"}\n\n') });
    expect(await (await post(ok)).text()).toContain('cut short');
  });

  it('falls back to the socket address without a proxy', () => {
    expect(clientIp({ headers: {}, socket: { remoteAddress: '10.0.0.5' } })).toBe('10.0.0.5');
  });
});
