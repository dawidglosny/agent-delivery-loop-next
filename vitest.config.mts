import { defineConfig } from 'vitest/config';

// Coverage gates on the pure modules: the scoring engine and every domain layer (no Forge imports).
const gated = {
  'src/aifit/engine/**': 95,
  'src/poker/domain/**': 90,
  'src/run/domain.ts': 95,
  'src/run/relay.ts': 95,
  'src/review/domain.ts': 95,
  'src/board/domain.ts': 95,
  'src/project/domain.ts': 95,
  'src/dispatch/domain.ts': 95,
  'src/brief/domain.ts': 95,
  'src/outcome/domain.ts': 95,
  'src/outcome/lanes.ts': 95,
  'src/rovo/format.ts': 95,
  'src/ledger/domain.ts': 95,
  'src/shared/index-date.ts': 95,
  'src/aifit/score-index.ts': 95,
};

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      include: Object.keys(gated),
      thresholds: Object.fromEntries(Object.entries(gated).map(([glob, lines]) => [glob, { lines }])),
    },
  },
});
