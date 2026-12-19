import { describe, expect, it } from 'vitest';
import { parsePasted, porcelainPath, redactPaths, relayStatus, stripFence, MAX_PASTE_CHARS } from '../../src/run/relay';
import { appendRun, readRuns, toRunView, validateRun, type Run } from '../../src/run/domain';

// Shapes follow delegate-relay.result.v1 as written by skills/*-delegate/scripts/relay.mjs at commit b61f641.
const base = {
  schema: 'delegate-relay.result.v1',
  lane: 'default',
  laneSource: 'flag',
  tool: 'claude',
  workdir: '/Users/someone/repo',
  model: 'sonnet',
  effort: 'medium',
  maxTurns: null,
  maxBudgetUsd: null,
  timeout: '30m',
  readOnly: false,
  resumed: false,
  resumeLast: false,
  permissionMode: 'acceptEdits',
  toolSurface: ['Read', 'Edit'],
  shellSandbox: 'strict',
  dangerouslySkipPermissions: false,
  claudeVersion: '2.3.0',
  sessionId: 'sess-123',
  resultSubtype: 'success',
  numTurns: 12,
  usage: { input_tokens: 100, output_tokens: 50 },
  totalCostUsd: 0.42,
  startedAt: '2026-12-18T10:00:00.000Z',
  finishedAt: '2026-12-18T10:20:00.000Z',
  briefPath: '/tmp/x/brief.txt',
  eventsPath: '/tmp/x/events.jsonl',
  finalPath: '/tmp/x/final.txt',
  stderrPath: '/tmp/x/stderr.txt',
  settingsPath: '/tmp/x/profile.json',
  exitCode: 0,
  signal: null,
};

const TEMPLATE = [
  'Status: completed',
  'Summary: Added a retry with backoff for 503 responses.',
  'Gates:',
  '- tests: passed (42 tests)',
  '- lint: passed',
  'Pull request: https://github.com/acme/repo/pull/7',
  'Open questions: none',
].join('\n');

const paste = (o: Record<string, unknown>, gates = ['tests']) => parsePasted(JSON.stringify({ ...base, ...o }, null, 2), gates);
const ok = (r: ReturnType<typeof parsePasted>) => {
  if (!r.ok) throw new Error(r.message);
  return r;
};

