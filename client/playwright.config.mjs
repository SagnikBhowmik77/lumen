// Browser tests: `npm run test:e2e`. Playwright starts its own API (in-memory MongoDB + fake Gemini,
// port 8761: server/scripts/e2e-server.mjs) and its own Next dev server (port 5231, built into
// .next-e2e so it never clashes with `npm run dev` on 5230). Uses the installed Google Chrome.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5231',
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node ../server/scripts/e2e-server.mjs',
      url: 'http://localhost:8761/api/health',
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
    },
    {
      command: 'node node_modules/next/dist/bin/next dev -p 5231',
      url: 'http://localhost:5231/login',
      timeout: 180_000,
      reuseExistingServer: false,
      env: { NEXT_PUBLIC_API_URL: 'http://localhost:8761', NEXT_DIST_DIR: '.next-e2e' },
    },
  ],
});
