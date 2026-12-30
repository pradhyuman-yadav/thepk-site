/**
 * Chat proxy for /llm-chat. The browser talks only to this server; the LLM backend's API key stays
 * here and is never sent to a visitor. Limits keep one visitor from tying up the home server.
 * Uses only Node built-ins.
 *
 *   GET  /api/chat/models   -> { models: [{ name }] }
 *   POST /api/chat/stream   { model, prompt } -> Server-Sent Events, passed through from the backend
 */

export const CHAT_LIMITS = {
  promptChars: 2000,
  bodyBytes: 16 * 1024,
  perVisitor: 10, // prompts per window
  total: 60, // prompts per window, all visitors together
  windowMs: 10 * 60 * 1000,
  concurrent: 2,
  timeoutMs: 120_000,
  modelsTtlMs: 60_000,
};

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

const readBody = async (req, maxBytes) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, 'Message is too long.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
};

/**
 * @param {{ apiUrl?: string, apiKey?: string, limits?: object, fetchImpl?: typeof fetch, now?: () => number, log?: object }} options
 * @returns {(req, res, pathname: string) => Promise<boolean>} resolves false when the path is not a chat path
 */
export const createChatProxy = ({ apiUrl, apiKey, limits = {}, fetchImpl = fetch, now = Date.now, log = console } = {}) => {
  const L = { ...CHAT_LIMITS, ...limits };
  const visits = new Map(); // ip -> timestamps inside the window
  let all = [];
  let active = 0;
  let models = { at: -Infinity, names: [] };

  const takeSlot = (ip) => {
    const since = now() - L.windowMs;
    all = all.filter((t) => t > since);
    for (const [key, times] of visits) {
      const recent = times.filter((t) => t > since);
      if (recent.length) visits.set(key, recent);
      else visits.delete(key);
    }
    const mine = visits.get(ip) || [];
    const retry = (times) => ({ 'Retry-After': String(Math.max(1, Math.ceil((times[0] - since) / 1000))) });
    if (mine.length >= L.perVisitor) throw new HttpError(429, 'Too many messages. Please try again in a few minutes.', retry(mine));
    if (all.length >= L.total) throw new HttpError(429, 'The chat is busy. Please try again in a few minutes.', retry(all));
    visits.set(ip, [...mine, now()]);
    all.push(now());
  };

  const getModels = async () => {
    if (now() - models.at < L.modelsTtlMs) return models.names;
    const response = await fetchImpl(`${apiUrl}/api/llm/models`, {
      headers: { 'x-api-key': apiKey },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`models: backend returned ${response.status}`);
    const data = await response.json();
    models = { at: now(), names: (data.models || []).map((m) => m.name) };
    return models.names;
  };

  const sendJson = (req, res, status, data, headers = {}) => {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  const stream = async (req, res) => {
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
    if (!(await getModels()).includes(input.model)) throw new HttpError(400, 'Unknown model.');
    if (active >= L.concurrent) throw new HttpError(503, 'The chat is busy. Please try again in a moment.', { 'Retry-After': '15' });
    takeSlot(clientIp(req));

    active += 1;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), L.timeoutMs);
    const onClose = () => abort.abort(); // visitor left: stop generating
    res.on('close', onClose);
    try {
      const upstream = await fetchImpl(`${apiUrl}/api/llm/stream`, {
        method: 'POST',
        headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: input.model, prompt, stream: true }),
        signal: abort.signal,
      });
      if (!upstream.ok || !upstream.body) throw new Error(`stream: backend returned ${upstream.status}`);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
      });
      for await (const chunk of upstream.body) res.write(chunk);
      res.end();
    } catch (err) {
      if (!res.headersSent) throw err;
      if (!res.destroyed) res.end(`data: ${JSON.stringify({ error: 'The reply was cut short.' })}\n\n`);
    } finally {
      clearTimeout(timer);
      res.off('close', onClose);
      active -= 1;
    }
  };

  return async (req, res, pathname) => {
    const isModels = pathname === '/api/chat/models';
    if (!isModels && pathname !== '/api/chat/stream') return false;
    try {
      const allowed = isModels ? ['GET', 'HEAD'] : ['POST'];
      if (!allowed.includes(req.method)) throw new HttpError(405, 'Method Not Allowed', { Allow: allowed.join(', ') });
      if (!apiUrl || !apiKey) throw new HttpError(503, 'The chat is not available right now.');
      if (isModels) sendJson(req, res, 200, { models: (await getModels()).map((name) => ({ name })) });
      else await stream(req, res);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known) log.error('Chat proxy:', err.message); // details stay in the server log
      if (!res.headersSent && !res.destroyed) {
        sendJson(req, res, known ? err.status : 502, { error: known ? err.message : 'The chat is not available right now.' }, known ? err.headers : {});
      }
    }
    return true;
  };
};
