// Task Poker storage on plain KVS keys (one session per issue, one key per vote).
// Simpler than Custom Entities and enough for v1: lists read the issue property via JQL.
import { kvs, WhereConditions } from '@forge/kvs';
import type { Session, Vote } from './domain/types';
import { hashAccount } from '../infra/store';

const sessionKey = (issueId: string) => `tp:session:${issueId}`;
const votePrefix = (sessionId: string, round?: number) => `tp:vote:${sessionId}:${round === undefined ? '' : `${round}:`}`;
// The voter's account ID is hashed in the key (it stays in the value, which the server reads).
const voteKey = (sessionId: string, round: number, voterId: string) => `${votePrefix(sessionId, round)}${hashAccount(voterId)}`;
/** Votes written before the key was hashed: read through the prefix, removed when the voter votes again. */
const legacyVoteKey = (sessionId: string, round: number, voterId: string) => `${votePrefix(sessionId, round)}${voterId}`;

export type StoredVote = Vote & { round: number; updatedAt: string };

export const getSession = (issueId: string) => kvs.get<Session>(sessionKey(issueId));
export const revOf = (s: Session | null | undefined): number | null => (s ? (s.rev ?? 0) : null);

/**
 * Writes `next` only when the stored session still has revision `expected` (null: there must be
 * no session yet), and bumps the revision. False when another call changed it first. Plain KVS
 * keys have no compare-and-set, so a window of one read remains; it is milliseconds instead of a
 * whole resolver call.
 */
export async function replaceSession(next: Session, expected: number | null): Promise<Session | null> {
  if (revOf(await getSession(next.issueId)) !== expected) return null;
  const saved = { ...next, rev: (expected ?? 0) + 1 };
  await kvs.set(sessionKey(next.issueId), saved);
  return saved;
}

export async function putVote(sessionId: string, v: StoredVote) {
  await kvs.set(voteKey(sessionId, v.round, v.voterId), v);
  await kvs.delete(legacyVoteKey(sessionId, v.round, v.voterId));
}

async function listByPrefix<T>(prefix: string): Promise<{ key: string; value: T }[]> {
  const out: { key: string; value: T }[] = [];
  let cursor: string | undefined;
  do {
    let q = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany<T>();
    out.push(...page.results.map((r) => ({ key: r.key, value: r.value })));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

export const listVotes = async (sessionId: string, round: number): Promise<StoredVote[]> =>
  (await listByPrefix<StoredVote>(votePrefix(sessionId, round))).map((r) => r.value);

/** Delete votes of one round, or of every round when `round` is omitted. */
export async function deleteVotes(sessionId: string, round?: number) {
  const keys = (await listByPrefix<unknown>(votePrefix(sessionId, round))).map((r) => ({ key: r.key }));
  for (let i = 0; i < keys.length; i += 25) await kvs.batchDelete(keys.slice(i, i + 25));
}

export async function deleteSession(issueId: string) {
  const s = await getSession(issueId);
  if (!s) return;
  await deleteVotes(s.id);
  await kvs.delete(sessionKey(issueId));
}
