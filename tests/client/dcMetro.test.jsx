import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import DCMetro from '../../src/pages/DCMetro.jsx';
import { ThemeContext } from '../../src/contexts/theme.js';

describe('DC Metro theme sync', () => {
  it('sends the theme when the map says it is ready, and ignores other origins', () => {
    render(
      <ThemeContext.Provider value={{ isDarkMode: true }}>
        <DCMetro />
      </ThemeContext.Provider>,
    );
    const post = vi.spyOn(screen.getByTitle('DC Metro').contentWindow, 'postMessage').mockImplementation(() => {});
    const ready = (origin) => window.dispatchEvent(new MessageEvent('message', { origin, data: { type: 'THEME_READY' } }));
    ready('https://evil.example');
    expect(post).not.toHaveBeenCalled();
    ready('https://dc-metro.thepk.in');
    expect(post).toHaveBeenCalledWith({ type: 'SET_THEME', theme: 'dark' }, 'https://dc-metro.thepk.in');
  });
});
