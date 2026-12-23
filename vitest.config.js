import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/main/**/*.test.js', 'tests/renderer/**/*.test.js'] },
})
