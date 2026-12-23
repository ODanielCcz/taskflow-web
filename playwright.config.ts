import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:4291';
export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  use: { baseURL, channel: 'chrome' },
  webServer: {
    command: 'npm start -- --host 127.0.0.1 --port 4291',
    url: baseURL,
    timeout: 120000,
  },
});
