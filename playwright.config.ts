import { defineConfig } from '@playwright/test';

const previewPort = 3195;
const baseURL = `http://127.0.0.1:${previewPort}`;

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: {
    baseURL,
    channel: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${previewPort}`,
    env: { BASE_PATH: '' },
    url: baseURL,
  },
});
