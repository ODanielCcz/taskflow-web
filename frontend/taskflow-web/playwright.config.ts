import { defineConfig } from '@playwright/test';

const executablePath = process.env['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH'];
const testPort = process.env['TASKFLOW_TEST_WEB_PORT'];
const baseURL = 'http://127.0.0.1:' + Number(testPort || 4291);

export default defineConfig({
  testDir: 'e2e',
  timeout: 60000,
  use: {
    baseURL,
    ...(executablePath ? { launchOptions: { executablePath } } : { channel: 'chrome' }),
  },
  webServer: testPort
    ? undefined
    : {
        command:
          'npm start -- --configuration production --no-hmr --no-prebundle --host 127.0.0.1 --port 4291',
        url: baseURL,
        timeout: 120000,
      },
});
