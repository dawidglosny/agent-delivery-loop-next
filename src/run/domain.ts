// Structured run results (ROADMAP "Then": Structured run results). Pure: no Forge imports.
// A run result is the agent's own report, recorded by a person. It is never review sign-off.
import type { LaneKind, LaneMode } from '../aifit/engine/types';
import { runFit } from '../poker/domain/fit';
import { REPORT_STATUSES } from '../brief/domain';

export const RUNS_PROPERTY_KEY = 'next.adl.runs';
export const RUNS_SCHEMA_VERSION = 1;

export type RunStatus = (typeof REPORT_STATUSES)[number];
export const RUN_STATUSES: readonly RunStatus[] = REPORT_STATUSES;
export type GateResult = 'pass' | 'fail' | 'not-run' | 'not-reported';
export const GATE_RESULTS: readonly GateResult[] = ['pass', 'fail', 'not-run', 'not-reported'];

export type RunGate = { name: string; result: GateResult; evidence: string };

export type Run = {
  id: string;
  /** The decision this run belongs to (its decidedAt); a re-decide starts a new set of runs. */
  decidedAt: string;
  lane: string | null;
  laneMode: LaneMode | null;
  /** One of RUN_STATUSES when written; read leniently, so a newer status still shows. */
  status: string;
  summary: string;
  files: string[];
  pullRequest: string | null;
  gates: RunGate[];
  openQuestions: string;
  recordedBy: string;
  recordedAt: string;
  /**
   * Optional (added with the delegate-relay paste): which tool's result file the form was filled from. Client-supplied
   * provenance, not verification. Old runs have none and read as before.
   */
  source?: RunSource;
};

/** Written as kind 'delegate-relay', version 1; read leniently so another kind still shows. */
export type RunSource = { kind: string; version: number; tool: string };
const TOOL = /^[a-z0-9-]{1,30}$/;

/** The only source a person can record today. Anything else is dropped, never stored. */
export function parseSource(v: unknown): RunSource | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (o.kind !== 'delegate-relay' || o.version !== 1 || typeof o.tool !== 'string' || !TOOL.test(o.tool)) return undefined;
  return { kind: 'delegate-relay', version: 1, tool: o.tool };
}

export function sourceText(s: RunSource | undefined): string | null {
  if (!s) return null;
  if (s.kind === 'delegate-relay') return `Pasted from a delegate-relay v${s.version} result (${s.tool}).`;
  if (s.kind === 'agent-report') return 'Reported by the agent itself through Rovo or MCP.';
  return "Pasted from another tool's result.";
}

/** Public contract `next.adl.runs`. latestStatus is duplicated for the nextAdlRunStatus JQL alias. */
export type RunsProperty = { schemaVersion: 1; latestStatus: string | null; runs: Run[] };

export const MAX_RUNS = 10;
export const MAX_SUMMARY = 1000;
export const MAX_QUESTIONS = 500;
export const MAX_FILES = 30;
export const MAX_FILE_CHARS = 150;
export const MAX_EVIDENCE = 120;
export const MAX_PR_CHARS = 300;
/** Issue properties are capped at 32 KB; keep headroom for the JSON envelope and Jira's own accounting. */
export const PROPERTY_BUDGET_BYTES = 28_000;
/** One run must leave room for at least two runs in the budget. */
export const RUN_BUDGET_BYTES = 12_000;

export type RunError = { code: 'VALIDATION'; message: string; field?: string };
export type RunOutcome<T> = { ok: true; value: T } | { ok: false; error: RunError };
const ok = <T>(value: T): RunOutcome<T> => ({ ok: true, value });
const invalid = <T = never>(message: string, field?: string): RunOutcome<T> => ({
  ok: false,
  error: { code: 'VALIDATION', message, ...(field ? { field } : {}) },
});

