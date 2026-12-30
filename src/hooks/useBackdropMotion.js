import { useSyncExternalStore } from 'react';

// Whether the visitor paused the changing background words. Shared by the button and the background.
const KEY = 'backdropPaused';
const listeners = new Set();

const read = () => {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
};

let paused = typeof window !== 'undefined' && read();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const togglePaused = () => {
  paused = !paused;
  try {
    localStorage.setItem(KEY, String(paused));
  } catch {
    // Storage can be unavailable (private mode); the button still works for this visit
  }
  listeners.forEach((listener) => listener());
};

export const useBackdropMotion = () => ({ paused: useSyncExternalStore(subscribe, () => paused), togglePaused });
