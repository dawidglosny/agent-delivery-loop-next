import { describe, expect, it } from 'vitest';
import { DEFAULT_LANES, MAX_LANES, MAX_SCOPE, MAX_SCOPE_CHARS, coerceLane, isAutonomous, readLanes, validateLanes } from '../../src/aifit/engine/lanes';
import { DEFAULT_SETTINGS, mergeSettings, nextSettings, scoringFieldsChanged, validateSettings } from '../../src/aifit/engine/settings';
import type { Lane, Settings } from '../../src/aifit/engine/types';
import { applyDraft } from '../../src/admin/resolvers';

const lane = (over: Partial<Lane> = {}): Lane => ({ ...DEFAULT_LANES[0]!, gates: ['Tests pass'], ...over });
const fields = (lanes: Lane[]) => validateLanes(lanes).map((e) => e.field);

describe('lane defaults', () => {
  it('ships feature, tests, ui and docs, all valid', () => {
    expect(DEFAULT_LANES.map((l) => l.key)).toEqual(['feature', 'tests', 'ui', 'docs']);
    expect(validateLanes(DEFAULT_LANES)).toEqual([]);
    expect(validateSettings(DEFAULT_SETTINGS)).toEqual([]);
  });

  it('keeps the non-autonomous lanes behind a human code review', () => {
    for (const l of DEFAULT_LANES.filter((x) => !isAutonomous(x))) expect(l.gates).toContain('Human code review');
  });
});

describe('lane autonomy', () => {
  it('comes from the mode only', () => {
    expect(DEFAULT_LANES.filter(isAutonomous).map((l) => l.key)).toEqual(['tests', 'docs']);
    expect(isAutonomous({ mode: 'autonomous-run' })).toBe(true);
    expect(isAutonomous({ mode: 'plan-first' })).toBe(false);
    expect(isAutonomous({ mode: 'edit' })).toBe(false);
  });

  it('ignores a stray autonomous flag in stored data', () => {
    const lane = coerceLane({ ...DEFAULT_LANES[0], autonomous: true });
    expect(lane).not.toHaveProperty('autonomous');
    expect(isAutonomous(lane)).toBe(false);
  });
});

describe('validateLanes', () => {
  it('rejects bad and duplicate keys', () => {
    expect(fields([lane({ key: 'Feature' })])).toEqual(['lanes.0.key']);
    expect(fields([lane({ key: '1x' })])).toEqual(['lanes.0.key']);
    expect(fields([lane({ key: 'x' })])).toEqual(['lanes.0.key']);
    expect(fields([lane({ key: 'a'.repeat(25) })])).toEqual(['lanes.0.key']);
    const dup = validateLanes([lane(), lane({ name: 'Other' })]);
    expect(dup).toHaveLength(1);
    expect(dup[0]!.field).toBe('lanes.1.key');
    expect(dup[0]!.message).toContain('already used');
  });

  it('rejects empty or long names, unknown implementer and mode, long model', () => {
    expect(fields([lane({ name: '' })])).toEqual(['lanes.0.name']);
    expect(fields([lane({ name: 'n'.repeat(41) })])).toEqual(['lanes.0.name']);
    expect(fields([lane({ implementer: 'devin' as Lane['implementer'] })])).toEqual(['lanes.0.implementer']);
    expect(fields([lane({ mode: 'yolo' as Lane['mode'] })])).toEqual(['lanes.0.mode']);
    expect(fields([lane({ model: 'm'.repeat(61) })])).toEqual(['lanes.0.model']);
  });

  it('needs 1 to 10 gates of at most 80 characters', () => {
    expect(fields([lane({ gates: [] })])).toEqual(['lanes.0.gates']);
    expect(fields([lane({ gates: Array(11).fill('g') })])).toEqual(['lanes.0.gates']);
    expect(fields([lane({ gates: ['g'.repeat(81)] })])).toEqual(['lanes.0.gates']);
  });

  it('caps the number of lanes and allows none', () => {
    const many = Array.from({ length: MAX_LANES + 1 }, (_, i) => lane({ key: `lane-${i}` }));
    expect(fields(many)).toEqual(['lanes']);
    expect(validateLanes([])).toEqual([]);
  });
});

describe('reading stored lanes', () => {
  it('gives settings saved before lanes existed the defaults', () => {
    const old = { ...DEFAULT_SETTINGS } as Partial<Settings>;
    delete old.lanes;
    delete old.lanesVersion;
    const s = mergeSettings(old);
    expect(s.lanes).toEqual(DEFAULT_LANES);
    expect(s.lanesVersion).toBe(3);
    expect(validateSettings(s)).toEqual([]);
  });

  it('returns copies of the defaults, not the shared constant', () => {
    const lanes = readLanes(undefined);
    lanes[0]!.gates.push('x');
    expect(DEFAULT_LANES[0]!.gates).not.toContain('x');
  });

  it('copies the defaults when nothing was ever saved', () => {
    const s = mergeSettings(undefined);
    expect(s.lanes).toEqual(DEFAULT_LANES);
    expect(s.lanes).not.toBe(DEFAULT_LANES);
  });

  it('keeps an empty list an admin saved', () => {
    expect(mergeSettings({ lanes: [] }).lanes).toEqual([]);
  });

  it('coerces malformed entries so validation can report them', () => {
    expect(coerceLane(null)).toEqual({ key: '', name: '', implementer: '', model: '', mode: '', gates: [], scope: [], kind: 'any' });
    expect(coerceLane({ key: ' Tests ', gates: [' a ', '', 3], autonomous: 'yes' })).toEqual({ key: 'tests', name: '', implementer: '', model: '', mode: '', gates: ['a'], scope: [], kind: 'tests' });
    expect(readLanes('nope')).toEqual(DEFAULT_LANES);
    expect(readLanes(Array(20).fill(DEFAULT_LANES[0]))).toHaveLength(MAX_LANES);
  });
});

