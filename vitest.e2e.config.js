import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.js'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    // the default 1s is too short for a real app to react
    expect: { poll: { timeout: 5000 } },
  },
})
