/**
 * In-memory cache that never makes a visitor wait once it is warm: a stale copy is returned at once
 * while a fresh one loads in the background. If the CMS fails, the last good copy keeps being served.
 *
 * @template T
 * @param {(signal: AbortSignal) => Promise<T>} load - should stop when the signal says it has run out of time
 * @param {{ empty: T, name?: string, ttlMs?: number, retryMs?: number, timeoutMs?: number, log?: object, now?: () => number }} options
 * @returns {(() => Promise<T>) & { ready: () => boolean }} `ready()` is false until the first successful load
 */
export const createCache = (load, { empty, name = 'content', ttlMs = 5 * 60 * 1000, retryMs = 30_000, timeoutMs = 10_000, log = console, now = Date.now } = {}) => {
  let value = empty;
  let ready = false;
  let freshUntil = -Infinity;
  let inflight = null;

  const refresh = () => {
    if (inflight) return inflight;
    const abort = new AbortController();
    let timer;
    inflight = Promise.race([
      Promise.resolve(abort.signal).then(load),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('timed out'));
          abort.abort();
        }, timeoutMs);
      }),
    ])
      .then((next) => {
        value = next;
        ready = true;
        freshUntil = now() + ttlMs;
      })
      .catch((err) => {
        log.error(`Loading ${name} failed${ready ? ', serving the last good copy' : ''}:`, err.message);
        freshUntil = now() + retryMs;
      })
      .finally(() => {
        clearTimeout(timer);
        inflight = null;
      });
    return inflight;
  };

  const get = async () => {
    if (now() < freshUntil) return value;
    const loading = refresh();
    if (!ready) await loading;
    return value;
  };
  get.ready = () => ready;
  return get;
};
