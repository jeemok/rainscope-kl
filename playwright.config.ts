import { defineConfig } from '@playwright/test';

/** Runs against the built site under its real sub-path. Every API is stubbed. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  use: { baseURL: 'http://localhost:4173/rainscope-kl/', channel: 'chrome', timezoneId: 'America/New_York' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/rainscope-kl/', reuseExistingServer: false },
});
