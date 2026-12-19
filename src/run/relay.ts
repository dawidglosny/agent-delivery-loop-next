// Fills the run form from a delegate-relay result.json (github.com/amElnagdy/delegate-skills,
// schema "delegate-relay.result.v1", read at commit b61f641). Pure: no Forge imports.
// The result is the agent's and the relay's own report: it is never verification, and nothing here is stored or logged.
import { MAX_FILE_CHARS, MAX_FILES, MAX_SUMMARY, parseReport, STATUS_LABEL, type RunDraft, type RunSource, type RunStatus } from './domain';

export const RELAY_SCHEMA = 'delegate-relay.result.v1';
/** Pasted text over this size is refused rather than cut (cut JSON can't be read). */
export const MAX_PASTE_CHARS = 64 * 1024;
/** The plain-text report keeps its earlier limit. */
export const MAX_REPORT_CHARS = 20_000;

export type PasteErrorCode = 'TOO_LONG' | 'RELAY_JSON' | 'RELAY_SCHEMA';
export type Pasted =
  | { ok: true; draft: RunDraft; droppedGates: string[]; found: boolean; notes: string[]; source: RunSource | null }
  | { ok: false; code: PasteErrorCode; message: string };

/** Less favourable statuses rank higher: on a conflict the worse one wins. */
const RANK: Record<RunStatus, number> = { completed: 0, 'needs-input': 1, stalled: 2, timeout: 3, failed: 4 };
const TOOL = /^[a-z0-9-]{1,30}$/;

const oneLine = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A pasted ```json … ``` (or ``` … ```) block → its inside. */
export function stripFence(text: string): string {
  const m = /^```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```\s*$/.exec(text.trim());
  return m ? m[1]! : text.trim();
}

/** Maps the relay's status. Unknown → null: the person picks, it is never read as completed. */
export function relayStatus(status: unknown, tool: string): { status: RunStatus | null; note: string | null } {
  const s = typeof status === 'string' ? status : '';
  if (s === 'completed' || s === 'failed' || s === 'timeout' || s === 'stalled') return { status: s, note: null };
  if (s === 'aborted') return { status: 'failed', note: 'The relay reports the run was aborted by a signal: recorded as Failed.' };
  if (/^[a-z0-9-]+_unavailable$/.test(s)) {
    return { status: 'failed', note: `The implementer CLI (${tool}) was not available: recorded as Failed.` };
  }
  return { status: null, note: `Unknown relay status "${oneLine(s, 30) || 'missing'}": pick a status.` };
}

/** Undoes git's C-style quoting ("dir/my file.ts", octal UTF-8 bytes such as \303\251). */
function unquote(q: string): string {
  const bytes: number[] = [];
  const enc = new TextEncoder();
  const simple: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 };
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!;
    if (c !== '\\') {
      bytes.push(...enc.encode(c));
      continue;
    }
    const n = q[i + 1] ?? '';
    const oct = /^[0-7]{3}/.exec(q.slice(i + 1));
    if (oct) {
      bytes.push(parseInt(oct[0], 8));
      i += 3;
    } else if (n in simple) {
      bytes.push(simple[n]!);
      i += 1;
    } else bytes.push(92);
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Reads one path at the start of s: quoted or up to " -> ". Returns the path and the rest. */
function takePath(s: string): [string, string] {
  if (s.startsWith('"')) {
    let i = 1;
    while (i < s.length && s[i] !== '"') i += s[i] === '\\' ? 2 : 1;
    return [unquote(s.slice(1, i)), s.slice(i + 1)];
  }
  const arrow = s.indexOf(' -> ');
  return arrow >= 0 ? [s.slice(0, arrow), s.slice(arrow)] : [s, ''];
}

/**
 * One `git status --porcelain` line → the path it names (the new name for a rename or copy).
 * A line without the two-character status is taken as a path.
 */
export function porcelainPath(line: string): string {
  const l = line.replace(/[\r\n]+$/, '');
  const body = /^[ MADRCUT?!]{2} /.test(l) ? l.slice(3) : l.trim();
  const [first, rest] = takePath(body);
  if (rest.startsWith(' -> ')) return takePath(rest.slice(4))[0].trim();
  return first.trim();
}

/**
 * Replaces absolute local paths (/Users/…, /home/…, /tmp/…, ~/…, C:\…) with <path>. Used on the relay's own
 * error text, which can name the machine's files; local paths are never stored in Jira.
 */
