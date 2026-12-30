/**
 * Chat proxy for /llm-chat. The browser talks only to this server; the LLM backend's API key stays
 * here and is never sent to a visitor. Limits keep one visitor from tying up the home server.
 * Uses only Node built-ins.
 *
 *   GET  /api/chat/models   -> { models: [{ name }] }
 *   POST /api/chat/stream   { model, prompt } -> Server-Sent Events, passed through from the backend
 */

import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { isIPv6 } from 'node:net';

import { SECURITY_HEADERS } from './headers.js';

export const CHAT_LIMITS = {
  promptChars: 2000,
  bodyBytes: 16 * 1024,
  perVisitor: 10, // prompts per window
  total: 60, // prompts per window, all visitors together
  windowMs: 10 * 60 * 1000,
  concurrent: 2, // replies at the same time, all visitors together
  concurrentPerVisitor: 1,
  settleMs: 1000, // how long a visitor's stopped reply may take to close before their next one is refused
  timeoutMs: 120_000,
  modelsTtlMs: 60_000,
  modelsRetryMs: 5000, // how long a failed model lookup is remembered
};
const UNAVAILABLE = 'The chat is not available right now.';
const MAX_DISCARD = 20 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

// The nearest proxy appends the address it saw, so only the last entry can be trusted.
export const clientIp = (req) => {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return forwarded || req.socket?.remoteAddress || 'unknown';
};

/**
 * Who a limit applies to. An IPv6 visitor usually owns a whole /64 and can pick a new address in it for
 * every request, so the /64 counts as one visitor. Ports are dropped: some proxies add them.
 * @param {String} ip
 */
