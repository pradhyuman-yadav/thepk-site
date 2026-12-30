/**
 * GET JSON from this site's own server.
 * @throws {Error & {status: number}} with the server's message when the response is not ok
 */
export const fetchJson = async (url) => {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(data.error || `Request failed (${response.status})`), { status: response.status });
  }
  return response.json();
};
