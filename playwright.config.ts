import { browserUse } from './scripts/browser-runtime.cjs';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 4391);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`E2E_PORT must be a port number from 1024 to 65535, not ${process.env.E2E_PORT}`);
const origin = `http://localhost:${port}`;

// WHY: Use a dedicated preview of the fixture build to exercise the shipped output without drafts or a live dev server.
export default defineConfig({
  globalSetup: './scripts/browser-runtime.cjs',
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // WHY: Cap CI concurrency at the hosted runner’s four available CPU cores.
  workers: process.env.CI ? 4 : undefined,
  reporter: process.env.CI ? [['html', { open: 'never' }], ['list']] : 'list',
  use: {
    baseURL: origin,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `pnpm preview --port ${port} --ignore-lock`,
    url: origin,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...browserUse } }],
});
