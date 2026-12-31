import { defineConfig } from '@playwright/test'

const port = Number(process.env.LISTENIFY_TEST_PORT ?? 4273)
const production = `http://127.0.0.1:${port}/listenify/`
const preview = `http://127.0.0.1:${port + 1}/`

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: production,
    channel: process.env.LISTENIFY_CHROME ? 'chrome' : undefined,
    browserName: 'chromium',
  },
  webServer: [
    { command: 'node tests/serve-build.mjs', url: production },
    {
      command: `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port ${port + 1} --strictPort`,
      url: preview,
      env: { VITE_FULFILLMENT_MOCK: '1' },
    },
  ],
})
