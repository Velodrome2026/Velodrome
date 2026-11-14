import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Only reachable from this computer, like the API.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    // The browser talks to one address; /api requests are passed on to the FastAPI backend.
    proxy: {
      '/api': 'http://127.0.0.1:8000',
    },
  },
  build: {
    // Chart pages carry ECharts (~210 kB gzipped) in their own on-demand chunk; that is expected.
    chunkSizeWarningLimit: 800,
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
})
