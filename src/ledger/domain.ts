// Agent runs and review verdicts decide who may sign off (the reviewer is never the run's
// recorder), and the hand-off marker decides whether work shows as handed off, so their source of
// truth is the app's own storage, not the issue properties: anyone with Edit permission can write a
// property through the Jira REST API. The properties stay as the JQL index and are rewritten from
// the stored copy on every save. Pure: no Forge imports.
import { DISPATCH_PROPERTY_KEY } from '../dispatch/domain';
import { REVIEWS_PROPERTY_KEY } from '../review/domain';
import { RUNS_PROPERTY_KEY } from '../run/domain';

export type LedgerKind = 'runs' | 'reviews' | 'dispatch';
export const LEDGER_KINDS: readonly LedgerKind[] = ['runs', 'reviews', 'dispatch'];
export const LEDGER_PROPERTY: Record<LedgerKind, string> = {
  runs: RUNS_PROPERTY_KEY,
  reviews: REVIEWS_PROPERTY_KEY,
  dispatch: DISPATCH_PROPERTY_KEY,
};

/** KVS key of the stored copy. Issue ids are not personal data. */
export const ledgerKey = (kind: LedgerKind, issueId: string) => `adl:${kind}:${issueId}`;

/**
 * Stands in for a property value that has no stored copy: the readers see no `runs` or `reviews`
 * array (or no marker fields) and report the data as unreadable, so nothing counts and nothing is
 * overwritten.
 */
export const UNVERIFIED = Object.freeze({ unverified: true as const });

export const UNVERIFIED_TEXT =
  'Runs, verdicts or the hand-off on this work item were saved outside the app (or before verified storage) and are not trusted. A Jira admin can adopt them in Agent Delivery Loop settings (Next).';

/** True for a value that reads as "nothing stored": missing, or an empty list (a marker is never a list). */
export function isEmptyLedger(kind: LedgerKind, value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'object' || Array.isArray(value)) return false;
  const list = (value as Record<string, unknown>)[kind];
  return Array.isArray(list) && list.length === 0;
}

/**
 * The value to trust: the stored copy when there is one (the property is ignored, even when it
 * differs); nothing when neither holds anything; otherwise UNVERIFIED.
 */
export function trusted(kind: LedgerKind, stored: unknown, property: unknown): unknown {
  if (stored !== undefined && stored !== null) return stored;
  return isEmptyLedger(kind, property) ? undefined : UNVERIFIED;
}

export const isUnverified = (v: unknown): boolean => !!v && typeof v === 'object' && (v as { unverified?: unknown }).unverified === true;

/** A search result's properties with the given kinds replaced by their trusted values. */
export function withTrusted(
  properties: Record<string, unknown> | undefined,
  stored: Partial<Record<LedgerKind, unknown>>,
  kinds: readonly LedgerKind[] = LEDGER_KINDS,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(properties ?? {}) };
  for (const kind of kinds) {
    const key = LEDGER_PROPERTY[kind];
    const v = trusted(kind, stored[kind], properties?.[key]);
    if (v === undefined) delete out[key];
    else out[key] = v;
  }
  return out;
}

/** Whether a search result carries ledger data of the given kinds that needs its stored copy looked up. */
export const needsLookup = (properties: Record<string, unknown> | undefined, kinds: readonly LedgerKind[] = LEDGER_KINDS): boolean =>
  kinds.some((k) => !isEmptyLedger(k, properties?.[LEDGER_PROPERTY[k]]));
