import { DEFAULT_LANES, LANES_VERSION, readLanes, validateLanes } from './lanes';
import type { CriterionId, DictionaryKey, Settings } from './types';

/**
 * Bump on every change to the engine's default rules (spec §13).
 * 2 (KAN-16): the payments dictionary no longer has the bare word "card"; paths under an
 * out-of-scope heading are not read. Stored results re-score lazily (isStale).
 * 3 (KAN-19): terms also match their English plural (-s, -es), and a term made of
 * punctuation ("???") matches right after a word.
 * 4 (KAN-20): an open-question label or heading that only says there are none does not count.
 * 5 (KAN-23): URLs in text drop trailing sentence punctuation; paragraphs of a task or
 * decision item are joined with a space; code blocks past the length limit add no line.
 */
export const RUBRIC_CODE_VERSION = 5;

export const effectiveRubricVersion = (settings: Settings): number =>
  settings.rubricVersion * 1000 + RUBRIC_CODE_VERSION;

export const DEFAULT_DICTIONARIES: Record<DictionaryKey, string[]> = {
  acHeading: ['acceptance criteria', 'ac', 'definition of done', 'dod', 'kryteria akceptacji'],
  vague: ['tbd', 'etc', 'as needed', 'user-friendly', 'fast', 'properly', 'nice', 'do ustalenia', 'itp', 'szybko', 'intuicyjnie'],
  scope: ['out of scope', 'non-goals', 'not in scope', 'poza zakresem', 'nie obejmuje'],
  ui: ['ui', 'frontend', 'ux', 'design', 'screen', 'form', 'mobile', 'web'],
  openQuestion: ['tbd', 'todo', '???', 'to be decided', 'open question', 'do ustalenia', 'do potwierdzenia'],
  auth: ['auth', 'authentication', 'login', 'sign-in', 'sign-up', 'password', 'sso', 'oauth', 'jwt', 'logowanie', 'hasło'],
  // Matching is whole-word or whole-phrase: a bare "card" flagged "Landed card" (KAN-16), and
  // "card payment" does not match "card payments", so both forms are listed.
  payments: [
    'payment',
    'billing',
    'invoice',
    'credit card',
    'debit card',
    'card number',
    'card details',
    'card payment',
    'card payments',
    'checkout',
    'refund',
    'płatność',
    'faktura',
  ],
  security: ['security', 'permission', 'role', 'encryption', 'secret', 'vulnerability', 'uprawnienia', 'bezpieczeństwo'],
  personalData: ['pii', 'personal data', 'gdpr', 'rodo', 'email address', 'phone number', 'dane osobowe'],
  dataMigration: ['migration', 'delete data', 'purge', 'backfill', 'schema change', 'migracja'],
  infrastructure: ['production config', 'terraform', 'kubernetes', 'dns', 'ci/cd', 'infrastructure', 'infrastruktura'],
};

export const DEFAULT_SETTINGS: Settings = {
  schemaVersion: 1,
  rubricVersion: 1,
  thresholds: { agent: 80, hybrid: 60 },
  weights: { C1: 20, C2: 20, C3: 25, C4: 15, C5: 20 },
  enabledIssueTypes: ['Story', 'Task', 'Bug', 'Sub-task'],
  maxStoryPoints: 5,
  blockingLinkTypeName: 'Blocks',
  relatesLinkTypeName: 'Relates',
  designDomains: ['figma.com', 'www.figma.com'],
  dictionaries: DEFAULT_DICTIONARIES,
  aiDraftEnabled: false,
  lanesVersion: LANES_VERSION,
  lanes: DEFAULT_LANES,
};

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export type ValidationError = { field: string; message: string };

