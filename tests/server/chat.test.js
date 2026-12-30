// @vitest-environment node
import { once } from 'node:events';
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clientIp, createChatProxy, visitorKey } from '../../server/chat.js';
import { SECURITY_HEADERS } from '../../server/headers.js';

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
const setup = async ({ limits, onStream, onModels, apiKey = KEY } = {}) => {
  const seen = [];
  const apiUrl = await listen(async (req, res) => {
    if (req.headers['x-api-key'] !== KEY) return res.writeHead(401).end(`bad key, wanted ${KEY}`);
    if (req.url === '/api/llm/models' && onModels) return onModels(req, res);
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
  const post = (body, headers = {}, signal) =>
    fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      signal,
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
    const first = await post(ok, { 'X-Forwarded-For': '1.1.1.1' });
    expect((await post(ok, { 'X-Forwarded-For': '2.2.2.2' })).status).toBe(503);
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

  it('gives one visitor one reply at a time, and leaves room for others', async () => {
    const { post, seen } = await setup({ onStream: (req, res) => res.write('data: {"text":"a"}\n\n') });
    const from = (ip) => post(ok, { 'X-Forwarded-For': ip });
    const first = await from('2001:db8:1:2::1');
    const same = await from('2001:db8:1:2:aaaa::9'); // same /64
    expect(same.status).toBe(429);
    expect(same.headers.get('retry-after')).toBe('5');
    expect((await same.json()).error).toMatch(/still being answered/);
    const other = await from('2001:db8:1:3::1');
    expect(other.status).toBe(200);
    expect(seen).toHaveLength(2);
    await Promise.all([first.body.cancel(), other.body.cancel()]);
  });

  it('accepts the next message straight after the last reply was stopped', async () => {
    const { post, seen } = await setup({ onStream: (req, res) => res.write('data: {"text":"a"}\n\n') });
    for (let i = 0; i < 5; i += 1) {
      const controller = new AbortController();
      const first = await post(ok, {}, controller.signal);
      expect(first.status).toBe(200);
      controller.abort();
    }
    expect(seen).toHaveLength(5);
  });

  it('counts a whole IPv6 /64 as one visitor', async () => {
    const { post } = await setup({ limits: { perVisitor: 2 } });
    const from = async (ip) => {
      const res = await post(ok, { 'X-Forwarded-For': ip });
      await res.text();
      return res.status;
    };
    expect([await from('2001:db8::1'), await from('2001:db8::2'), await from('2001:db8::3')]).toEqual([200, 200, 429]);
    expect(await from('2001:db8:0:1::3')).toBe(200);
  });

  it('names visitors by address', () => {
    expect(visitorKey('2001:DB8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(visitorKey('2001:db8:1:2::')).toBe('2001:db8:1:2::/64');
    expect(visitorKey('[2001:db8:1:2::7]:443')).toBe('2001:db8:1:2::/64');
    expect(visitorKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(visitorKey('::1')).toBe('0:0:0:0::/64');
    expect(visitorKey('::ffff:10.0.0.5')).toBe('10.0.0.5');
    expect(visitorKey('10.0.0.5:51234')).toBe('10.0.0.5');
    expect(visitorKey('unknown')).toBe('unknown');
  });

  it('does not start a reply for a visitor who left during the model lookup', async () => {
    let answer;
    const { base, post, seen } = await setup({
      onModels: (req, res) => {
        answer = () => res.end(JSON.stringify({ models: [{ name: 'llama' }] }));
      },
    });
    const leave = new AbortController();
    const gone = fetch(`${base}/api/chat/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ok), signal: leave.signal }).catch(() => 'gone');
    await vi.waitFor(() => expect(answer).toBeDefined());
    leave.abort();
    expect(await gone).toBe('gone');
    await new Promise((r) => setTimeout(r, 50));
    answer();
    const next = await post({ model: 'llama', prompt: 'second' });
    expect(next.status).toBe(200); // the place was not taken
    expect(seen.map((s) => s.prompt)).toEqual(['second']);
  });

  it('shares one model lookup, and remembers a failure for a moment', async () => {
    let calls = 0;
    let broken = true;
    let clock = 0;
    const apiUrl = await listen((req, res) => {
      calls += 1;
      return broken ? res.writeHead(500).end() : res.end(JSON.stringify({ models: [{ name: 'llama' }] }));
    });
    const chat = createChatProxy({ apiUrl, apiKey: KEY, log: { error() {} }, now: () => clock });
    const base = await listen((req, res) => chat(req, res, req.url));
    const models = () => fetch(`${base}/api/chat/models`);
    const statuses = (await Promise.all(Array.from({ length: 20 }, models))).map((r) => r.status);
    expect(new Set(statuses)).toEqual(new Set([502]));
    expect((await models()).status).toBe(502);
    expect(calls).toBe(1);
    broken = false;
    clock = 5001;
    expect((await models()).status).toBe(200);
    expect(calls).toBe(2);
  });

  it('reads no faster than the visitor', async () => {
    const chunk = Buffer.alloc(64 * 1024, 'x');
    let sent = 0;
    const { base } = await setup({
      onStream: async (req, res) => {
        while (!res.destroyed && sent < 100 * 1024 * 1024) {
          sent += chunk.length;
          if (!res.write(chunk)) await once(res, 'drain').catch(() => {});
        }
      },
    });
    const paused = await new Promise((resolve) => {
      const req = http.request(`${base}/api/chat/stream`, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => resolve(res.pause()));
      req.end(JSON.stringify(ok));
    });
    await new Promise((r) => setTimeout(r, 400));
    const atFirst = sent;
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toBe(atFirst); // stopped, although the visitor has read nothing
    expect(sent).toBeLessThan(40 * 1024 * 1024);
    paused.destroy();
  });

  it('does not pass an error page on as a reply', async () => {
    const { post, log } = await setup({ onStream: (req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Bad gateway</h1>') });
    const res = await post(ok);
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain('gateway');
    expect(log.error).toHaveBeenCalled();
  });

  it('answers a message that is far too long instead of dropping the connection', async () => {
    const { post } = await setup();
    const res = await post({ model: 'llama', prompt: 'x'.repeat(5 * 1024 * 1024) });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe('Message is too long.');
  });

  it('sends the same security headers as the rest of the site', async () => {
    const { base, post } = await setup();
    for (const res of [await fetch(`${base}/api/chat/models`), await post(ok), await post('{nope')]) {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(name), name).toBe(value);
      await res.text();
    }
  });
});
