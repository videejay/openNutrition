import { defineConfig, devices } from '@playwright/test'
import { writeBarcodeY4m } from './e2e/barcode-video'

const PORT = Number(process.env.E2E_PORT ?? 3200)
const VIDEO = 'e2e/.tmp/barcode.y4m'
// Written at config load so the file exists before Chromium starts with it as its camera.
writeBarcodeY4m('3017620422003', VIDEO)

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    ...devices['Pixel 7'],
    // The page stack keeps inert copies of pages for its slides (components/PageStack.tsx); with
    // reduced motion there are no slides, so a locator never meets a page twice. The swipe-back
    // spec turns motion back on.
    reducedMotion: 'reduce',
    launchOptions: {
      // PW_CHROMIUM_PATH lets you reuse an installed Chromium instead of `npx playwright install`
      executablePath: process.env.PW_CHROMIUM_PATH || undefined,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${VIDEO}`],
    },
    permissions: ['camera'],
  },
  projects: [{ name: 'chromium-mobile', use: { browserName: 'chromium' } }],
  webServer: [
    { command: 'node e2e/mock-off.mjs', url: 'http://localhost:3299/health', reuseExistingServer: false },
    { command: 'node e2e/mock-opengym.mjs', url: 'http://localhost:3298/health', reuseExistingServer: false },
    {
      command: 'sh e2e/start-app.sh',
      url: `http://localhost:${PORT}/api/v1/health`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        E2E_PORT: String(PORT),
        AI_PROVIDER: 'mock',
        OFF_BASE_URL: 'http://localhost:3299',
        OPENGYM_URL: 'http://localhost:3298',
        DSLD_ENABLED: 'false',
        USDA_ENABLED: 'false',
        UPLOAD_DIR: 'e2e/.tmp/uploads',
        APP_URL: `http://localhost:${PORT}`,
        REGISTER_LIMIT_PER_HOUR: '200',
      },
    },
  ],
})
