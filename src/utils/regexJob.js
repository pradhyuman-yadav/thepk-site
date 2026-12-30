export const TIME_LIMIT_MS = 1000;

/**
 * Run a regex job in its own worker and stop it when it takes too long.
 * @param {Object} job - See runRegex
 * @param {(result: Object) => void} done - Gets the result of runRegex, or an error
 * @returns {() => void} Cancels the job; `done` is not called after that
 */
export const startRegexJob = (job, done) => {
  const worker = new Worker(new URL('./regexWorker.js', import.meta.url), { type: 'module' });
  let timer;
  const cancel = () => {
    clearTimeout(timer);
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
  };
  const finish = (result) => {
    cancel();
    done(result);
  };
  worker.onerror = () => finish({ error: 'The test could not run. Reload the page and try again.' });
  worker.onmessage = ({ data }) => {
    if (data !== 'ready') return finish(data);
    // Count from here: loading the worker does not use up the time limit
    timer = setTimeout(() => finish({ error: 'Stopped after 1 second. This pattern is too slow for this text.' }), TIME_LIMIT_MS);
    return worker.postMessage(job);
  };
  return cancel;
};
