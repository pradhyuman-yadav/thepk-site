import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3001,
    allowedHosts: ['thepk.in', 'localhost', '127.0.0.1'],
    // Content and chat come from the live server during development
    proxy: { '/api': { target: 'https://thepk.in', changeOrigin: true } }
  },
  test: {
    // Browser-like by default; server tests opt into Node with `// @vitest-environment node`
    environment: 'jsdom',
    setupFiles: ['./tests/setup.js'],
    include: ['tests/**/*.test.{js,jsx}'],
    restoreMocks: true,
  },
})
