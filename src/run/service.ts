// Run results storage: the next.adl.runs issue property. Reads as the user; writes as the app
// after the resolver checked the user's Edit permission (like the Task Poker decision).
import { randomUUID } from 'node:crypto';
import { jira, JiraError, type As } from '../infra/jira';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { appendRun, claimId, readRuns, RUNS_PROPERTY_KEY, type ReadRuns, type Run, type RunsProperty } from './domain';

const notFound = (e: unknown) => e instanceof JiraError && e.status === 404;

/** Stored runs; a missing property is no runs. Unreadable data comes back as { ok: false }. */
export async function loadRuns(issueId: string, as: As = 'user'): Promise<ReadRuns> {
  try {
    const p = await jira.getProperty<unknown>(as, issueId, RUNS_PROPERTY_KEY);
    return readRuns(p?.value);
  } catch (e) {
    if (notFound(e)) return { ok: true, runs: [] };
    throw e;
  }
}

/** The current decision, or null when there is none or the team is voting again. */
export async function loadDecision(issueId: string, as: As = 'user'): Promise<DecisionProperty | null> {
  try {
    const p = await jira.getProperty<DecisionProperty>(as, issueId, DECISION_PROPERTY_KEY);
    return p?.value?.status === 'decided' ? p.value : null;
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  }
}

/**
 * Appends a validated run. Re-reads the property right before writing and merges by run id,
 * so a save made in parallel is kept. A small window remains between this read and the write
 * (Jira properties have no compare-and-set); two saves inside it can still lose one run.
 */
export async function saveRun(issueId: string, run: Run): Promise<RunsProperty | null> {
  const latest = await loadRuns(issueId, 'app');
  if (!latest.ok) return null; // never overwrite data we can't read
  const next = appendRun(latest.runs, claimId(latest.runs, run, randomUUID()));
  await jira.setProperty('app', issueId, RUNS_PROPERTY_KEY, next);
  return next;
}
