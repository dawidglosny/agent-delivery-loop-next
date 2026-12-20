// Agent brief: the hand-off from a Task Poker decision to the agent (or person)
// that does the work. Pure and deterministic, no Forge imports.
import { fitBriefNote, laneFit } from '../poker/domain/fit';
import type { AdfExtract } from '../aifit/engine/adf';
import type { Lane, LaneMode, StoredResult } from '../aifit/engine/types';
import { IMPLEMENTER_NAME, MODE_NAME } from '../aifit/engine/lanes';
import { BAND_LABEL, domainList, gapCopy } from '../aifit/copy';
import type { DecisionProperty } from '../poker/domain/property';
import { decisionLaneState, isRoutable, laneRisk, toGuardReadiness, toLaneRef, type LaneRisk } from '../poker/domain/lanes';

export const MAX_TASK_CHARS = 6000;

export type BriefBlocker = { key: string; done: boolean };

export type BriefInput = {
  key: string;
  summary: string;
  /** Description as extracted by the AI-Fit engine, or null when empty. */
  description: AdfExtract | null;
  /** Text of the acceptance criteria field, when one is configured. */
  acField: string | null;
  decision: DecisionProperty | null;
  readiness: StoredResult | null;
  blockers: BriefBlocker[];
  /** Remote links and links in the description (design, spec). */
  links: string[];
  /**
   * The admin's current lanes (gates and scope are read live). Missing means none:
   * a decision with a lane then reads as unknown (fail closed).
   */
  lanes?: Lane[];
};

export type Brief =
  | { ok: true; title: string; text: string }
  | { ok: false; reason: 'NO_DECISION' | 'HUMAN' | 'NOT_ROUTABLE'; message: string };

const TIER = { small: 'Small', medium: 'Medium', large: 'Large' } as const;

const budget = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** Statuses the agent reports back; they match the planned run-result statuses (ROADMAP). */
export const REPORT_STATUSES = ['completed', 'failed', 'timeout', 'stalled', 'needs-input'] as const;

const HOW_TO_WORK: Record<LaneMode, string> = {
  'plan-first': 'Start with a written plan and wait for a person to approve it before editing files.',
  edit: 'Ask for confirmation before each batch of edits.',
  'autonomous-run': 'Work without stopping for confirmation, within the token budget and iteration limit.',
};

/** Admin text goes in as list items only, so a line cannot add headings to the brief. */
const item = (text: string) => `- ${text}`;

/** A warning only: the guard already allowed this hand-off (for example with a human reviewer). */
function riskLine(r: LaneRisk): string {
  const stop = 'Stop and ask the person who handed off the work before changing';
  if (r.kind === 'noScore') {
    return `- Warning: this work item has no AI-Fit score. ${stop} anything sensitive (payments, auth, personal data, migrations), even in autonomous mode.`;
  }
  if (!r.domains.length) return `- Warning: AI-Fit capped this work item for risk. ${stop} risky areas, even in autonomous mode.`;
  return `- Warning: this work item touches ${domainList(r.domains)}. ${stop} those areas, even in autonomous mode.`;
}

function laneSection(lane: Lane | null, tier: string, risk: LaneRisk | null, fitNote: string | null = null): string[] {
  if (!lane) {
    return ['## Lane: none', '- Work supervised: write a plan and wait for a person to approve it before editing files.'];
  }
  const out = [
    `## Lane: ${lane.name}`,
    ...(risk ? [riskLine(risk)] : []),
    `- Implementer: ${IMPLEMENTER_NAME[lane.implementer] ?? lane.implementer}`,
    `- Lane mode: ${MODE_NAME[lane.mode]}. ${HOW_TO_WORK[lane.mode]}`,
    `- Model: ${lane.model || `the implementer's default (model tier: ${tier})`}`,
    '',
    '### Verification gates',
  ];
  if (lane.gates.length) {
    out.push('Run each check and report pass or fail with evidence. The work is not done while a gate fails.');
    for (const g of lane.gates) out.push(`- [ ] ${g}`);
  } else {
    out.push('- No verification gates are set for this lane: a person verifies the result before merge.');
  }
  out.push('', '### Scope');
  if (lane.scope.length) for (const l of lane.scope) out.push(item(l));
  else out.push('- No lane-specific boundaries. Stay within the task below.');
  if (fitNote) out.push(`- Note: ${fitNote}`);
  return out;
}

function reportSection(key: string, lane: Lane | null): string[] {
  return [
    '## Report back',
    `Return this report to the person who handed off the work; they add it as a comment on ${key}. If you can call the app's report-agent-run tool (Rovo or MCP), send the report there instead.`,
    `- Status: one of ${REPORT_STATUSES.join(' | ')}`,
    '- Summary: two or three sentences on what changed',
    lane && lane.gates.length
      ? '- Gates: each gate above with pass or fail and the evidence (command and result)'
      : '- Checks: what you ran to verify the work and the result',
    '- Files touched:',
    '- Pull request:',
    '- Open questions:',
  ];
}

/**
 * The description as Markdown-like text, keeping headings, lists and inline code
 * (as code spans). Code blocks stay indented plain text.
 */
