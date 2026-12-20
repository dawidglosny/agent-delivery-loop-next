import { kvs } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { mergeSettings } from '../aifit/engine/settings';
import type { Settings } from '../aifit/engine/types';

const SETTINGS_KEY = 'af:settings';

/** Saved settings merged over the defaults, so new fields get default values. */
export async function loadSettings(): Promise<Settings> {
  return mergeSettings(await kvs.get<Partial<Settings>>(SETTINGS_KEY));
}

export const saveSettings = (s: Settings) => kvs.set(SETTINGS_KEY, s);

/** Account IDs are hashed in KVS keys (decision D4: no personal data reporting needed). */
export const hashAccount = (accountId: string) => createHash('sha256').update(accountId).digest('hex').slice(0, 16);

/**
 * Rate-limit marks expire after an hour, far longer than any window, so they do not
 * pile up in storage. Forge may keep an expired mark up to 48 hours before deleting it;
 * the window check uses the stored time, so a late deletion changes nothing.
 */
export const RATE_LIMIT_TTL = { value: 1, unit: 'HOURS' } as const;

/** A write refused because the key exists (keyPolicy FAIL_IF_EXISTS). */
const isTaken = (e: unknown): boolean => {
  const x = e as { responseDetails?: { status?: number }; code?: string };
  return x?.responseDetails?.status === 409 || /EXIST|CONFLICT/i.test(String(x?.code ?? ''));
};

/**
 * Returns true when the caller may proceed and records the attempt.
 * One attempt per `windowMs` per key (AF-FR-06). Windows must stay under RATE_LIMIT_TTL.
 *
 * Two checks: the last attempt's time (a sliding window), and a claim on the current fixed window
 * written with FAIL_IF_EXISTS, which only one of several simultaneous calls can win. A plain
 * get-then-set let them all through.
 */
export async function takeRateLimit(key: string, windowMs: number, now = Date.now()): Promise<boolean> {
  const last = await kvs.get<{ at: number }>(key);
  if (last && now - last.at < windowMs) return false;
  try {
    await kvs.set(`${key}:w${Math.floor(now / windowMs)}`, { at: now }, { ttl: RATE_LIMIT_TTL, keyPolicy: 'FAIL_IF_EXISTS' });
  } catch (e) {
    if (isTaken(e)) return false;
    throw e;
  }
  await kvs.set(key, { at: now }, { ttl: RATE_LIMIT_TTL });
  return true;
}
