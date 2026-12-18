// Agent brief: the hand-off from a Task Poker decision to the agent (or person)
// that does the work. Pure and deterministic, no Forge imports.
import type { AdfExtract } from '../aifit/engine/adf';
import type { StoredResult } from '../aifit/engine/types';
import { BAND_LABEL, domainList, gapCopy } from '../aifit/copy';
import type { DecisionProperty } from '../poker/domain/property';
import { decisionLaneState, isRoutable, type LaneRef } from '../poker/domain/lanes';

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
  /** The admin's current lanes. Missing means none: a decision with a lane then reads as unknown (fail closed). */
  lanes?: LaneRef[];
};

export type Brief =
  | { ok: true; title: string; text: string }
  | { ok: false; reason: 'NO_DECISION' | 'HUMAN' | 'NOT_ROUTABLE'; message: string };

const TIER = { small: 'Small', medium: 'Medium', large: 'Large' } as const;

const budget = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** The description as Markdown-like plain text, keeping headings and lists. */
export function descriptionText(x: AdfExtract | null): string {
  if (!x) return '';
  const out = x.lines.map((l) => {
    switch (l.kind) {
      case 'heading':
        return `\n### ${l.text}`;
      case 'listItem':
        return `- ${l.text}`;
      case 'taskItem':
        return `- [ ] ${l.text}`;
      case 'code':
        return `    ${l.text}`;
      default:
        return l.text;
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
  const lane = decisionLaneState(d, i.lanes ?? [], i.readiness);
  if (lane && !isRoutable(lane.status)) {
    return { ok: false, reason: 'NOT_ROUTABLE', message: `Not ready to hand off: ${lane.reason ?? 'the lane cannot be checked.'}` };
  }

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
  lines.push(`- Consensus: ${d.consensusPct}% of ${d.voteCount} vote(s), decided ${d.decidedAt.slice(0, 10)}`);
  if (d.note.trim()) lines.push(`- Team note: ${d.note.trim()}`);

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
  lines.push(`- If anything is unclear, ask in a comment on ${i.key} instead of guessing.`);
  if (open.length) lines.push(`- Do not start until ${open.map((b) => b.key).join(', ')} is done.`);
  lines.push('- Stay within the scope above. Anything marked out of scope stays untouched.');

  return { ok: true, title: `Agent brief: ${i.key}`, text: lines.join('\n') };
}
