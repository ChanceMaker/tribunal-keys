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
    // VexFlow embeds its music fonts (~0.9 MB before gzip), and Song mode's sheet-music library is one
    // prebuilt 1.5 MB file loaded only when Song mode opens, so these chunks are legitimately large.
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
