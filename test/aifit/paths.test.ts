import { describe, expect, it } from 'vitest';
import { extractPaths, needsRescore, pathKind } from '../../src/aifit/engine';
import { MAX_PATHS } from '../../src/aifit/engine/paths';

describe('pathKind', () => {
  it('classifies with the precedence test > docs > ui > code', () => {
    expect(pathKind('src/pay.ts')).toBe('code');
    expect(pathKind('services/export/worker.ts')).toBe('code');
    expect(pathKind('test/export/retry.test.ts')).toBe('test');
    expect(pathKind('src/__tests__/pay.ts')).toBe('test');
    expect(pathKind('src/Button.test.tsx')).toBe('test'); // a UI test is a test
    expect(pathKind('pkg/pay_test.go')).toBe('test');
    expect(pathKind('tests/fixtures/data.json')).toBe('test');
    expect(pathKind('docs/setup.md')).toBe('docs');
    expect(pathKind('src/components/README.md')).toBe('docs'); // docs before ui
    expect(pathKind('README.md')).toBe('docs');
    expect(pathKind('src/components/Button.tsx')).toBe('ui');
    expect(pathKind('src/styles/main.scss')).toBe('ui');
    expect(pathKind('src/frontend/state.ts')).toBe('ui');
    expect(pathKind('src/api/handler.ts')).toBe('code');
  });
});

describe('extractPaths', () => {
  it('finds paths in text and code, not in URLs, versions or domains', () => {
    const text = [
      'The worker lives in services/export/worker.ts and uses ./src/http/client.ts.',
      'See https://github.com/acme/repo/blob/main/src/ignored.ts and example.com.',
      'Upgrade to 2.10.3, then update README.md and docs/retry.md.',
      'tests: test/export/retry.test.ts',
    ].join('\n');
    expect(extractPaths(text)).toEqual([
      { path: 'services/export/worker.ts', kind: 'code' },
      { path: 'src/http/client.ts', kind: 'code' },
      { path: 'README.md', kind: 'docs' },
      { path: 'docs/retry.md', kind: 'docs' },
      { path: 'test/export/retry.test.ts', kind: 'test' },
    ]);
  });

  it('dedupes, caps the count and skips over-long paths', () => {
    const many = Array.from({ length: 8 }, (_, i) => `src/f${i}.ts`).join(' ');
    expect(extractPaths(`src/f0.ts ${many}`)).toHaveLength(MAX_PATHS);
    expect(extractPaths(`src/f0.ts and src/f0.ts`)).toEqual([{ path: 'src/f0.ts', kind: 'code' }]);
    expect(extractPaths(`${'a/'.repeat(70)}x.ts`)).toEqual([]);
    expect(extractPaths('')).toEqual([]);
    expect(extractPaths('Nothing to see here, no files.')).toEqual([]);
    expect(extractPaths('email me at dev@acme.io')).toEqual([]);
  });
});

describe('needsRescore', () => {
  const fresh = { inputHash: 'h', rubricVersion: 2, isEmpty: false, paths: [] };
  it('keeps a fresh result with paths', () => {
    expect(needsRescore(fresh, 'h', 2)).toBe(false);
  });
  it('recomputes once a result saved before paths or isEmpty existed', () => {
    expect(needsRescore({ inputHash: 'h', rubricVersion: 2, isEmpty: false }, 'h', 2)).toBe(true);
    expect(needsRescore({ inputHash: 'h', rubricVersion: 2, paths: [] }, 'h', 2)).toBe(true);
  });
  it('recomputes stale, missing or forced results', () => {
    expect(needsRescore(fresh, 'other', 2)).toBe(true);
    expect(needsRescore(fresh, 'h', 3)).toBe(true);
    expect(needsRescore(null, 'h', 2)).toBe(true);
    expect(needsRescore(fresh, 'h', 2, true)).toBe(true);
  });
});
