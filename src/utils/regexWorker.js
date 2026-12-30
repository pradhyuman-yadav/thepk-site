// Runs one regex job, so that a slow pattern can be stopped and never holds up the page
import { runRegex } from './regexRun';

self.onmessage = ({ data }) => self.postMessage(runRegex(data));
self.postMessage('ready');
