import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // All test files share one local MongoDB test database (taskflow_test).
    // Running files sequentially prevents them from clearing each other's data.
    fileParallelism: false,
  },
})