export const visitorKey = (ip) => {
  const address = ip.replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^(\d+(?:\.\d+){3}):\d+$/, '$1').replace(/%.*$/, '');
  if (!isIPv6(address)) return address;
  const [head, tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const start = head ? head.split(':') : [];
  const end = tail ? tail.split(':') : [];
  const groups = tail === undefined ? start : [...start, ...Array(8 - start.length - end.length).fill('0'), ...end];
  // ::ffff:a.b.c.d is an IPv4 address written as IPv6
  if (groups.slice(0, 5).every((g) => g === '0') && groups[5] === 'ffff') {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
};

const readBody = (req, maxBytes) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
      // The rest is read and dropped, so the visitor gets the answer instead of a broken connection
      else if (size > MAX_DISCARD) req.destroy();
      else reject(new HttpError(413, 'Message is too long.'));
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

/**
 * @param {{ apiUrl?: string, apiKey?: string, limits?: object, fetchImpl?: typeof fetch, now?: () => number, log?: object }} options
 * @returns {(req, res, pathname: string) => Promise<boolean>} resolves false when the path is not a chat path
 */
export const createChatProxy = ({ apiUrl, apiKey, limits = {}, fetchImpl = fetch, now = Date.now, log = console } = {}) => {
  const L = { ...CHAT_LIMITS, ...limits };
  const visits = new Map(); // visitor -> timestamps inside the window
  let all = [];
  const active = []; // one entry per running reply: its visitor
  let models = { until: -Infinity, names: [], error: null };
  let modelsRequest = null;

  const countVisit = (visitor) => {
    const since = now() - L.windowMs;
    all = all.filter((t) => t > since);
    for (const [key, times] of visits) {
      const recent = times.filter((t) => t > since);
      if (recent.length) visits.set(key, recent);
      else visits.delete(key);
    }
    const mine = visits.get(visitor) || [];
    const retry = (times) => ({ 'Retry-After': String(Math.max(1, Math.ceil((times[0] - since) / 1000))) });
    if (mine.length >= L.perVisitor) throw new HttpError(429, 'Too many messages. Please try again in a few minutes.', retry(mine));
    if (all.length >= L.total) throw new HttpError(429, 'The chat is busy. Please try again in a few minutes.', retry(all));
    visits.set(visitor, [...mine, now()]);
    all.push(now());
  };

  const loadModels = async () => {
    const response = await fetchImpl(`${apiUrl}/api/llm/models`, {
      headers: { 'x-api-key': apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`models: backend returned ${response.status}`);
    const data = await response.json();
    return (data.models || []).map((m) => m.name);
  };

  // One lookup at a time, shared by everyone who asks. A failure is remembered too, but only briefly.
  const getModels = async () => {
    if (now() >= models.until) {
      modelsRequest ??= loadModels()
        .then((names) => {
          models = { until: now() + L.modelsTtlMs, names, error: null };
        })
        .catch((err) => {
          log.error('Chat proxy:', err.message); // details stay in the server log
          models = { until: now() + L.modelsRetryMs, names: [], error: new HttpError(502, UNAVAILABLE) };
        })
        .finally(() => {
          modelsRequest = null;
        });
      await modelsRequest;
    }
    if (models.error) throw models.error;
    return models.names;
  };

  const sendJson = (req, res, status, data, headers = {}) => {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  const readInput = async (req) => {
    // JSON only: other sites cannot send this from a visitor's browser without a CORS preflight
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Expected JSON.');
    let input;
    try {
      input = JSON.parse(await readBody(req, L.bodyBytes));
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(400, 'Invalid JSON.');
    }
    const prompt = typeof input?.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) throw new HttpError(400, 'Message is empty.');
    if (prompt.length > L.promptChars) throw new HttpError(413, `Message is too long. The limit is ${L.promptChars} characters.`);
    return { model: input.model, prompt };
  };

  const reply = async (res, input, abort) => {
    const upstream = await fetchImpl(`${apiUrl}/api/llm/stream`, {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, stream: true }),
      signal: abort.signal,
    });
    if (!upstream.ok || !upstream.body) throw new Error(`stream: backend returned ${upstream.status}`);
    // A proxy's error page, not a reply. Other types pass: the backend does not promise to label its stream.
    const type = upstream.headers.get('content-type') || '';
    if (/\b(html|xml)\b/i.test(type)) throw new Error(`stream: backend sent ${type}`);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    for await (const chunk of upstream.body) {
      // Read no faster than the visitor does
      if (!res.write(chunk)) await once(res, 'drain', { signal: abort.signal });
    }
    res.end();
  };

  const stream = async (req, res) => {
    // Listens from the start, so a visitor who leaves at any point never costs a reply
    const abort = new AbortController();
    const onClose = () => abort.abort();
    res.on('close', onClose);
    let timer;
    let visitor = null;
    try {
      const input = await readInput(req);
      if (!(await getModels()).includes(input.model)) throw new HttpError(400, 'Unknown model.');
      if (abort.signal.aborted) return;

      const key = visitorKey(clientIp(req));
      const isBusy = () => active.filter((v) => v === key).length >= L.concurrentPerVisitor;
      // Someone who stops a reply and asks again at once should not have to wait for the old one to close
      for (let waited = 0; isBusy() && waited < L.settleMs && !abort.signal.aborted; waited += 50) await sleep(50);
      if (abort.signal.aborted) return;
      if (isBusy()) {
        throw new HttpError(429, 'Your last message is still being answered. Please wait for it to finish.', { 'Retry-After': '5' });
      }
      if (active.length >= L.concurrent) throw new HttpError(503, 'The chat is busy. Please try again in a moment.', { 'Retry-After': '15' });
      countVisit(key);
      active.push(key);
      visitor = key;

      timer = setTimeout(() => abort.abort(), L.timeoutMs);
      await reply(res, input, abort);
    } catch (err) {
      if (!res.headersSent) throw err;
      if (!res.destroyed) res.end(`data: ${JSON.stringify({ error: 'The reply was cut short.' })}\n\n`);
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      if (visitor !== null) active.splice(active.indexOf(visitor), 1);
    }
  };

  return async (req, res, pathname) => {
    const isModels = pathname === '/api/chat/models';
    if (!isModels && pathname !== '/api/chat/stream') return false;
    try {
      const allowed = isModels ? ['GET', 'HEAD'] : ['POST'];
      if (!allowed.includes(req.method)) throw new HttpError(405, 'Method Not Allowed', { Allow: allowed.join(', ') });
      if (!apiUrl || !apiKey) throw new HttpError(503, UNAVAILABLE);
      if (isModels) sendJson(req, res, 200, { models: (await getModels()).map((name) => ({ name })) });
      else await stream(req, res);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known && !res.destroyed) log.error('Chat proxy:', err.message); // details stay in the server log
      if (!res.headersSent && !res.destroyed) {
        sendJson(req, res, known ? err.status : 502, { error: known ? err.message : UNAVAILABLE }, known ? err.headers : {});
      }
    }
    return true;
  };
};
