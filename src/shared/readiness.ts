// The one interface other modules use to read AI-Fit readiness (spec delta §3, IA-FR-21).
import { RESULT_PROPERTY_KEY } from '../aifit/inputs';
import { scoreForIssue } from '../aifit/service';
import type { StoredResult } from '../aifit/engine/types';
import { jira, type As } from '../infra/jira';
import { loadSettings } from '../infra/store';

export type Readiness = StoredResult | null;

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
