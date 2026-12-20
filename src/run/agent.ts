// An agent reports its run itself, through the app's Rovo action or MCP tool. Pure: no Forge imports.
// The report is the agent's own claim: it is stored as an unverified run, exactly like one a person
// records in the panel, and a person other than the one it was recorded as still reviews it.
import { validateRun, RUN_STATUSES, STATUS_LABEL, type Run, type RunContext, type RunSource, type RunStatus } from './domain';
import { parsePasted } from './relay';

/** Provenance of a run an agent reported through Rovo or MCP (written as version 1). */
export const AGENT_REPORT_SOURCE: RunSource = { kind: 'agent-report', version: 1, tool: 'rovo' };

export type AgentReport =
  | { ok: true; run: Run; droppedGates: string[]; notes: string[] }
  | { ok: false; message: string };

const STATUS_LIST = RUN_STATUSES.join(', ');

/**
 * Turns the agent's "Report back" text (the brief's template) or a delegate-relay result.json into a
 * validated run. Fails closed: a report without a status the app knows is refused, never read as completed.
 */
export function runFromAgentReport(report: unknown, ctx: RunContext): AgentReport {
  const pasted = parsePasted(report, ctx.laneGates);
  if (!pasted.ok) return { ok: false, message: pasted.message };
  if (!pasted.found && pasted.source === null) {
    return { ok: false, message: 'No "Report back" section found. Send the report in the format the agent brief asks for.' };
  }
  const { draft } = pasted;
  if (!draft.status) return { ok: false, message: `The report has no status the app knows. Use one of: ${STATUS_LIST}.` };
  const v = validateRun(
    {
      status: draft.status,
      summary: draft.summary,
      files: draft.files.split('\n').map((f) => f.trim()).filter(Boolean),
      pullRequest: draft.pullRequest || null,
      gates: draft.gates,
      openQuestions: draft.openQuestions,
      // validateRun keeps only a delegate-relay source; the agent-report source is set below.
      source: pasted.source ?? undefined,
    },
    ctx,
  );
  if (!v.ok) return { ok: false, message: v.error.message };
  const run = v.value.run;
  // A relay result keeps its own provenance (it says the file list is the whole working tree).
  if (!run.source) run.source = AGENT_REPORT_SOURCE;
  // Gates outside the lane are dropped while parsing; validateRun only sees the kept ones.
  const droppedGates = [...new Set([...pasted.droppedGates, ...v.value.droppedGates])];
  return { ok: true, run, droppedGates, notes: pasted.notes };
}

/** What the Rovo action returns after a run is stored. */
export function reportedText(key: string, laneName: string | null, r: { run: Run; droppedGates: string[] }): string {
  const run = r.run;
  const status = STATUS_LABEL[run.status as RunStatus] ?? run.status;
  const lines = [`Recorded an agent run on ${key}: ${status}${laneName ? ` (${laneName} lane)` : ''}.`];
  if (run.gates.length) {
    lines.push(`Gates: ${run.gates.map((g) => `${g.name}: ${g.result.replace('-', ' ')}`).join('; ')}.`);
  }
  if (r.droppedGates.length) lines.push(`Not lane gates, left out: ${r.droppedGates.join(', ')}.`);
  if (run.pullRequest) lines.push(`Pull request: ${run.pullRequest}`);
  lines.push(
    'This is the agent\'s own report, not verified. It waits for review: a person with edit permission, other than the one it was recorded as, approves it or requests changes in the Task Poker panel.',
  );
  return lines.join('\n');
}
