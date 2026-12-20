// Run results storage: the app's stored copy is the source of truth, the next.adl.runs issue
// property the JQL index (see ledger/domain). Writes as the app after the resolver checked the
// user's Edit permission (like the Task Poker decision).
import { randomUUID } from 'node:crypto';
import { jira, JiraError, type As } from '../infra/jira';
import { loadTrusted, saveTrusted } from '../ledger/service';
import { DECISION_PROPERTY_KEY, type DecisionProperty } from '../poker/domain/property';
import { loadReviews } from '../review/service';
import { appendRun, claimId, readRuns, type ReadRuns, type Run, type RunsProperty } from './domain';

const notFound = (e: unknown) => e instanceof JiraError && e.status === 404;

/** Stored runs; nothing stored is no runs. Unreadable or unverified data comes back as { ok: false }. */
export async function loadRuns(issueId: string, as: As = 'user'): Promise<ReadRuns> {
  return readRuns(await loadTrusted('runs', issueId, as));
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
 * Appends a validated run. Re-reads the stored copy right before writing and merges by run id,
 * so a save made in parallel is kept. A small window remains between this read and the write
 * (no compare-and-set on plain KVS keys); two saves inside it can still lose one run.
 */
export async function saveRun(issueId: string, run: Run): Promise<RunsProperty | null> {
  const [latest, reviews] = await Promise.all([loadRuns(issueId, 'app'), loadReviews(issueId, 'app').catch(() => ({ ok: false as const }))]);
  if (!latest.ok) return null; // never overwrite data we can't read or don't trust
  // A reviewed run is never rewritten; unreadable verdicts lock every stored run.
  const reviewed = reviews.ok ? new Set(reviews.reviews.map((r) => r.runId)) : null;
  const next = appendRun(latest.runs, claimId(latest.runs, run, randomUUID(), reviewed));
  await saveTrusted('runs', issueId, next);
  return next;
}