export const bytesOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Multi-line text: CRLF to LF, control characters other than newline and tab removed, trimmed. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/g;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim() : '');
/** One line: whitespace collapsed. */
const oneLine = (v: unknown) => text(v).replace(/\s+/g, ' ');
const norm = (s: string) => oneLine(s).toLowerCase();

const EMPTY = new Set(['', '-', 'none', 'n/a', 'na', 'no', 'nothing', 'none.']);

/** The decision a run attaches to: agent or hybrid, decided. */
export type RunDecision = { option: string; decidedAt: string; lane?: string | null; laneMode?: LaneMode | null };

export type RunContext = {
  decision: RunDecision | null;
  /** The decided lane's current gates; empty without a lane. */
  laneGates: string[];
  id: string;
  recordedBy: string;
  recordedAt: string;
};

export function parsePullRequest(v: unknown): RunOutcome<string | null> {
  const raw = oneLine(v);
  if (!raw) return ok(null);
  const message = 'Enter the pull request as an https:// link, or leave it empty.';
  if (raw.length > MAX_PR_CHARS || /\s/.test(raw)) return invalid(message, 'pullRequest');
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return invalid(message, 'pullRequest');
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return invalid(message, 'pullRequest');
  return ok(url.toString());
}

/** Files as a list or as text with one file per line. Blank and "none" lines are skipped; duplicates dropped. */
export function parseFiles(v: unknown): RunOutcome<string[]> {
  const lines = Array.isArray(v) ? v.map(oneLine) : text(v).split('\n').map(oneLine);
  const out: string[] = [];
  for (const line of lines) {
    const f = line.replace(/^[-*•]\s+/, '').replace(/^`(.*)`$/, '$1').trim();
    if (EMPTY.has(f.toLowerCase())) continue;
    if (f.length > MAX_FILE_CHARS) return invalid(`Files touched: each file at most ${MAX_FILE_CHARS} characters.`, 'files');
    if (!out.includes(f)) out.push(f);
  }
  if (out.length > MAX_FILES) return invalid(`Files touched: list at most ${MAX_FILES} files.`, 'files');
  return ok(out);
}

/** Matches a reported gate to the lane's gate: same text, or one contains the other. */
export function matchGate(reported: string, laneGates: string[]): string | null {
  const r = norm(reported);
  if (r.length < 2) return null;
  const exact = laneGates.find((g) => norm(g) === r);
  if (exact) return exact;
  return laneGates.find((g) => r.length >= 3 && (norm(g).includes(r) || r.includes(norm(g)))) ?? null;
}

/** Every lane gate gets an entry: reported ones keep their result, the rest read "not reported". */
export function gatesFor(input: unknown, laneGates: string[]): { gates: RunGate[]; dropped: string[] } {
  const given = Array.isArray(input) ? input : [];
  const found = new Map<string, RunGate>();
  const dropped: string[] = [];
  for (const g of given) {
    const o = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
    const name = oneLine(o.name);
    if (!name) continue;
    const lane = matchGate(name, laneGates);
    if (!lane) {
      if (!dropped.includes(name)) dropped.push(name.slice(0, 80));
      continue;
    }
    if (found.has(lane)) continue;
    const result = GATE_RESULTS.includes(o.result as GateResult) ? (o.result as GateResult) : 'not-reported';
    found.set(lane, { name: lane, result, evidence: oneLine(o.evidence).slice(0, MAX_EVIDENCE) });
  }
  return {
    gates: laneGates.map((g) => found.get(g) ?? { name: g, result: 'not-reported', evidence: '' }),
    dropped,
  };
}

const FIELD_NAME: Record<string, string> = {
  summary: 'the summary',
  files: 'the files list',
  openQuestions: 'the open questions',
  gates: 'the gate evidence',
};

