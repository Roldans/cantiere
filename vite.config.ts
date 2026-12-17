import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Served from https://roldans.github.io/cantiere/ in production.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/cantiere/' : '/',
  plugins: [react()],
}))
