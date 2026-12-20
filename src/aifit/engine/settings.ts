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
 * 6 (KAN-24): the ui dictionary no longer has the bare word "form" (it also means shape or
 * version); phrases that only mean an input page replace it.
 * 7 (KAN-25): a URL written as inline code is an example, not a link; a link mark on
 * that text still counts.
 * 8 (QA L19): the Polish terms of the risk dictionaries list their inflected forms
 * ("płatności", "faktur", "danych osobowych"); the matcher still adds only English plurals.
 */
export const RUBRIC_CODE_VERSION = 8;

export const effectiveRubricVersion = (settings: Settings): number =>
  settings.rubricVersion * 1000 + RUBRIC_CODE_VERSION;

// Polish case forms of the risk terms, singular and plural (QA L19).
const PL_PAYMENTS = [
  'płatność',
  'płatności',
  'płatnością',
  'płatnościach',
  'płatnościami',
  'płatnościom',
  'faktura',
  'faktury',
  'faktur',
  'fakturę',
  'fakturze',
  'fakturą',
  'fakturach',
  'fakturami',
  'fakturom',
];
const PL_SECURITY = [
  'uprawnienia',
  'uprawnienie',
  'uprawnień',
  'uprawnieniu',
  'uprawnieniem',
  'uprawnieniach',
  'uprawnieniami',
  'uprawnieniom',
  'bezpieczeństwo',
  'bezpieczeństwa',
  'bezpieczeństwu',
  'bezpieczeństwem',
  'bezpieczeństwie',
];
const PL_PERSONAL_DATA = ['dane osobowe', 'danych osobowych', 'danymi osobowymi', 'danym osobowym'];
const PL_DATA_MIGRATION = ['migracja', 'migracji', 'migrację', 'migracją', 'migracje', 'migracjach', 'migracjami', 'migracjom'];
const PL_INFRASTRUCTURE = ['infrastruktura', 'infrastruktury', 'infrastrukturze', 'infrastrukturę', 'infrastrukturą'];

export const DEFAULT_DICTIONARIES: Record<DictionaryKey, string[]> = {
  acHeading: ['acceptance criteria', 'ac', 'definition of done', 'dod', 'kryteria akceptacji'],
  vague: ['tbd', 'etc', 'as needed', 'user-friendly', 'fast', 'properly', 'nice', 'do ustalenia', 'itp', 'szybko', 'intuicyjnie'],
  scope: ['out of scope', 'non-goals', 'not in scope', 'poza zakresem', 'nie obejmuje'],
  // No bare "form": "in their exact form" is not interface work (KAN-24). Plurals
  // ("web forms", "form fields") match through the plural rule (KAN-19).
  ui: [
    'ui',
    'frontend',
    'ux',
    'design',
    'screen',
    'mobile',
    'web',
    'web form',
    'input form',
    'form field',
    'form component',
    'form validation',
    'sign-up form',
    'signup form',
    'registration form',
    'login form',
    'contact form',
    'feedback form',
    'search form',
    'settings form',
  ],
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
    // Polish terms list their inflected forms: matching adds only English plurals (QA L19).
    ...PL_PAYMENTS,
  ],
  security: ['security', 'permission', 'role', 'encryption', 'secret', 'vulnerability', ...PL_SECURITY],
  personalData: ['pii', 'personal data', 'gdpr', 'rodo', 'email address', 'phone number', ...PL_PERSONAL_DATA],
  dataMigration: ['migration', 'delete data', 'purge', 'backfill', 'schema change', ...PL_DATA_MIGRATION],
  infrastructure: ['production config', 'terraform', 'kubernetes', 'dns', 'ci/cd', 'infrastructure', ...PL_INFRASTRUCTURE],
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
 * Earlier default lists. Saving settings stores every dictionary, so sites that saved
 * settings carry them. When a saved list is exactly an old default (same terms, same
 * order) an admin never changed it, and it reads as the current default. Any other
 * list is the admin's and is kept as is. Nothing is rewritten in storage.
 */
/** The default payments list before KAN-16 (it had the bare word "card"). */
export const LEGACY_PAYMENTS_V1: readonly string[] = ['payment', 'billing', 'invoice', 'card', 'checkout', 'refund', 'płatność', 'faktura'];
/** The default ui list before KAN-24 (it had the bare word "form"). */
export const LEGACY_UI_V1: readonly string[] = ['ui', 'frontend', 'ux', 'design', 'screen', 'form', 'mobile', 'web'];
/** The default risk lists before QA L19 (one Polish form per term). */
export const LEGACY_RISK_V1: Readonly<Partial<Record<DictionaryKey, readonly string[]>>> = {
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

const LEGACY_DEFAULTS: ReadonlyArray<readonly [DictionaryKey, readonly string[]]> = [
  ['payments', LEGACY_PAYMENTS_V1],
  ['ui', LEGACY_UI_V1],
  ...(Object.entries(LEGACY_RISK_V1) as [DictionaryKey, readonly string[]][]),
];

const sameTerms = (a: unknown, b: readonly string[]) =>
  Array.isArray(a) && a.length === b.length && a.every((t, i) => t === b[i]);

function readDictionaries(saved: Partial<Settings['dictionaries']> | undefined): Settings['dictionaries'] {
  const merged = { ...DEFAULT_SETTINGS.dictionaries, ...saved };
  for (const [key, legacy] of LEGACY_DEFAULTS) {
    if (sameTerms(saved?.[key], legacy)) merged[key] = DEFAULT_SETTINGS.dictionaries[key];
  }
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
