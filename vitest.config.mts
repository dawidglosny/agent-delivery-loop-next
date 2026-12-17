import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/aifit/engine/**', 'src/poker/domain/**'],
      thresholds: {
        'src/aifit/engine/**': { lines: 95 },
        'src/poker/domain/**': { lines: 90 },
      },
    },
  },
});
