import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Runs under Electron's Node (ELECTRON_RUN_AS_NODE=1) so the native SQLite module matches the ABI.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      'electron-log/main': resolve('tests/mocks/log.ts'),
      'electron-updater': resolve('tests/mocks/updater.ts'),
      electron: resolve('tests/mocks/electron.ts')
    }
  },
  test: { include: ['tests/integration/**/*.test.ts'], environment: 'node', testTimeout: 600000, hookTimeout: 600000, pool: 'forks', poolOptions: { forks: { singleFork: true } } }
})
