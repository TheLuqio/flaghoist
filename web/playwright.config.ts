import { defineConfig, devices } from '@playwright/test';

// Runs against the real server with the built dashboard. Run `npm run build` first.
export default defineConfig({
  testDir: 'e2e',
  use: {
    baseURL: 'http://localhost:8100',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command:
      'alembic upgrade head && uvicorn flaghoist.main:app --port 8100 --timeout-graceful-shutdown 1',
    cwd: '../server',
    env: { SECURE_COOKIES: 'false', STATIC_DIR: '../web/dist' },
    url: 'http://localhost:8100/health',
  },
});