describe('relay result.json', () => {
  it('fills a draft from a completed run that followed the template', () => {
    const r = ok(paste({ status: 'completed', finalMessage: TEMPLATE, touchedFiles: [' M src/export.ts', '?? test/export.test.ts'] }));
    expect(r.source).toEqual({ kind: 'delegate-relay', version: 1, tool: 'claude' });
    expect(r.draft.status).toBe('completed');
    expect(r.draft.summary).toBe('Added a retry with backoff for 503 responses.');
    expect(r.draft.files).toBe('src/export.ts\ntest/export.test.ts');
    expect(r.draft.pullRequest).toBe('https://github.com/acme/repo/pull/7');
    expect(r.draft.gates).toEqual([{ name: 'tests', result: 'pass', evidence: '42 tests' }]);
    expect(r.droppedGates).toEqual(['lint']);
    expect(r.notes[0]).toBe('Filled from a delegate-relay v1 result (claude). Status from the relay: Completed.');
    expect(r.notes.some((n) => n.startsWith('Files are the whole working tree'))).toBe(true);
    // Nothing local or costly ends up in the draft.
    expect(JSON.stringify(r.draft)).not.toMatch(/Users|sess-123|0\.42|tmp/);
  });

  it('uses the worse status when the agent reports one', () => {
    const r = ok(paste({ status: 'completed', finalMessage: TEMPLATE.replace('Status: completed', 'Status: needs input'), touchedFiles: [] }));
    expect(r.draft.status).toBe('needs-input');
    expect(r.notes).toContain("The relay reports Completed, but the agent's report says Needs input: the less favourable status is used.");
    expect(r.notes).toContain('The relay reports no changes in the working tree.');
    // A better report never upgrades a failed relay.
    expect(ok(paste({ status: 'failed', finalMessage: TEMPLATE, touchedFiles: [] })).draft.status).toBe('failed');
  });

  it('maps every relay status, never an unknown one to completed', () => {
    expect(relayStatus('timeout', 'claude')).toEqual({ status: 'timeout', note: null });
    // agy and cursor (--stall-timeout) report stalled.
    expect(relayStatus('stalled', 'agy')).toEqual({ status: 'stalled', note: null });
    expect(relayStatus('aborted', 'claude').status).toBe('failed');
    expect(relayStatus('codex_unavailable', 'codex')).toEqual({ status: 'failed', note: 'The implementer CLI (codex) was not available: recorded as Failed.' });
    expect(relayStatus('finished', 'claude')).toEqual({ status: null, note: 'Unknown relay status "finished": pick a status.' });
    expect(relayStatus(undefined, 'claude').note).toBe('Unknown relay status "missing": pick a status.');
    const r = ok(paste({ status: 'weird', finalMessage: 'Status: completed\nSummary: done' }));
    expect(r.draft.status).toBe('');
    expect(r.notes[0]).toMatch(/Status from the relay: unknown\.$/);
  });

  it('falls back to the final message, then to the relay error, for the summary', () => {
    const long = 'x'.repeat(1500);
    const r = ok(paste({ tool: 'codex', status: 'failed', finalMessage: long, touchedFiles: null }));
    expect(r.draft.summary).toHaveLength(1000);
    expect(r.notes).toContain("git couldn't report the files.");
    expect(r.source?.tool).toBe('codex');
    const t = ok(paste({ status: 'timeout', finalMessage: null, error: 'claude did not finish within --timeout 30m; killed by the relay watchdog' }));
    expect(t.draft.status).toBe('timeout');
    expect(t.draft.summary).toBe('claude did not finish within --timeout 30m; killed by the relay watchdog');
    const a = ok(paste({ status: 'aborted', finalMessage: '', touchedFiles: [] }));
    expect(a.notes).toContain('The relay reports the run was aborted by a signal: recorded as Failed.');
    // With the template present but no summary line, the person writes one.
    expect(ok(paste({ status: 'completed', finalMessage: 'Status: completed\nGates:\n- tests: passed' })).draft.summary).toBe('');
  });

  it('redacts local paths when the summary comes from the relay error', () => {
    const r = ok(paste({ status: 'failed', finalMessage: '', error: "spawn /Users/someone/.local/bin/codex ENOENT; see C:\\Users\\me\\out.txt and '~/tmp/x'" }));
    expect(r.draft.summary).toBe("spawn <path> ENOENT; see <path> and '<path>'");
    expect(r.notes).toContain("The summary is the relay's error message: check it for local details before saving.");
    expect(redactPaths('claude did not finish within --timeout 30m; inspect /home/ci/run/stderr.txt')).toBe(
      'claude did not finish within --timeout 30m; inspect <path>',
    );
    expect(redactPaths('a/b relative and https://x.io/Users/p stay')).toBe('a/b relative and https://x.io/Users/p stay');
    // A final message is used as-is (no note); the relay error only fills an empty summary.
    expect(ok(paste({ status: 'failed', finalMessage: 'Gave up', error: '/Users/x' })).notes.some((n) => n.includes("relay's error"))).toBe(false);
  });

  it('redacts local paths in every text field taken from the final message', () => {
    const fallback = ok(paste({ tool: 'agy', status: 'stalled', finalMessage: 'Stopped writing migration tests in /Users/someone/work/repo/test/payments.test.ts after 3 tries.' }));
    expect(fallback.draft.status).toBe('stalled');
    expect(fallback.notes[0]).toBe('Filled from a delegate-relay v1 result (agy). Status from the relay: Stalled.');
    expect(fallback.draft.summary).toBe('Stopped writing migration tests in <path> after 3 tries.');
    expect(fallback.notes).toContain('Local file paths were replaced with <path>: they stay out of Jira.');

    const template = [
      'Status: completed',
      'Summary: Fixed the retry in /home/ci/build/repo/src/export.ts.',
      'Gates:',
      '- tests: passed (ran in /Users/me/repo)',
      'Open questions: Should /private/var/folders/x/cache be cleared?',
    ].join('\n');
    const t = ok(paste({ status: 'completed', finalMessage: template, touchedFiles: [] }));
    expect(t.draft.summary).toBe('Fixed the retry in <path>.');
    expect(t.draft.gates[0]!.evidence).toBe('ran in <path>');
    expect(t.draft.openQuestions).toBe('Should <path> be cleared?');
    expect(JSON.stringify(t.draft)).not.toMatch(/\/Users|\/home|\/private/);
    // Nothing redacted → no note.
    expect(ok(paste({ status: 'completed', finalMessage: TEMPLATE, touchedFiles: [] })).notes.some((n) => n.includes('<path>'))).toBe(false);
  });

  it("keeps the agent's own file list when git couldn't report", () => {
    const r = ok(paste({ status: 'completed', finalMessage: TEMPLATE + '\nFiles touched: src/a.ts', touchedFiles: null }));
    expect(r.draft.files).toBe('src/a.ts');
    expect(r.notes).toContain("git couldn't report the files: the list is the agent's own.");
  });

  it('caps files and leaves out paths that are too long', () => {
    const files = Array.from({ length: 35 }, (_, i) => ` M src/f${i}.ts`).concat([` M ${'a'.repeat(200)}.ts`, ' M src/f0.ts']);
    const r = ok(paste({ status: 'completed', finalMessage: TEMPLATE, touchedFiles: files }));
    expect(r.draft.files.split('\n')).toHaveLength(30);
    expect(r.notes).toContain('5 more files not shown (at most 30).');
    expect(r.notes).toContain('1 file paths longer than 150 characters were left out.');
  });

  it('reports the read-only tripwire', () => {
    expect(ok(paste({ status: 'completed', finalMessage: TEMPLATE, readOnly: true, readOnlyViolation: true })).notes).toContain(
      'The relay detected a change during a read-only run: check the working tree.',
    );
    expect(ok(paste({ status: 'completed', finalMessage: TEMPLATE, readOnlyViolation: null })).notes).toContain(
      "The relay's read-only check had incomplete coverage: check the working tree.",
    );
    expect(ok(paste({ status: 'completed', finalMessage: TEMPLATE, readOnlyViolation: false })).notes.some((n) => n.includes('read-only'))).toBe(false);
  });

  it('refuses another schema, broken JSON and oversized text, without filling anything', () => {
    expect(parsePasted(JSON.stringify({ ...base, schema: 'delegate-relay.result.v2' }), [])).toEqual({
      ok: false,
      code: 'RELAY_SCHEMA',
      message: 'This isn\'t a delegate-relay v1 result (schema: "delegate-relay.result.v2").',
    });
    expect(parsePasted('{"status":"completed"}', [])).toMatchObject({ ok: false, code: 'RELAY_SCHEMA', message: expect.stringContaining('schema: missing') });
    expect(parsePasted('{ "schema": "delegate-relay.result.v1", ', [])).toMatchObject({ ok: false, code: 'RELAY_JSON' });
    expect(parsePasted('x'.repeat(MAX_PASTE_CHARS + 1), [])).toMatchObject({ ok: false, code: 'TOO_LONG' });
  });

  it('reads result.json inside a Markdown code fence', () => {
    const json = JSON.stringify({ ...base, status: 'completed', finalMessage: TEMPLATE, touchedFiles: [] });
    expect(stripFence('```json\n' + json + '\n```')).toBe(json);
    expect(ok(parsePasted('```\n' + json + '\n```\n', ['tests'])).source?.kind).toBe('delegate-relay');
    expect(stripFence('  Status: completed  ')).toBe('Status: completed');
  });

  it('still reads the plain "Report back" text', () => {
    const r = ok(parsePasted(TEMPLATE, ['tests']));
    expect(r.source).toBeNull();
    expect(r.notes).toEqual([]);
    expect(r.draft.status).toBe('completed');
  });

  it('marks an unrecognised tool name as unknown', () => {
    expect(ok(paste({ tool: 'Bad Tool!', status: 'completed', finalMessage: TEMPLATE })).source?.tool).toBe('unknown');
  });
});

