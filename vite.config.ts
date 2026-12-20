/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the built app works from any static host (e.g. GitHub Pages).
  base: './',
  server: {
    // WSL forwards 127.0.0.1 to Windows, so http://localhost:5173 works in Chrome/Edge.
    // Browsers only allow MIDI on https pages or on localhost.
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    // VexFlow embeds its music fonts (~0.9 MB before gzip), so the bundle is legitimately large.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