/** Server-side validation of a run someone records. Untrusted input in, a stored Run out. */
export function validateRun(input: unknown, ctx: RunContext): RunOutcome<{ run: Run; droppedGates: string[] }> {
  const d = ctx.decision;
  if (!d || (d.option !== 'agent' && d.option !== 'hybrid')) {
    return invalid('Finalize an agent or hybrid decision before recording a run.');
  }
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;

  if (!RUN_STATUSES.includes(o.status as RunStatus)) return invalid(`Pick a status: ${RUN_STATUSES.join(', ')}.`, 'status');

  const summary = text(o.summary);
  if (!summary) return invalid('Add a summary of what the agent reported.', 'summary');
  if (summary.length > MAX_SUMMARY) return invalid(`Summary: at most ${MAX_SUMMARY} characters.`, 'summary');

  const openQuestions = text(o.openQuestions);
  if (openQuestions.length > MAX_QUESTIONS) return invalid(`Open questions: at most ${MAX_QUESTIONS} characters.`, 'openQuestions');

  for (const g of Array.isArray(o.gates) ? o.gates : []) {
    const ev = oneLine((g as Record<string, unknown> | null)?.evidence);
    if (ev.length > MAX_EVIDENCE) return invalid(`Gate evidence: at most ${MAX_EVIDENCE} characters per gate.`, 'gates');
  }

  const files = parseFiles(o.files);
  if (!files.ok) return files;
  const pr = parsePullRequest(o.pullRequest);
  if (!pr.ok) return pr;
  const { gates, dropped } = gatesFor(o.gates, ctx.laneGates);

  const run: Run = {
    id: ctx.id,
    decidedAt: d.decidedAt,
    lane: d.lane ?? null,
    laneMode: d.laneMode ?? null,
    status: o.status as RunStatus,
    summary: EMPTY.has(summary.toLowerCase()) ? '' : summary,
    files: files.value,
    pullRequest: pr.value,
    gates,
    openQuestions: EMPTY.has(openQuestions.toLowerCase()) ? '' : openQuestions,
    recordedBy: ctx.recordedBy,
    recordedAt: ctx.recordedAt,
  };
  const source = parseSource(o.source);
  if (source) run.source = source;
  if (!run.summary) return invalid('Add a summary of what the agent reported.', 'summary');

  // Byte budget (multi-byte text can pass the character caps and still be large).
  if (bytesOf(run) > RUN_BUDGET_BYTES) {
    const sizes = {
      summary: bytesOf(run.summary),
      files: bytesOf(run.files),
      openQuestions: bytesOf(run.openQuestions),
      gates: bytesOf(run.gates),
    };
    const biggest = (Object.keys(sizes) as (keyof typeof sizes)[]).sort((a, b) => sizes[b] - sizes[a])[0]!;
    return invalid(`This run is too large to store. Shorten ${FIELD_NAME[biggest]}.`, biggest);
  }
  return ok({ run, droppedGates: dropped });
}

/**
 * A retried save keeps its id. An id that belongs to someone else's run gets the fresh id instead,
 * so nobody can overwrite another person's run by sending its id. A run that already has a verdict
 * is never rewritten either: the save becomes a new run, which makes that verdict out of date.
 * `reviewed` is null when the verdicts could not be read; then no stored run is rewritten (fail closed).
 */
export function claimId(existing: Run[], run: Run, freshId: string, reviewed: ReadonlySet<string> | null = new Set()): Run {
  const taken = existing.find((r) => r.id === run.id);
  if (!taken) return run;
  const locked = taken.recordedBy !== run.recordedBy || reviewed === null || reviewed.has(taken.id);
  return locked ? { ...run, id: freshId } : run;
}

/**
 * Adds a run to the stored ones: replaces the same person's run with the same id (a retried save), keeps the newest
 * MAX_RUNS, then drops the oldest until the property fits PROPERTY_BUDGET_BYTES.
 */
export function appendRun(existing: Run[], run: Run): RunsProperty {
  let runs = [...existing.filter((r) => !(r.id === run.id && r.recordedBy === run.recordedBy)), run].slice(-MAX_RUNS);
  const build = (rs: Run[]): RunsProperty => ({ schemaVersion: 1, latestStatus: rs.at(-1)?.status ?? null, runs: rs });
  while (runs.length > 1 && bytesOf(build(runs)) > PROPERTY_BUDGET_BYTES) runs = runs.slice(1);
  return build(runs);
}

