import { defineConfig, devices } from '@playwright/test'
import { FAKE_SUPABASE_KEY, FAKE_SUPABASE_URL } from './browser-checks/fake-supabase.js'

const APP_URL = 'http://127.0.0.1:4399'
const APP_FOLDER = 'tmp/browser-checks-app'

// The browser checks: a real Chrome, the built app, and a fake Supabase.
// See "Browser checks" in AGENTS.md.
export default defineConfig({
  testDir: 'browser-checks',
  fullyParallel: true,
  workers: 4,
  // No retries: a check that fails at random gets fixed or deleted.
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  // Plenty of room for a slow machine. This doesn't slow down checks that pass.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: APP_URL,
    // The Chrome that is already installed, here and on GitHub's machines.
    channel: 'chrome',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'laptop', use: devices['Desktop Chrome'], grepInvert: /@phone/ },
    { name: 'phone', use: devices['Pixel 7'] },
  ],
  webServer: [
    {
      command: 'node browser-checks/fake-supabase.js',
      url: `${FAKE_SUPABASE_URL}/ready`,
    },
    {
      command: `vite build --outDir ${APP_FOLDER} --emptyOutDir && vite preview --outDir ${APP_FOLDER} --host 127.0.0.1 --port ${new URL(APP_URL).port} --strictPort`,
      url: APP_URL,
      // These win over the real addresses in .env.local.
      env: { VITE_SUPABASE_URL: FAKE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: FAKE_SUPABASE_KEY },
    },
  ],
})
