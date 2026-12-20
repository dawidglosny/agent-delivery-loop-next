// QA L19: Polish risk terms match their inflected forms. The matcher adds only English
// plurals, so the default dictionaries list the Polish case forms themselves.
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, scoreIssue } from '../../src/aifit/engine';
import { DEFAULT_DICTIONARIES, LEGACY_RISK_V1, RUBRIC_CODE_VERSION, mergeSettings } from '../../src/aifit/engine/settings';
import type { DictionaryKey, IssueInputs, Settings } from '../../src/aifit/engine/types';
import * as F from './fixtures';

const domains = (summary: string, s: Settings = DEFAULT_SETTINGS) =>
  scoreIssue(F.base({ summary, descriptionAdf: F.doc(F.p('Zmiana opisana w zadaniu.')) }) as IssueInputs, s).criteria.find((c) => c.id === 'C5')
    ?.domains ?? [];

describe('Polish inflected risk terms (QA L19)', () => {
  it.each([
    ['Obsługa płatności kartą', 'payments'],
    ['Wysyłka faktur do klientów', 'payments'],
    ['Korekta na fakturze', 'payments'],
    ['Eksport danych osobowych', 'personal-data'],
    ['Nadawanie uprawnień w projekcie', 'security'],
    ['Przegląd bezpieczeństwa logowania', 'security'],
    ['Plan migracji tabel', 'data-migration'],
    ['Zmiany w infrastrukturze', 'infrastructure'],
  ])('"%s" flags %s', (summary, domain) => {
    expect(domains(summary)).toContain(domain);
  });

  it('still matches whole words only', () => {
    expect(domains('Fakturownia jako przykład nazwy')).not.toContain('payments');
  });

  it('bumped the code version to 8, so stored results re-score', () => {
    expect(RUBRIC_CODE_VERSION).toBeGreaterThanOrEqual(8);
  });
});

describe('stored settings with the old one-form risk lists', () => {
  const keys = Object.keys(LEGACY_RISK_V1) as DictionaryKey[];

  it('read each untouched old default as the new default', () => {
    for (const key of keys) {
      const s = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, [key]: [...LEGACY_RISK_V1[key]!] } } as Partial<Settings>);
      expect(s.dictionaries[key]).toEqual(DEFAULT_DICTIONARIES[key]);
    }
    const all = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, ...LEGACY_RISK_V1 } } as Partial<Settings>);
    expect(domains('Wysyłka faktur do klientów', all)).toContain('payments');
  });

  it('keep a list the admin changed', () => {
    const custom = [...LEGACY_RISK_V1.payments!, 'stripe'];
    const s = mergeSettings({ dictionaries: { ...DEFAULT_DICTIONARIES, payments: custom } } as Partial<Settings>);
    expect(s.dictionaries.payments).toEqual(custom);
    expect(domains('Wysyłka faktur do klientów', s)).not.toContain('payments');
  });
});
