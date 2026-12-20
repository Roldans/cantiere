import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Served from https://roldans.github.io/cantiere/ in production.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/cantiere/' : '/',
  plugins: [react()],
  // OAuth only accepts the registered origin, so a busy port must fail instead of moving to another one.
  server: { port: 5173, strictPort: true },
  // A loaded machine can make a correct test slow (200-graph property run, first Intl use); a slow pass is not a failure.
  test: { testTimeout: 30_000 },
}))
