import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// Served from https://roldans.github.io/cantiere/ in production.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/cantiere/' : '/',
  plugins: [react()],
  // OAuth only accepts the registered origin, so a busy port must fail instead of moving to another one.
  server: { port: 5173, strictPort: true },
  // A loaded machine can make a correct test slow (200-graph property run, first Intl use); a slow pass is not a failure.
  test: {
    testTimeout: 30_000,
    // Playwright owns e2e/ (npm run test:e2e).
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // pdf.js reports this inside its own worker when a count is cancelled. In a browser it stays there; in Node the
    // worker runs in the test process. Only that message from that file is ignored.
    onUnhandledError: (error) => !(error.message === 'Worker was terminated' && error.stack?.includes('pdf.worker')),
  },
}))