describe('porcelain paths', () => {
  it('strips the status and takes the new name of a rename', () => {
    expect(porcelainPath(' M src/a.ts')).toBe('src/a.ts');
    expect(porcelainPath('?? new/file.ts')).toBe('new/file.ts');
    expect(porcelainPath('R  old/a.ts -> new/b.ts')).toBe('new/b.ts');
    expect(porcelainPath('src/plain.ts')).toBe('src/plain.ts');
  });

  it('unquotes git C-style quoting consistently', () => {
    expect(porcelainPath('?? "dir/my file.ts"')).toBe('dir/my file.ts');
    expect(porcelainPath(' M "docs/caf\\303\\251.md"')).toBe('docs/café.md');
    expect(porcelainPath(' M "a\\"b\\\\c\\tq.ts"')).toBe('a"b\\c\tq.ts');
    expect(porcelainPath('R  "old name.ts" -> "new name.ts"')).toBe('new name.ts');
    expect(porcelainPath('R  "old name.ts" -> plain.ts')).toBe('plain.ts');
    expect(porcelainPath(' M "odd\\q.ts"')).toBe('odd\\q.ts');
  });
});

describe('run source', () => {
  const ctx = {
    decision: { option: 'agent', decidedAt: '2026-12-18T00:00:00.000Z', lane: 'tests' },
    laneGates: ['tests'],
    id: 'r1',
    recordedBy: 'acc',
    recordedAt: '2026-12-18T12:00:00.000Z',
  };
  const input = { status: 'completed', summary: 'Done', files: '', pullRequest: '', gates: [], openQuestions: '' };

  it('stores a valid delegate-relay source and drops anything else', () => {
    const v = validateRun({ ...input, source: { kind: 'delegate-relay', version: 1, tool: 'codex' } }, ctx);
    expect(v.ok && v.value.run.source).toEqual({ kind: 'delegate-relay', version: 1, tool: 'codex' });
    for (const bad of [{ kind: 'other', version: 1, tool: 'x' }, { kind: 'delegate-relay', version: 2, tool: 'x' }, { kind: 'delegate-relay', version: 1, tool: 'Bad!' }, 'x']) {
      const r = validateRun({ ...input, source: bad }, ctx);
      expect(r.ok && 'source' in r.value.run).toBe(false);
    }
  });

  it('reads old runs without a source as before, and shows provenance for new ones', () => {
    const old: Omit<Run, 'source'> = {
      id: 'old',
      decidedAt: 'd',
      lane: 'tests',
      laneMode: null,
      status: 'completed',
      summary: 's',
      files: [],
      pullRequest: null,
      gates: [],
      openQuestions: '',
      recordedBy: 'a',
      recordedAt: '2026-12-01T00:00:00.000Z',
    };
    const read = readRuns({ schemaVersion: 1, latestStatus: 'completed', runs: [old] });
    expect(read).toEqual({ ok: true, runs: [old] });
    expect(read.ok && toRunView(read.runs[0]!).sourceText).toBeNull();

    const stored = appendRun([], { ...old, id: 'new', source: { kind: 'delegate-relay', version: 1, tool: 'codex' } });
    const back = readRuns(JSON.parse(JSON.stringify(stored)));
    expect(back.ok && toRunView(back.runs[0]!).sourceText).toBe('Pasted from a delegate-relay v1 result (codex).');
    const other = readRuns({ schemaVersion: 1, runs: [{ ...old, source: { tool: 'x' } }] });
    expect(other.ok && toRunView(other.runs[0]!).sourceText).toBe("Pasted from another tool's result.");
  });
});
