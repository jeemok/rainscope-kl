import { defineConfig } from '@playwright/test';

/** Runs against the built site under its real sub-path. Every API is stubbed. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 20_000,
  use: { baseURL: 'http://localhost:4173/rainscope-kl/', channel: 'chrome', timezoneId: 'America/New_York' },
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/rainscope-kl/', reuseExistingServer: false },
    // The same site with a helper service configured.
    {
      command: 'npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 4174 --strictPort',
      url: 'http://localhost:4174/rainscope-kl/', reuseExistingServer: false, env: { VITE_HELPER_URL: 'https://helper.test' },
    },
  ],
});
