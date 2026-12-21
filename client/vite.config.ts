import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// `vitest/config` = vite's defineConfig plus the `test` field's types.
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Milestone 3 (D1): dev-only same-origin proxy so relative /api URLs
      // reach the Express server on :3000 without changing its CORS policy.
      '/api': 'http://localhost:3000',
    },
  },
  test: {
    environment: 'jsdom',
    // Explicit cleanup: the project doesn't use vitest globals, so RTL's
    // automatic afterEach(cleanup) hook never registers itself.
    setupFiles: ['./src/test/setup.ts'],
    server: {
      deps: {
        // RTK reads the DevTools globals once at module load; inlining it
        // lets the store-wiring test reset the registry and re-evaluate RTK
        // with a stubbed extension installed.
        inline: ['@reduxjs/toolkit'],
      },
    },
  },
})