/** `unverified`: the runs have no stored copy in the app (see ledger/domain): nothing counts. */
export type ReadRuns = { ok: true; runs: Run[] } | { ok: false; unverified?: true };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function readSource(v: unknown): { source?: RunSource } {
  if (!v || typeof v !== 'object') return {};
  const o = v as Record<string, unknown>;
  return { source: { kind: str(o.kind) || 'other', version: typeof o.version === 'number' ? o.version : 0, tool: str(o.tool).slice(0, 30) } };
}

/**
 * Reads the stored property. Missing → no runs. A newer schema or an unreadable value → not ok,
 * so the caller disables recording instead of overwriting data it does not understand.
 */
export function readRuns(raw: unknown): ReadRuns {
  if (raw === undefined || raw === null) return { ok: true, runs: [] };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const p = raw as Record<string, unknown>;
  if (p.unverified === true) return { ok: false, unverified: true };
  if (typeof p.schemaVersion === 'number' && p.schemaVersion > RUNS_SCHEMA_VERSION) return { ok: false };
  if (!Array.isArray(p.runs)) return { ok: false };
  const runs: Run[] = [];
  for (const r of p.runs) {
    // An entry without an id or time can't be read: the whole value is unreadable, so a save never
    // writes it back without that entry (fail closed, like a newer schema).
    if (!r || typeof r !== 'object') return { ok: false };
    const o = r as Record<string, unknown>;
    if (!str(o.id) || !str(o.recordedAt)) return { ok: false };
    runs.push({
      id: str(o.id),
      decidedAt: str(o.decidedAt),
      lane: str(o.lane) || null,
      laneMode: (str(o.laneMode) || null) as LaneMode | null,
      status: str(o.status),
      summary: str(o.summary),
      files: Array.isArray(o.files) ? o.files.filter((f): f is string => typeof f === 'string') : [],
      pullRequest: str(o.pullRequest) || null,
      gates: Array.isArray(o.gates)
        ? o.gates
            .filter((g): g is Record<string, unknown> => !!g && typeof g === 'object' && !!str((g as Record<string, unknown>).name))
            .map((g) => ({ name: str(g.name), result: (str(g.result) || 'not-reported') as GateResult, evidence: str(g.evidence) }))
        : [],
      openQuestions: str(o.openQuestions),
      recordedBy: str(o.recordedBy),
      recordedAt: str(o.recordedAt),
      ...readSource(o.source),
    });
  }
  return { ok: true, runs };
}

// ---------- view

export type Appearance = 'success' | 'removed' | 'moved' | 'inprogress' | 'default';

export const STATUS_LABEL: Record<RunStatus, string> = {
  completed: 'Completed',
  failed: 'Failed',
  timeout: 'Timed out',
  stalled: 'Stalled',
  'needs-input': 'Needs input',
};
const STATUS_APPEARANCE: Record<RunStatus, Appearance> = {
  completed: 'success',
  failed: 'removed',
  timeout: 'moved',
  stalled: 'moved',
  'needs-input': 'inprogress',
};
export const GATE_LABEL: Record<GateResult, string> = {
  pass: 'pass',
  fail: 'fail',
  'not-run': 'not run',
  'not-reported': 'not reported',
};

export const NOT_REPORTED = 'Not reported';
export const SELF_REPORT = 'Reported by the agent, not verified. A completed run is not a review sign-off.';
export const NO_RUNS = 'No run recorded yet. When the agent reports back, record its result here.';
export const SHOWN_FILES = 10;

