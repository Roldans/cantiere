import { defineConfig, devices } from '@playwright/test'

// Not 5173: that port belongs to `npm run dev` (OAuth origin), and the tests must not reuse a signed-in dev server.
const PORT = 5180

// Kept light for small machines: headless Chromium only, one worker, no traces or videos unless a test fails.
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], headless: true } }],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    // A blank client ID forces local-only mode, so the tests never load Google or need an account,
    // whatever `.env.local` holds (variables already set win over .env files in Vite).
    env: { VITE_GOOGLE_CLIENT_ID: ' ' },
  },
})
