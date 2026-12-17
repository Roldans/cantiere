import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served from https://roldans.github.io/cantiere/ in production.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/cantiere/' : '/',
  plugins: [react()],
  // OAuth only accepts the registered origin, so a busy port must fail instead of moving to another one.
  server: { port: 5173, strictPort: true },
}))
