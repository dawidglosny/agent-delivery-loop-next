// Stored copies of agent runs, review verdicts and the hand-off marker (see ledger/domain). Writes go to KVS first,
// then to the issue property as the JQL index; reads trust KVS. Runs as the app: callers check
// the person's Jira permissions first.
import { kvs } from '@forge/kvs';
import { jira, JiraError, type As } from '../infra/jira';
import { readDispatch } from '../dispatch/domain';
import { readReviews } from '../review/domain';
import { readRuns } from '../run/domain';
import { LEDGER_KINDS, LEDGER_PROPERTY, ledgerKey, needsLookup, trusted, withTrusted, type LedgerKind } from './domain';

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));
const notFound = (e: unknown) => e instanceof JiraError && e.status === 404;

const stored = (kind: LedgerKind, issueId: string) => kvs.get<unknown>(ledgerKey(kind, issueId));

/**
 * The trusted value for one work item. `as` reads the property: as the user, it also checks
 * that the person can see the work item. Undefined means nothing stored.
 */
export async function loadTrusted(kind: LedgerKind, issueId: string, as: As = 'user'): Promise<unknown> {
  const [copy, property] = await Promise.all([
    stored(kind, issueId),
    jira
      .getProperty<unknown>(as, issueId, LEDGER_PROPERTY[kind])
      .then((p) => p?.value)
      .catch((e) => {
        if (notFound(e)) return undefined;
        throw e;
      }),
  ]);
  const v = trusted(kind, copy, property);
  if (copy !== undefined && copy !== null && JSON.stringify(copy) !== JSON.stringify(property ?? null)) {
    log({ fn: 'ledger.load', kind, code: 'PROPERTY_DIFFERS' }); // edited outside the app, or an index write failed
  }
  return v;
}

/**
 * Removes the stored copies of a deleted work item (runs, verdicts, hand-off marker). Jira deletes the
 * properties with the work item; without this the copies, with their account IDs, would stay until uninstall.
 */
export async function forgetIssue(issueId: string): Promise<void> {
  await Promise.all(LEDGER_KINDS.map((k) => kvs.delete(ledgerKey(k, issueId))));
}

/** Saves the trusted copy, then the property (JQL index). A failed index write never fails the save. */
export async function saveTrusted(kind: LedgerKind, issueId: string, value: unknown): Promise<void> {
  await kvs.set(ledgerKey(kind, issueId), value);
  try {
    await jira.setProperty('app', issueId, LEDGER_PROPERTY[kind], value);
  } catch (e) {
    log({ fn: 'ledger.save', kind, code: 'INDEX_WRITE_FAILED', status: e instanceof JiraError ? e.status : undefined });
  }
}

/**
 * Search results with ledger data swapped for its trusted values (one KVS read per kind, only where
 * needed). `kinds`: the ledger properties the search asked for; the others are left as they are.
 */
export async function trustSearch<T extends { id: string | number; properties?: Record<string, unknown> }>(
  issues: T[],
  kinds: readonly LedgerKind[] = ['runs', 'reviews'],
): Promise<T[]> {
  return Promise.all(
    issues.map(async (i) => {
      if (!needsLookup(i.properties, kinds)) return i;
      const id = String(i.id);
      const copies = await Promise.all(kinds.map((k) => stored(k, id)));
      const byKind = Object.fromEntries(kinds.map((k, n) => [k, copies[n]])) as Partial<Record<LedgerKind, unknown>>;
      return { ...i, properties: withTrusted(i.properties, byKind, kinds) };
    }),
  );
}

const READABLE: Record<LedgerKind, (v: unknown) => boolean> = {
  runs: (v) => readRuns(v).ok,
  reviews: (v) => readReviews(v).ok,
  dispatch: (v) => readDispatch(v).ok,
};

/** Upper bound of one adoption pass; the admin runs it again for more. */
export const ADOPT_LIMIT = 100;

export type AdoptResult = { adopted: number; alreadyStored: number; unreadable: number; truncated: boolean };

/**
 * One-time adoption by a Jira admin: copies runs, verdicts and hand-off markers that have no stored
 * copy yet from the properties, as they are now. Readable values only; existing copies are never
 * replaced. A marker only exists on a decided work item, so the decision's alias finds those.
 */
export async function adoptLedger(): Promise<AdoptResult> {
  const list = await jira.search<{ id: string; properties?: Record<string, unknown> }>(
    'app',
    'nextAdlRunStatus is not EMPTY OR nextTpStatus is not EMPTY ORDER BY key ASC',
    ['summary'],
    LEDGER_KINDS.map((k) => LEDGER_PROPERTY[k]),
    ADOPT_LIMIT,
  );
  const result: AdoptResult = { adopted: 0, alreadyStored: 0, unreadable: 0, truncated: list.length >= ADOPT_LIMIT };
  for (const i of list) {
    const id = String(i.id);
    for (const kind of LEDGER_KINDS) {
      const value = i.properties?.[LEDGER_PROPERTY[kind]];
      if (value === undefined || value === null) continue;
      if ((await stored(kind, id)) !== undefined) {
        result.alreadyStored += 1;
        continue;
      }
      if (!READABLE[kind](value)) {
        result.unreadable += 1;
        continue;
      }
      await kvs.set(ledgerKey(kind, id), value);
      result.adopted += 1;
    }
  }
  log({ fn: 'ledger.adopt', code: 'OK', ...result });
  return result;
}
