// Short-lived, per-user cache of a project's delivery outcomes (one search per user per 5 minutes).
import { hashAccount } from '../infra/store';

export const CACHE_TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 200;

/**
 * The search runs with the user's permissions, so the cache is keyed by project AND
 * user: one person never sees counts computed from items only another person can browse.
 */
export const outcomesCacheKey = (project: string, accountId: string) => `${project}:${hashAccount(accountId)}`;

const cache = new Map<string, { at: number; value: unknown }>();

export async function cachedFor<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.value as T;
  const value = await load();
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, { at: now, value });
  return value;
}

/** Tests only. */
export const clearOutcomesCache = () => cache.clear();
