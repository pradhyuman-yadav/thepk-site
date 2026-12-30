/** The background painter on its own thread, so drawing never competes with clicks and scrolling. */
import { createPainter } from './backdropPainter';

const loaded = new Map(); // font file -> promise

const loadFonts = (files) =>
  Promise.all(
    files.map(({ family, weight, style, url }) => {
      if (!loaded.has(url)) {
        const face = new FontFace(family, `url(${JSON.stringify(url)})`, { weight, style });
        self.fonts.add(face);
        loaded.set(url, face.load().catch(() => null));
      }
      return loaded.get(url);
    })
  );

const frame = (fn) => (self.requestAnimationFrame ? self.requestAnimationFrame(fn) : setTimeout(() => fn(performance.now()), 16));

const handle = createPainter({ frame, loadFonts, post: (message) => self.postMessage(message), sliceMs: 12 });
self.onmessage = (event) => handle(event.data);
