import { kvs } from '@forge/kvs';
import { createHash } from 'node:crypto';
import { DEFAULT_SETTINGS } from '../aifit/engine/settings';
import type { Settings } from '../aifit/engine/types';

const SETTINGS_KEY = 'af:settings';

/** Saved settings merged over the defaults, so new fields get default values. */
export async function loadSettings(): Promise<Settings> {
  const saved = await kvs.get<Partial<Settings>>(SETTINGS_KEY);
  if (!saved) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...saved.thresholds },
    weights: { ...DEFAULT_SETTINGS.weights, ...saved.weights },
    dictionaries: { ...DEFAULT_SETTINGS.dictionaries, ...saved.dictionaries },
  };
}

export const saveSettings = (s: Settings) => kvs.set(SETTINGS_KEY, s);

/** Account IDs are hashed in KVS keys (decision D4: no personal data reporting needed). */
export const hashAccount = (accountId: string) => createHash('sha256').update(accountId).digest('hex').slice(0, 16);

/**
 * Returns true when the caller may proceed and records the attempt.
 * One attempt per `windowMs` per key (AF-FR-06).
 */
export async function takeRateLimit(key: string, windowMs: number, now = Date.now()): Promise<boolean> {
  const last = await kvs.get<{ at: number }>(key);
  if (last && now - last.at < windowMs) return false;
  await kvs.set(key, { at: now });
  return true;
}