export type RunView = {
  id: string;
  status: string;
  statusLabel: string;
  appearance: Appearance;
  summary: string;
  files: string[];
  moreFiles: number;
  /** "Not reported" when the run has no files. */
  filesText: string | null;
  pullRequest: string | null;
  gates: { name: string; text: string; failed: boolean }[];
  openQuestions: string | null;
  recordedBy: string;
  recordedAt: string;
  /** Provenance only: "Pasted from a delegate-relay v1 result (codex)." */
  sourceText: string | null;
  /** Files the run lists outside its lane's kind ("2 files outside the Tests lane: …"), or null. */
  outsideText: string | null;
};

export const statusLabel = (s: string) => STATUS_LABEL[s as RunStatus] ?? 'Unknown status';

export function toRunView(r: Run, lane?: { name: string; kind?: LaneKind } | null): RunView {
  return {
    id: r.id,
    status: r.status,
    statusLabel: statusLabel(r.status),
    appearance: STATUS_APPEARANCE[r.status as RunStatus] ?? 'default',
    summary: r.summary || NOT_REPORTED,
    files: r.files.slice(0, SHOWN_FILES),
    moreFiles: Math.max(0, r.files.length - SHOWN_FILES),
    filesText: r.files.length ? null : NOT_REPORTED,
    pullRequest: r.pullRequest,
    gates: r.gates.map((g) => {
      const label = GATE_LABEL[g.result] ?? GATE_LABEL['not-reported'];
      return { name: g.name, text: g.evidence ? `${label} · ${g.evidence}` : label, failed: g.result === 'fail' };
    }),
    openQuestions: r.openQuestions || null,
    recordedBy: r.recordedBy,
    recordedAt: r.recordedAt,
    sourceText: sourceText(r.source),
    outsideText: runFit(lane, r.files, r.source?.kind === 'delegate-relay')?.text ?? null,
  };
}

export type RunsView = { current: RunView[]; earlierCount: number; earlierText: string | null };

/** Runs of the current decision, newest first; runs of earlier decisions are only counted. */
export function runsView(runs: Run[], decidedAt: string | null, lane?: { name: string; kind?: LaneKind } | null): RunsView {
  const current = runs.filter((r) => decidedAt !== null && r.decidedAt === decidedAt).reverse().map((r) => toRunView(r, lane));
  const earlierCount = runs.length - current.length;
  return {
    current,
    earlierCount,
    earlierText: earlierCount ? `${earlierCount} ${earlierCount === 1 ? 'run' : 'runs'} for an earlier decision` : null,
  };
}

/** Latest run status of the current decision, for the board (null when none). */
export function lastRun(runs: Run[], decidedAt: string | null): { status: string; label: string; appearance: Appearance } | null {
  const r = [...runs].reverse().find((x) => decidedAt !== null && x.decidedAt === decidedAt);
  return r ? { status: r.status, label: statusLabel(r.status), appearance: STATUS_APPEARANCE[r.status as RunStatus] ?? 'default' } : null;
}

/** One read-only line for Rovo: the latest run's status only, never the agent's text. */
export function latestRunText(raw: unknown, decidedAt: string | null): string | null {
  const r = readRuns(raw);
  if (!r.ok) return null;
  const last = [...r.runs].reverse().find((x) => decidedAt !== null && x.decidedAt === decidedAt);
  if (!last) return null;
  return `Latest agent run: ${statusLabel(last.status)}, recorded ${last.recordedAt.slice(0, 10)} (reported by the agent, not verified).`;
}

// ---------- paste report

export type RunDraft = {
  status: RunStatus | '';
  summary: string;
  files: string;
  pullRequest: string;
  gates: { name: string; result: GateResult; evidence: string }[];
  openQuestions: string;
};

const LABELS: Record<string, keyof RunDraft | 'checks'> = {
  status: 'status',
  summary: 'summary',
  gates: 'gates',
  checks: 'checks',
  'files touched': 'files',
  files: 'files',
  'pull request': 'pullRequest',
  pr: 'pullRequest',
  'open questions': 'openQuestions',
  questions: 'openQuestions',
};
const LABEL_LINE = /^\s*(?:[-*•]\s*)?(?:\*\*|__)?\s*(status|summary|gates|checks|files touched|files|pull request|pr|open questions|questions)\s*(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.*)$/i;
const GATE_LINE = /^(.*?)\s*(?::|—|–|-|=)\s*(passed|pass|ok|failed|fail|not[\s-]run|skipped)\b[\s:,;.()—–-]*(.*?)\)?$/i;