describe('lane scope (lanes v2)', () => {
  it('reads v1 lanes saved without a scope with an empty one', () => {
    const v1 = DEFAULT_LANES.map(({ scope: _scope, kind: _kind, ...rest }) => rest);
    const s = mergeSettings({ lanesVersion: 1, lanes: v1 } as unknown as Partial<Settings>);
    expect(s.lanesVersion).toBe(3);
    expect(s.lanes.map((l) => l.kind)).toEqual(['any', 'tests', 'ui', 'docs']);
    expect(s.lanes.map((l) => l.scope)).toEqual([[], [], [], []]);
    expect(validateSettings(s)).toEqual([]);
  });

  it('defaults give tests, ui and docs a scope, feature none', () => {
    expect(Object.fromEntries(DEFAULT_LANES.map((l) => [l.key, l.scope.length]))).toEqual({ feature: 0, tests: 1, ui: 1, docs: 1 });
  });

  it('trims lines, drops empty ones and keeps each line on one line', () => {
    expect(coerceLane({ scope: ['  Only tests  ', '', 'a\n# heading', 7] }).scope).toEqual(['Only tests', 'a # heading']);
    expect(coerceLane({ gates: ['x\ny'] }).gates).toEqual(['x y']);
    expect(coerceLane({ name: 'Tests\n## Injected', model: ' a\n b ' })).toMatchObject({ name: 'Tests ## Injected', model: 'a b' });
  });

  it('limits the number and length of scope lines', () => {
    expect(fields([lane({ scope: Array(MAX_SCOPE).fill('s') })])).toEqual([]);
    expect(fields([lane({ scope: Array(MAX_SCOPE + 1).fill('s') })])).toEqual(['lanes.0.scope']);
    expect(fields([lane({ scope: ['s'.repeat(MAX_SCOPE_CHARS + 1)] })])).toEqual(['lanes.0.scope']);
  });

  it('applyDraft coerces the scope', () => {
    const next = applyDraft(DEFAULT_SETTINGS, { lanes: [{ ...DEFAULT_LANES[1], scope: [' a ', ''] }] as Lane[] });
    expect(next.lanes[0]!.scope).toEqual(['a']);
  });
});

describe('lane kind (lanes v3)', () => {
  it('reads v2 lanes without a kind: default keys inferred, every other lane any', () => {
    const v2 = [...DEFAULT_LANES, lane({ key: 'tests-e2e', name: 'E2E' })].map(({ kind: _kind, ...rest }) => rest);
    const s = mergeSettings({ lanesVersion: 2, lanes: v2 } as unknown as Partial<Settings>);
    expect(s.lanes.map((l) => [l.key, l.kind])).toEqual([
      ['feature', 'any'],
      ['tests', 'tests'],
      ['ui', 'ui'],
      ['docs', 'docs'],
      ['tests-e2e', 'any'],
    ]);
    expect(validateSettings(s)).toEqual([]);
  });

  it('keeps a saved kind, and reads an unknown one as any', () => {
    expect(coerceLane({ key: 'tests', kind: 'any' }).kind).toBe('any');
    expect(coerceLane({ key: 'qa', kind: 'docs' }).kind).toBe('docs');
    expect(coerceLane({ key: 'tests', kind: 'e2e' }).kind).toBe('any');
  });

  it('defaults map the four lanes to their kinds', () => {
    expect(Object.fromEntries(DEFAULT_LANES.map((l) => [l.key, l.kind]))).toEqual({ feature: 'any', tests: 'tests', ui: 'ui', docs: 'docs' });
  });
});

describe('lanes and the rubric', () => {
  it('changing lanes does not start a new rubric version', () => {
    const changed: Settings = { ...DEFAULT_SETTINGS, lanes: [lane({ key: 'only' })] };
    expect(scoringFieldsChanged(DEFAULT_SETTINGS, changed)).toBe(false);
    expect(nextSettings(DEFAULT_SETTINGS, changed).rubricVersion).toBe(DEFAULT_SETTINGS.rubricVersion);
  });
});

describe('applyDraft lanes', () => {
  it('keeps stored lanes when the draft has none and coerces draft lanes', () => {
    expect(applyDraft(DEFAULT_SETTINGS, {}).lanes).toEqual(DEFAULT_SETTINGS.lanes);
    const next = applyDraft(DEFAULT_SETTINGS, { lanes: [{ key: ' QA ', name: 'QA', gates: ['x', ''] } as unknown as Lane] });
    expect(next.lanes).toEqual([{ key: 'qa', name: 'QA', implementer: '', model: '', mode: '', gates: ['x'], scope: [], kind: 'any' }]);
    expect(validateSettings(next).map((e) => e.field)).toEqual(['lanes.0.implementer', 'lanes.0.mode']);
  });
});
