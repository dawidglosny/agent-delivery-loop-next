// The one interface other modules use to read AI-Fit readiness (spec delta §3, IA-FR-21).
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import { scoreForIssue } from '../aifit/service';
import type { StoredResult } from '../aifit/engine/types';
import { jira, type As } from '../infra/jira';
import { loadSettings } from '../infra/store';
import { gateReadinessFrom } from '../poker/domain/gate';
import type { Settings } from '../aifit/engine/types';

export type Readiness = StoredResult | null;

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

/**
 * mode "fresh": fetch inputs and recompute when stale (panel, Rovo single item).
 * mode "stored": read the property only (lists, Rovo sprint view).
 */
export async function getReadiness(issueId: string, mode: 'fresh' | 'stored', as: As = 'user'): Promise<Readiness> {
  if (mode === 'stored') {
    try {
      const p = await jira.getProperty<StoredResult>(as, issueId, RESULT_PROPERTY_KEY);
      return p.value ?? null;
    } catch {
      return null;
    }
  }
  const out = await scoreForIssue(issueId, await loadSettings(), { as });
  return out.status === 'scored' ? out.result : null;
}

/**
 * Readiness at a hand-off gate (finalize, brief): always recomputed, never read from the
 * stored property (users with Edit permission can write it). Any failure gives null, never
 * an error, so the lane guard fails closed for autonomous lanes with AI review while supervised and human decisions still go through.
 */
export async function gateReadiness(issueId: string, as: As = 'user', settings?: Settings): Promise<Readiness> {
  try {
    const outcome = await scoreForIssue(issueId, settings ?? (await loadSettings()), { as, verify: true });
    return gateReadinessFrom({ outcome });
  } catch (error) {
    log({ fn: 'gateReadiness', code: 'SCORE_FAILED', status: (error as { status?: number })?.status });
    return gateReadinessFrom({ error });
  }
}