export function validateSettings(s: Settings): ValidationError[] {
  const errors: ValidationError[] = [];
  const { agent, hybrid } = s.thresholds;
  if (!Number.isInteger(agent) || !Number.isInteger(hybrid) || hybrid < 1 || agent > 100 || hybrid >= agent) {
    errors.push({ field: 'thresholds', message: 'Use whole numbers with 1 ≤ Ready with gaps < Agent-ready ≤ 100.' });
  }
  const ids: CriterionId[] = ['C1', 'C2', 'C3', 'C4', 'C5'];
  const weights = ids.map((id) => s.weights[id]);
  if (weights.some((w) => !Number.isInteger(w) || w < 0)) {
    errors.push({ field: 'weights', message: 'Weights must be whole numbers of 0 or more.' });
  } else if (weights.reduce((a, b) => a + b, 0) !== 100) {
    errors.push({ field: 'weights', message: 'Weights must add up to 100.' });
  }
  if (!Number.isInteger(s.maxStoryPoints) || s.maxStoryPoints < 1) {
    errors.push({ field: 'maxStoryPoints', message: 'Use a whole number of 1 or more.' });
  }
  if (s.enabledIssueTypes.length === 0) {
    errors.push({ field: 'enabledIssueTypes', message: 'Enable at least one work item type.' });
  }
  for (const [key, terms] of Object.entries(s.dictionaries)) {
    if (terms.length > 100 || terms.some((t) => t.trim().length === 0 || t.length > 60)) {
      errors.push({ field: `dictionaries.${key}`, message: 'Use at most 100 terms of 1 to 60 characters.' });
    }
  }
  if (s.designDomains.length === 0 || s.designDomains.some((d) => !HOSTNAME.test(d))) {
    errors.push({ field: 'designDomains', message: 'Use valid host names, for example figma.com.' });
  }
  errors.push(...validateLanes(s.lanes));
  return errors;
}

/** Fields whose change invalidates stored scores (spec §8.2 "Version bump"). */
export function scoringFieldsChanged(a: Settings, b: Settings): boolean {
  const pick = (s: Settings) => ({
    thresholds: s.thresholds,
    weights: s.weights,
    enabledIssueTypes: s.enabledIssueTypes,
    storyPointsFieldId: s.storyPointsFieldId ?? null,
    maxStoryPoints: s.maxStoryPoints,
    acFieldId: s.acFieldId ?? null,
    blockingLinkTypeName: s.blockingLinkTypeName,
    relatesLinkTypeName: s.relatesLinkTypeName,
    designDomains: s.designDomains,
    dictionaries: s.dictionaries,
  });
  return JSON.stringify(pick(a)) !== JSON.stringify(pick(b));
}

/** Merge saved settings with a new draft, bumping rubricVersion when scoring changes. */
export function nextSettings(current: Settings, draft: Settings): Settings {
  const bump = scoringFieldsChanged(current, draft);
  return { ...draft, schemaVersion: 1, lanesVersion: LANES_VERSION, rubricVersion: current.rubricVersion + (bump ? 1 : 0) };
}

/** Old shapes still read: missing fields take defaults, lanes are coerced (see readLanes). */
/**
 * The default payments list before KAN-16. Saving settings stores every dictionary, so
 * sites that saved settings carry this list. When it is exactly this list (same terms,
 * same order) an admin never changed it, and it reads as the current default. Any
 * other list is the admin's and is kept as is. Nothing is rewritten in storage.
 */
export const LEGACY_PAYMENTS_V1: readonly string[] = ['payment', 'billing', 'invoice', 'card', 'checkout', 'refund', 'płatność', 'faktura'];

const sameTerms = (a: unknown, b: readonly string[]) =>
  Array.isArray(a) && a.length === b.length && a.every((t, i) => t === b[i]);

function readDictionaries(saved: Partial<Settings['dictionaries']> | undefined): Settings['dictionaries'] {
  const merged = { ...DEFAULT_SETTINGS.dictionaries, ...saved };
  if (sameTerms(saved?.payments, LEGACY_PAYMENTS_V1)) merged.payments = DEFAULT_SETTINGS.dictionaries.payments;
  return merged;
}

export function mergeSettings(saved: Partial<Settings> | undefined | null): Settings {
  // Copies the defaults, so callers never share (and mutate) DEFAULT_LANES.
  if (!saved) return { ...DEFAULT_SETTINGS, lanes: readLanes(undefined) };
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    thresholds: { ...DEFAULT_SETTINGS.thresholds, ...saved.thresholds },
    weights: { ...DEFAULT_SETTINGS.weights, ...saved.weights },
    dictionaries: readDictionaries(saved.dictionaries),
    lanesVersion: LANES_VERSION,
    lanes: readLanes(saved.lanes),
  };
}
