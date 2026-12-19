import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: ['src/aifit/engine/**', 'src/poker/domain/**', 'src/run/domain.ts', 'src/review/domain.ts', 'src/board/domain.ts', 'src/dispatch/domain.ts', 'src/run/relay.ts', 'src/aifit/engine/paths.ts', 'src/poker/domain/fit.ts'],
      thresholds: {
        'src/aifit/engine/**': { lines: 95 },
        'src/poker/domain/**': { lines: 90 },
        'src/run/domain.ts': { lines: 95 },
        'src/review/domain.ts': { lines: 95 },
        'src/board/domain.ts': { lines: 95 },
        'src/dispatch/domain.ts': { lines: 95 },
        'src/run/relay.ts': { lines: 95 },
        'src/aifit/engine/paths.ts': { lines: 95 },
        'src/poker/domain/fit.ts': { lines: 95 },
      },
    },
  },
});