const GATE_SPLIT = /;\s*(?=[^;]*?(?::|—|–|-|=)\s*(?:passed|pass|ok|failed|fail|not[\s-]run|skipped)\b)/i;

function gateResultOf(word: string): GateResult {
  const w = word.toLowerCase().replace(/\s+/g, '-');
  if (w === 'pass' || w === 'passed' || w === 'ok') return 'pass';
  if (w === 'fail' || w === 'failed') return 'fail';
  return 'not-run';
}

/**
 * Fills a draft from the "Report back" text the agent returned (the brief's template). Tolerant:
 * unknown lines are ignored and a garbled report gives a partial draft. Never throws.
 */
export function parseReport(input: string, laneGates: string[]): { draft: RunDraft; droppedGates: string[]; found: boolean } {
  const sections: Partial<Record<keyof RunDraft | 'checks', string[]>> = {};
  let current: keyof RunDraft | 'checks' | null = null;
  for (const line of String(input ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const m = LABEL_LINE.exec(line);
    if (m) {
      current = LABELS[m[1]!.toLowerCase()]!;
      sections[current] = m[2]!.trim() ? [m[2]!.trim()] : [];
      continue;
    }
    if (/^\s*#{1,6}\s/.test(line)) {
      current = null;
      continue;
    }
    if (current) sections[current]!.push(line.trim());
  }
  const join = (k: keyof RunDraft) => (sections[k] ?? []).join('\n').replace(/\n{3,}/g, '\n\n').trim();

  const statusText = (sections.status ?? []).join(' ').toLowerCase().replace(/needs\s+input/, 'needs-input');
  const status = RUN_STATUSES.find((s) => new RegExp(`\\b${s}\\b`).test(statusText)) ?? '';

  const gateLines = [...(sections.gates ?? []), ...(sections.checks ?? [])]
    // Several gates on one line ("A: pass (…); B: fail") split where the next gate starts.
    .flatMap((l) => l.split(GATE_SPLIT))
    .map((l) => l.replace(/^[-*•]\s*/, '').replace(/^\[[ xX]\]\s*/, '').trim())
    .filter(Boolean);
  const reported: { name: string; result: GateResult; evidence: string }[] = [];
  for (const l of gateLines) {
    const m = GATE_LINE.exec(l);
    if (m && m[1]!.trim()) {
      reported.push({ name: m[1]!.replace(/[`*]/g, '').trim(), result: gateResultOf(m[2]!), evidence: m[3]!.trim().slice(0, MAX_EVIDENCE) });
    }
  }
  const { gates, dropped } = gatesFor(reported, laneGates);

  const pr = /https:\/\/[^\s)<>\]]+/.exec(join('pullRequest'));
  const questions = join('openQuestions');
  const draft: RunDraft = {
    status,
    summary: join('summary').slice(0, MAX_SUMMARY),
    files: (sections.files ?? [])
      .flatMap((l) => (l.includes(',') && !l.startsWith('-') ? l.split(',') : [l]))
      .map((l) => l.replace(/^[-*•]\s*/, '').replace(/`/g, '').trim())
      .filter((l) => l && !EMPTY.has(l.toLowerCase()))
      .join('\n'),
    pullRequest: pr ? pr[0].replace(/[.,;:!?]+$/, '') : '',
    gates,
    openQuestions: EMPTY.has(questions.toLowerCase()) ? '' : questions.slice(0, MAX_QUESTIONS),
  };
  const found = Object.keys(sections).length > 0;
  return { draft, droppedGates: dropped, found };
}