export function redactPaths(text: string): string {
  // Trailing sentence punctuation stays outside the path, so "in /home/x/a.ts." keeps its full stop.
  const keepTail = (lead: string, path: string) => `${lead}<path>${/[.:!?]+$/.exec(path)?.[0] ?? ''}`;
  return text
    .replace(/(^|[\s'"(=:])((?:~|\/(?:Users|home|tmp|private|var|opt|usr|root|Volumes|mnt))(?:\/[^\s'"),;]*)+)/g, (_, lead: string, p: string) => keepTail(lead, p))
    .replace(/(^|[\s'"(=:])([A-Za-z]:\\[^\s'"),;]*)/g, (_, lead: string, p: string) => keepTail(lead, p));
}

/** Fills a draft from a parsed result.json. The caller has checked the schema. */
function fromRelay(o: Record<string, unknown>, laneGates: string[]): Extract<Pasted, { ok: true }> {
  const tool = typeof o.tool === 'string' && TOOL.test(o.tool) ? o.tool : 'unknown';
  const notes: string[] = [];
  const mapped = relayStatus(o.status, tool);

  const final = typeof o.finalMessage === 'string' ? o.finalMessage : '';
  const report = parseReport(final.slice(0, MAX_PASTE_CHARS), laneGates);
  const draft: RunDraft = { ...report.draft };

  // Status: the relay's, unless the agent's own report says something worse.
  const reported = (draft.status || null) as RunStatus | null;
  let status = mapped.status;
  if (status !== null && reported !== null && RANK[reported] > RANK[status]) {
    notes.push(`The relay reports ${STATUS_LABEL[status]}, but the agent's report says ${STATUS_LABEL[reported]}: the less favourable status is used.`);
    status = reported;
  }
  draft.status = status ?? '';
  notes.unshift(
    `Filled from a delegate-relay v1 result (${tool}). Status from the relay: ${mapped.status ? STATUS_LABEL[mapped.status] : 'unknown'}.`,
  );
  if (mapped.note) notes.push(mapped.note);

  // Summary: the template's, else the start of the final message, else the relay's error.
  if (!draft.summary) {
    const fallback = report.found ? '' : final.replace(/\r\n?/g, '\n').trim();
    const error = typeof o.error === 'string' ? redactPaths(o.error.trim()) : '';
    draft.summary = (fallback || error).slice(0, MAX_SUMMARY);
    if (!fallback && error) notes.push("The summary is the relay's error message: check it for local details before saving.");
  }

  // Files: the working tree as git saw it at the end of the run.
  if (Array.isArray(o.touchedFiles)) {
    const paths = [...new Set(o.touchedFiles.filter((f): f is string => typeof f === 'string').map(porcelainPath).filter(Boolean))];
    const fit = paths.filter((p) => p.length <= MAX_FILE_CHARS);
    if (fit.length < paths.length) notes.push(`${paths.length - fit.length} file paths longer than ${MAX_FILE_CHARS} characters were left out.`);
    if (fit.length > MAX_FILES) notes.push(`${fit.length - MAX_FILES} more files not shown (at most ${MAX_FILES}).`);
    draft.files = fit.slice(0, MAX_FILES).join('\n');
    notes.push(
      fit.length
        ? "Files are the whole working tree at the end of the run, not only the agent's changes: check them before saving."
        : 'The relay reports no changes in the working tree.',
    );
  } else {
    notes.push(draft.files ? "git couldn't report the files: the list is the agent's own." : "git couldn't report the files.");
  }

  if ('readOnlyViolation' in o) {
    if (o.readOnlyViolation === true) notes.push('The relay detected a change during a read-only run: check the working tree.');
    else if (o.readOnlyViolation !== false) notes.push("The relay's read-only check had incomplete coverage: check the working tree.");
  }

  // Every text field taken from the relay loses absolute local paths (they name the machine and its user).
  const clean = (t: string) => redactPaths(t);
  const before = JSON.stringify([draft.summary, draft.openQuestions, draft.gates.map((g) => g.evidence)]);
  draft.summary = clean(draft.summary);
  draft.openQuestions = clean(draft.openQuestions);
  draft.gates = draft.gates.map((g) => ({ ...g, evidence: clean(g.evidence) }));
  if (JSON.stringify([draft.summary, draft.openQuestions, draft.gates.map((g) => g.evidence)]) !== before) {
    notes.push('Local file paths were replaced with <path>: they stay out of Jira.');
  }

  return { ok: true, draft, droppedGates: report.droppedGates, found: true, notes, source: { kind: 'delegate-relay', version: 1, tool } };
}

/**
 * The "Paste report" box: a delegate-relay result.json (optionally in a code fence) or the brief's
 * "Report back" text. JSON that can't be read or has another schema is refused with a clear message,
 * never partly filled. Never throws.
 */
export function parsePasted(input: unknown, laneGates: string[]): Pasted {
  const raw = typeof input === 'string' ? input : '';
  if (raw.length > MAX_PASTE_CHARS) {
    return { ok: false, code: 'TOO_LONG', message: `Too long to read: paste result.json only, or the "Report back" section (at most 64 KB).` };
  }
  const body = stripFence(raw);
  if (body.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return {
        ok: false,
        code: 'RELAY_JSON',
        message: "This looks like JSON but can't be read. Paste result.json as it is, or the agent's text report.",
      };
    }
    const o = (parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;
    if (o.schema !== RELAY_SCHEMA) {
      const got = typeof o.schema === 'string' ? `"${oneLine(o.schema, 40)}"` : 'missing';
      return { ok: false, code: 'RELAY_SCHEMA', message: `This isn't a delegate-relay v1 result (schema: ${got}).` };
    }
    return fromRelay(o, laneGates);
  }
  const r = parseReport(raw.slice(0, MAX_REPORT_CHARS), laneGates);
  return { ok: true, ...r, notes: [], source: null };
}
