/** Building requests and reading responses for the API tester. */
import { checkJson, formatJson } from './jsonText';

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const hasBody = (method) => ['POST', 'PUT', 'PATCH'].includes(method);

const LOCAL_HOSTS = ['localhost', '127.0.0.1']; // the only http:// hosts the site's security policy allows

/**
 * The address to call. Throws an Error with a message for the visitor when it cannot be used.
 * @param {String} input
 * @param {Array<{key: String, value: String}>} params - Added to the query; rows without a name are skipped
 */
export const buildUrl = (input, params = []) => {
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Enter a full address that starts with https://, such as https://api.example.com/users');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('Only https:// addresses can be called, or http:// on localhost.');
  if (url.protocol === 'http:' && !LOCAL_HOSTS.includes(url.hostname)) {
    throw new Error('This page cannot call http:// addresses, except on localhost. Try the https:// address.');
  }
  if (url.username || url.password) {
    throw new Error('Browsers refuse addresses with a user name or password in them. Send an Authorization header instead.');
  }
  const query = params
    .filter((row) => row.key.trim())
    .map((row) => `${encodeURIComponent(row.key.trim())}=${encodeURIComponent(row.value)}`)
    .join('&');
  if (query) url.search += (url.search ? '&' : '?') + query;
  return url.href;
};

/** Request headers; a JSON body gets its content type unless the visitor set one. */
export const buildHeaders = (rows, body = '') => {
  const headers = new Headers();
  for (const { key, value } of rows) {
    if (!key.trim()) continue;
    try {
      headers.append(key.trim(), value);
    } catch {
      throw new Error(`The header "${key.trim()}" has a character that headers cannot contain.`);
    }
  }
  if (body && !headers.has('content-type') && !checkJson(body)) headers.set('Content-Type', 'application/json');
  return headers;
};

const prettyBody = (text) => {
  try {
    return checkJson(text) ? text : formatJson(text);
  } catch {
    return text; // too deeply nested to indent
  }
};

/** Send a request. Throws an Error with a message for the visitor. */
export const sendRequest = async ({ url, method, headers, params, body }) => {
  const sentBody = hasBody(method) && body.trim() ? body : undefined;
  const target = buildUrl(url, params);
  const options = { method, headers: buildHeaders(headers, sentBody), body: sentBody };
  const startedAt = performance.now();
  try {
    const response = await fetch(target, options);
    const bytes = await response.arrayBuffer();
    const text = new TextDecoder().decode(bytes);
    return {
      request: `${method} ${target}`,
      status: `${response.status} ${response.statusText}`.trim(),
      headers: [...response.headers],
      body: prettyBody(text),
      size: bytes.byteLength,
      time: Math.round(performance.now() - startedAt),
    };
  } catch {
    if (globalThis.navigator?.onLine === false) throw new Error('You are offline. Connect to the internet and try again.');
    throw new Error(
      'The browser blocked this request or could not reach the server, and does not say which. Most often the API does not allow calls from other websites (CORS); such an API only works from a server or a terminal. Otherwise, check the address.'
    );
  }
};