export function descriptionText(x: AdfExtract | null): string {
  if (!x) return '';
  const out = x.lines.map((l) => {
    const md = l.markdown ?? l.text;
    switch (l.kind) {
      case 'heading':
        return `\n### ${md}`;
      case 'listItem':
        return `- ${md}`;
      case 'taskItem':
        return `- [ ] ${md}`;
      case 'code':
        // Every line of the block is indented, blank ones too, so the block stays one piece.
        return l.text
          .split('\n')
          .map((c) => `    ${c}`)
          .join('\n');
      default:
        return md;
    }
  });
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > MAX_TASK_CHARS ? `${text.slice(0, MAX_TASK_CHARS)}\n… (truncated, read the work item for the rest)` : text;
}

export function buildBrief(i: BriefInput): Brief {
  const d = i.decision;
  if (!d || d.status !== 'decided') {
    return { ok: false, reason: 'NO_DECISION', message: 'Finalize a Task Poker decision to generate the agent brief.' };
  }
  if (d.option === 'human') {
    return { ok: false, reason: 'HUMAN', message: 'The team decided a human builds this, so there is no agent brief.' };
  }
  // The same lane check as the panel and the board: no brief for a decision that cannot be handed off.
  const lanes = i.lanes ?? [];
  const state = decisionLaneState(d, lanes.map(toLaneRef), i.readiness);
  if (state && !isRoutable(state.status)) {
    return { ok: false, reason: 'NOT_ROUTABLE', message: `Not ready to hand off: ${state.reason ?? 'the lane cannot be checked.'}` };
  }
  // Lane details only for a routable lane ("ok"); "none" gets the supervised fallback.
  const lane = state?.status === 'ok' && state.lane ? lanes.find((l) => l.key === state.lane!.key) ?? null : null;

  const r = i.readiness;
  const tier = d.modelTier ? TIER[d.modelTier] : 'any';
  const reviewer = d.reviewer === 'agent' ? 'another agent reviews the pull request' : 'a person reviews the pull request';
  const mode =
    d.option === 'hybrid'
      ? 'Hybrid: you draft the change, a developer finishes it'
      : 'Agent: you implement the change end to end';

  const lines: string[] = [];
  lines.push(`# Agent brief: ${i.key} ${i.summary}`);
  lines.push('');
  lines.push('## Delegation (decided by the team in Task Poker)');
  lines.push(`- Mode: ${mode}`);
  lines.push(`- Model tier: ${tier}`);
  lines.push(`- Token budget: up to ${budget(d.tokenBudget)} tokens`);
  lines.push(`- Iteration limit: ${d.iterationLimit}`);
  lines.push(`- Review: ${reviewer} before merge`);
  lines.push(`- Consensus: ${d.consensusPct}% of ${d.voteCount} ${d.voteCount === 1 ? 'vote' : 'votes'}, decided ${d.decidedAt.slice(0, 10)}`);
  if (d.note.trim()) lines.push(`- Team note: ${d.note.trim()}`);

  lines.push('');
  lines.push(...laneSection(lane, tier, laneRisk(lane, toGuardReadiness(i.readiness)), fitBriefNote(laneFit(lane, i.readiness))));

  lines.push('');
  lines.push('## Task');
  const task = descriptionText(i.description);
  lines.push(task || '(No description. Ask for details before starting.)');
  if (i.acField?.trim()) {
    lines.push('');
    lines.push('### Acceptance criteria');
    lines.push(i.acField.trim());
  }

  lines.push('');
  lines.push('## Context');
  if (i.links.length) for (const l of [...new Set(i.links)].slice(0, 10)) lines.push(`- ${l}`);
  else lines.push('- No linked design or spec.');
  const open = i.blockers.filter((b) => !b.done);
  if (i.blockers.length) {
    lines.push(
      `- Depends on: ${i.blockers.map((b) => `${b.key} (${b.done ? 'done' : 'open'})`).join(', ')}`,
    );
  }

  lines.push('');
  lines.push('## Readiness');
  if (r) {
    lines.push(`- AI-Fit ${r.score}/100, ${BAND_LABEL[r.band]}${r.bandCapped ? ' (capped by risk)' : ''}`);
    const risk = r.criteria.find((c) => c.id === 'C5');
    if (risk?.domains?.length) {
      lines.push(`- Risk: touches ${domainList(risk.domains)}. Do not change these areas beyond what the task needs, and flag them in the PR.`);
    }
    for (const g of r.gaps) lines.push(`- Known gap: ${gapCopy(g).title}`);
  } else {
    lines.push('- Not scored yet.');
  }

  lines.push('');
  lines.push('## Working agreement');
  lines.push(`- Deliver one pull request that references ${i.key}.`);
  lines.push(`- Stop and report if you reach the token budget or ${d.iterationLimit} iterations.`);
  lines.push('- If anything is unclear, stop and ask the person who handed off the work instead of guessing.');
  if (open.length) lines.push(`- Do not start until ${open.map((b) => b.key).join(', ')} is done.`);
  lines.push('- Stay within the scope above. Anything marked out of scope stays untouched.');

  lines.push('');
  lines.push(...reportSection(i.key, lane));

  return { ok: true, title: `Agent brief: ${i.key}`, text: lines.join('\n') };
}
