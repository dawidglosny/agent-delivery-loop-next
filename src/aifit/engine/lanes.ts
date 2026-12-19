// Agent lanes (ROADMAP "Next: lanes with guardrails"). Pure, no Forge imports.
import type { Lane, LaneKind, LaneMode, LaneImplementer } from './types';

/**
 * v2 added `scope`, v3 `kind`. v1 lanes read with an empty scope; lanes without a kind get one
 * inferred from the default keys (tests, docs, ui), every other lane `any` (no fit check).
 */
export const LANES_VERSION = 3;
export const MAX_LANES = 12;
export const MAX_GATES = 10;
export const MAX_SCOPE = 10;
export const MAX_SCOPE_CHARS = 200;

export const LANE_IMPLEMENTERS: LaneImplementer[] = ['claude-code', 'codex', 'cursor', 'copilot', 'rovo-dev', 'other'];
export const LANE_MODES: LaneMode[] = ['plan-first', 'edit', 'autonomous-run'];

export const IMPLEMENTER_NAME: Record<LaneImplementer, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  copilot: 'GitHub Copilot',
  'rovo-dev': 'Rovo Dev',
  other: 'Other',
};

export const MODE_NAME: Record<LaneMode, string> = {
  'plan-first': 'Plan first, then edit',
  edit: 'Edit with confirmation',
  'autonomous-run': 'Autonomous run',
};

export const LANE_KINDS: LaneKind[] = ['any', 'tests', 'docs', 'ui'];
export const KIND_NAME: Record<LaneKind, string> = {
  any: 'Any work',
  tests: 'Tests only',
  docs: 'Docs only',
  ui: 'UI and its tests',
};
/** The kind a lane saved before v3 gets: only the default keys are inferred. */
const INFERRED_KIND: Record<string, LaneKind> = { tests: 'tests', docs: 'docs', ui: 'ui' };

export const LANE_KEY = /^[a-z][a-z0-9-]{1,23}$/;

export const DEFAULT_LANES: Lane[] = [
  {
    key: 'feature',
    name: 'Feature',
    implementer: 'claude-code',
    model: '',
    mode: 'plan-first',
    gates: ['Unit tests pass', 'Type check passes', 'Human code review'],
    scope: [],
    kind: 'any',
  },
  {
    key: 'tests',
    name: 'Tests',
    implementer: 'claude-code',
    model: '',
    mode: 'autonomous-run',
    gates: ['Unit tests pass', 'No production code changed'],
    scope: ['Only test files and test fixtures change'],
    kind: 'tests',
  },
  {
    key: 'ui',
    name: 'UI',
    implementer: 'claude-code',
    model: '',
    mode: 'plan-first',
    gates: ['Unit tests pass', 'Visual check in light and dark mode', 'Human code review'],
    scope: ['Only UI components, styles and their tests change'],
    kind: 'ui',
  },
  {
    key: 'docs',
    name: 'Docs',
    implementer: 'claude-code',
    model: '',
    mode: 'autonomous-run',
    gates: ['Links resolve', 'Only documentation files changed'],
    scope: ['Only documentation files change'],
    kind: 'docs',
  },
];

/**
 * A lane is autonomous when, and only when, its mode is `autonomous-run`: the agent
 * runs without step-by-step human confirmation. Fail-closed rules key off this.
 */
export const isAutonomous = (lane: Pick<Lane, 'mode'>): boolean => lane.mode === 'autonomous-run';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
/** One line of admin text: inner line breaks and runs of spaces collapse, so it stays one list item. */
const line = (v: unknown): string => str(v).replace(/\s+/g, ' ');
const lines = (v: unknown): string[] => (Array.isArray(v) ? v.map(line).filter(Boolean) : []);

/**
 * Coerces one untrusted lane (stored data or an admin draft) into the Lane shape.
 * Values keep their content so validation can report them; nothing is invented.
 * Unknown fields (such as an `autonomous` flag) are dropped: autonomy comes from the mode.
 */
export function coerceLane(raw: unknown): Lane {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    key: str(r.key).toLowerCase(),
    // Name and model end up in the brief: one line each, so a line break cannot add a heading.
    name: line(r.name),
    implementer: str(r.implementer) as LaneImplementer,
    model: line(r.model),
    mode: str(r.mode) as LaneMode,
    gates: lines(r.gates),
    // Lanes saved before v2 have no scope: they read with none.
    scope: lines(r.scope),
    // Lanes saved before v3 have no kind: inferred for the default keys, otherwise any (no check).
    kind: LANE_KINDS.includes(r.kind as LaneKind) ? (r.kind as LaneKind) : r.kind === undefined ? (INFERRED_KIND[str(r.key).toLowerCase()] ?? 'any') : 'any',
  };
}

/**
 * Reads stored lanes. Settings saved before lanes existed (no `lanes` field, or
 * not an array) get the defaults; an empty list saved by an admin stays empty.
 */
export function readLanes(raw: unknown): Lane[] {
  if (!Array.isArray(raw)) return DEFAULT_LANES.map((l) => ({ ...l, gates: [...l.gates], scope: [...l.scope] }));
  return raw.slice(0, MAX_LANES).map(coerceLane);
}

export type LaneError = { field: string; message: string };

export function validateLanes(lanes: Lane[]): LaneError[] {
  const errors: LaneError[] = [];
  if (lanes.length > MAX_LANES) errors.push({ field: 'lanes', message: `Use at most ${MAX_LANES} lanes.` });
  const seen = new Set<string>();
  lanes.forEach((l, i) => {
    const at = (f: string) => `lanes.${i}.${f}`;
    const label = l.name || l.key || `Lane ${i + 1}`;
    if (!LANE_KEY.test(l.key)) {
      errors.push({ field: at('key'), message: `${label}: the key must be 2 to 24 lowercase letters, digits or dashes, starting with a letter.` });
    } else if (seen.has(l.key)) {
      errors.push({ field: at('key'), message: `${label}: the key "${l.key}" is already used by another lane.` });
    }
    seen.add(l.key);
    if (l.name.length < 1 || l.name.length > 40) errors.push({ field: at('name'), message: `${label}: use a name of 1 to 40 characters.` });
    if (!LANE_IMPLEMENTERS.includes(l.implementer)) errors.push({ field: at('implementer'), message: `${label}: pick an implementer.` });
    if (!LANE_MODES.includes(l.mode)) errors.push({ field: at('mode'), message: `${label}: pick a mode.` });
    if (l.model.length > 60) errors.push({ field: at('model'), message: `${label}: use a model name of at most 60 characters.` });
    if (l.gates.length < 1 || l.gates.length > MAX_GATES || l.gates.some((g) => g.length > 80)) {
      errors.push({ field: at('gates'), message: `${label}: list 1 to ${MAX_GATES} verification gates of at most 80 characters.` });
    }
    if (l.scope.length > MAX_SCOPE || l.scope.some((s) => s.length > MAX_SCOPE_CHARS)) {
      errors.push({ field: at('scope'), message: `${label}: list at most ${MAX_SCOPE} scope lines of at most ${MAX_SCOPE_CHARS} characters.` });
    }
  });
  return errors;
}
