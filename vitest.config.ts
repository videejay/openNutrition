import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup-i18n.ts'],
    environment: 'node',
    // integration tests each boot an in-memory PGlite; give them room
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
