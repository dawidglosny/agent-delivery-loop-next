import { describe, expect, it } from 'vitest';
import { extractAdf, plainText } from '../../src/aifit/engine/adf';
import { gwtTriples } from '../../src/aifit/engine/features';
import { DEFAULT_SETTINGS, isApplicable, isStale, scoreIssue } from '../../src/aifit/engine';
import { canonicalJson, inputHash } from '../../src/aifit/engine/hash';
import { scaleSubChecks } from '../../src/aifit/engine/rubric';
import { RUBRIC_CODE_VERSION, nextSettings, validateSettings } from '../../src/aifit/engine/settings';
import { countMatches, hostOf, isDesignUrl, matchedTerms, normalize } from '../../src/aifit/engine/text';
import type { IssueInputs, ScoreResult, Settings } from '../../src/aifit/engine/types';
import * as F from './fixtures';

const S = DEFAULT_SETTINGS;
const crit = (r: ScoreResult, id: string) => r.criteria.find((c) => c.id === id)!;
const pts = (r: ScoreResult) => r.criteria.map((c) => c.points);

describe('golden fixtures (byte-identical results)', () => {
  const all: [string, IssueInputs, Settings?][] = [
    ['F01-tp14-reference', F.F01],
    ['F02-perfect-backend', F.F02],
    ['F03-empty', F.F03],
    ['F04-gwt-only', F.F04],
    ['F05-tasklist-ac', F.F05],
    ['F06-vague-ac', F.F06],
    ['F07-blocked', F.F07],
    ['F08-three-domains', F.F08],
    ['F09-parent-with-children', F.F09],
    ['F10-polish', F.F10_PL],
    ['F11-over-estimate', F.F11],
    ['F12-huge-description', F.F12],
    ['F13-weights-custom', F.F13, { ...S, weights: { C1: 30, C2: 20, C3: 20, C4: 10, C5: 20 } }],
    ['F14-unknown-adf-nodes', F.F14],
  ];
  it.each(all)('%s', async (name, inputs, settings) => {
    const result = scoreIssue(inputs, settings ?? S);
    await expect(`${JSON.stringify(result, null, 2)}\n`).toMatchFileSnapshot(`./golden/${name}.result.json`);
  });
});

describe('rubric v1 (spec §4.2 and §12.2)', () => {
  it('AC-01 / F01: TP-14 reference scores 72, Ready with gaps, projected 95', () => {
    const r = scoreIssue(F.F01, S);
    expect(pts(r)).toEqual([0, 20, 22, 15, 15]);
    expect(r.score).toBe(72);
    expect(r.band).toBe('hybrid');
    expect(r.bandCapped).toBe(false);
    expect(r.gaps.map((g) => [g.id, g.missing, g.action])).toEqual([
      ['C1.1', 20, 'addCriteria'],
      ['C3.4', 3, 'linkDesign'],
    ]);
    expect(r.projectedScore).toBe(95);
    expect(r.projectedBand).toBe('agent');
    expect(crit(r, 'C5').domains).toEqual(['auth']);
  });

  it('AC-02 / AC-03: appending criteria gives 92, then a Figma link gives 95', () => {
    const appended = F.doc(
      ...(F.F01.descriptionAdf!.content ?? []),
      F.h('Acceptance criteria'),
      F.ul(
        'Given a new visitor, when they submit a valid email and password, then an account is created',
        'Given an address that is already registered, when the visitor submits it, then a clear message is shown',
      ),
      F.h('Out of scope'),
      F.ul('Social login'),
    );
    const afterAc = scoreIssue({ ...F.F01, descriptionAdf: appended }, S);
    expect(crit(afterAc, 'C1').points).toBe(20);
    expect(afterAc.score).toBe(92);

    const afterLink = scoreIssue(
      { ...F.F01, descriptionAdf: appended, remoteLinkUrls: ['https://www.figma.com/design/abc'] },
      S,
    );
    expect(afterLink.score).toBe(95);
    expect(afterLink.band).toBe('agent');
    expect(afterLink.gapCount).toBe(0);
  });

  it('F02: perfect backend item scores 100 / agent', () => {
    const r = scoreIssue(F.F02, S);
    expect(r.score).toBe(100);
    expect(r.band).toBe('agent');
    expect(r.gaps).toEqual([]);
    expect(r.projectedScore).toBe(100);
  });

  it('F03: summary only scores 52 / human', () => {
    const r = scoreIssue(F.F03, S);
    expect(pts(r)).toEqual([0, 14, 3, 15, 20]);
    expect(r.score).toBe(52);
    expect(r.band).toBe('human');
    expect(r.projectedScore).toBe(100);
  });

  it('F04: Given/When/Then lines without a heading count as criteria', () => {
    expect(crit(scoreIssue(F.F04, S), 'C1').failed).not.toContain('C1.1');
  });

  it('F05: a task list counts as criteria', () => {
    const r = scoreIssue(F.F05, S);
    expect(crit(r, 'C1').failed).toEqual([]);
    expect(crit(r, 'C1').points).toBe(20);
  });

  it('F06: vague terms fail C1.3 and are reported', () => {
    const r = scoreIssue(F.F06, S);
    expect(crit(r, 'C1').failed).toEqual(['C1.3']);
    expect(crit(r, 'C1').points).toBe(16);
    expect(r.gaps.find((g) => g.id === 'C1.3')?.params).toEqual({ terms: ['tbd', 'fast'] });
  });

  it('F07: an unresolved inward blocker fails C4.1; resolved and outward links do not', () => {
    const r = scoreIssue(F.F07, S);
    expect(crit(r, 'C4').failed).toEqual(['C4.1']);
    expect(crit(r, 'C4').points).toBe(5);
    expect(r.gaps.find((g) => g.id === 'C4.1')?.params).toEqual({ keys: ['TP-12'] });
  });

  it('AC-11 / F08: three risk domains cap the band at hybrid', () => {
    const r = scoreIssue(F.F08, S);
    expect(crit(r, 'C5').domains).toEqual(['auth', 'payments', 'personal-data']);
    expect(crit(r, 'C5').points).toBe(5);
    expect(r.score).toBe(85);
    expect(r.band).toBe('hybrid');
    expect(r.bandCapped).toBe(true);
    expect(r.projectedBand).toBe('hybrid');
  });

  it('F09: a parent with children fails C2.1', () => {
    const r = scoreIssue(F.F09, S);
    expect(crit(r, 'C2').failed).toEqual(['C2.1']);
    expect(r.gaps[0]).toEqual({ id: 'C2.1', missing: 8, action: null, params: { n: 3 } });
  });

  it('F10: Polish headings score like the English equivalent', () => {
    const pl = scoreIssue(F.F10_PL, S);
    const en = scoreIssue(F.F10_EN, S);
    expect(crit(pl, 'C1')).toEqual(crit(en, 'C1'));
    expect(crit(pl, 'C2')).toEqual(crit(en, 'C2'));
    expect(crit(pl, 'C1').points).toBe(20);
  });

  it('F11: an estimate above the maximum fails C2.2; no estimate is not penalised', () => {
    expect(crit(scoreIssue(F.F11, S), 'C2').failed).toEqual(['C2.2']);
    expect(crit(scoreIssue({ ...F.F11, storyPoints: 5 }, S), 'C2').failed).toEqual([]);
    expect(crit(scoreIssue({ ...F.F11, storyPoints: null }, S), 'C2').failed).toEqual([]);
  });

  it('AC-18 / F12: a huge description is truncated without error', () => {
    const r = scoreIssue(F.F12, S);
    expect(r.truncated).toBe(true);
    // The TODO sits after the limit, so it is not seen.
    expect(crit(r, 'C4').failed).toEqual([]);
  });

  it('F13: custom weights scale sub-checks and keep the total within 100', () => {
    const settings = { ...S, weights: { C1: 30, C2: 20, C3: 20, C4: 10, C5: 20 } };
    const r = scoreIssue(F.F13, settings);
    expect(r.criteria.map((c) => c.max)).toEqual([30, 20, 20, 10, 20]);
    expect(pts(r)).toEqual([0, 20, 18, 10, 15]);
    expect(r.score).toBe(63);
    expect(r.gaps[0]).toMatchObject({ id: 'C1.1', missing: 30 });
    const perfect = scoreIssue(F.F02, settings);
    expect(perfect.score).toBe(100);
  });

  it('F14: unknown ADF nodes are ignored, nested text is kept', () => {
    const x = extractAdf(F.F14.descriptionAdf);
    expect(plainText(x)).toContain('IN REVIEW');
    expect(plainText(x)).toContain('Nested text survives');
    expect(() => scoreIssue(F.F14, S)).not.toThrow();
  });

  it('C1.2: a single criterion fails C1.2 only', () => {
    const r = scoreIssue(F.base({ summary: 'x', descriptionAdf: F.doc(F.h('AC'), F.ul('Only one')) }), S);
    expect(crit(r, 'C1').failed).toEqual(['C1.2']);
    expect(r.gaps.find((g) => g.id === 'C1.2')).toMatchObject({ missing: 4, action: 'addCriteria' });
  });

  it('C1.1 (d): the acceptance-criteria field counts', () => {
    const r = scoreIssue(F.base({ summary: 'x', acFieldValue: 'First\n\nSecond' }), S);
    expect(crit(r, 'C1').points).toBe(20);
  });

  it('C1.1 (a): a bold paragraph works as a heading', () => {
    const adf = F.doc(F.p(F.t('Definition of done:', 'strong')), F.ul('Tests pass', 'Docs updated'));
    expect(crit(scoreIssue(F.base({ summary: 'x', descriptionAdf: adf }), S), 'C1').points).toBe(20);
  });

  it('C3.2: inline code, a file path or dev info are technical anchors; URLs are not', () => {
    const withUrlOnly = F.base({
      summary: 'x',
      descriptionAdf: F.doc(F.p('See https://docs.example.com/guide.html for details')),
    });
    expect(crit(scoreIssue(withUrlOnly, S), 'C3').failed).toContain('C3.2');
    const inlineCode = F.base({ summary: 'x', descriptionAdf: F.doc(F.p('Call ', F.t('retry()', 'code'))) });
    expect(crit(scoreIssue(inlineCode, S), 'C3').failed).not.toContain('C3.2');
    expect(crit(scoreIssue({ ...withUrlOnly, hasDevInfo: true }, S), 'C3').failed).not.toContain('C3.2');
  });

  it('C3.3: a "Relates" issue link is a reference; a Figma-only link is not', () => {
    const figmaOnly = F.base({ summary: 'x', remoteLinkUrls: ['https://www.figma.com/design/abc'] });
    expect(crit(scoreIssue(figmaOnly, S), 'C3').failed).toContain('C3.3');
    const relates = F.base({
      summary: 'x',
      issueLinks: [{ id: '1', typeName: 'Relates', direction: 'outward', otherKey: 'TP-2', otherStatusCategory: 'new' }],
    });
    expect(crit(scoreIssue(relates, S), 'C3').failed).not.toContain('C3.3');
  });

  it('C3.4: a UI label triggers the design-link check; a link mark to Figma satisfies it', () => {
    const ui = F.base({ summary: 'x', labels: ['frontend'] });
    expect(crit(scoreIssue(ui, S), 'C3').failed).toContain('C3.4');
    const withFigma = { ...ui, descriptionAdf: F.doc(F.p(F.link('mock', 'https://figma.com/file/1'))) };
    expect(crit(scoreIssue(withFigma, S), 'C3').failed).not.toContain('C3.4');
  });

  it('C4.2: open questions in code blocks are ignored', () => {
    const inCode = F.base({ summary: 'x', descriptionAdf: F.doc(F.code('// TODO remove')) });
    expect(crit(scoreIssue(inCode, S), 'C4').failed).toEqual([]);
    const inText = F.base({ summary: 'x', descriptionAdf: F.doc(F.p('Open question: which queue?')) });
    expect(crit(scoreIssue(inText, S), 'C4').failed).toEqual(['C4.2']);
  });

  it('C5 never produces gaps, and the score floor is 0', () => {
    const allDomains = F.base({
      summary: 'login payment security gdpr migration terraform',
    });
    const r = scoreIssue(allDomains, S);
    expect(crit(r, 'C5').points).toBe(0);
    expect(r.gaps.some((g) => g.id.startsWith('C5'))).toBe(false);
  });

  it('AC-13: raising the agent threshold to 85 moves an 83 to hybrid and bumps the rubric version', () => {
    // F09 (−8 children) with 8 points (−6) and a UI label without a design link (−3) = 83.
    const inputs = { ...F.F09, storyPoints: 8, labels: ['frontend'] };
    const before = scoreIssue(inputs, S);
    expect(before.score).toBe(83);
    expect(before.band).toBe('agent');

    const s85 = nextSettings(S, { ...S, thresholds: { agent: 85, hybrid: 60 } });
    expect(s85.rubricVersion).toBe(S.rubricVersion + 1);
    const after = scoreIssue(inputs, s85);
    expect(after.band).toBe('hybrid');
    expect(after.rubricVersion).toBe(2000 + RUBRIC_CODE_VERSION);
    expect(isStale(before, after.inputHash, after.rubricVersion)).toBe(true);
  });
});

describe('determinism and hashing (AF-FR-07, §8.3)', () => {
  it('AC-12: identical inputs give identical results', () => {
    expect(scoreIssue(F.F01, S)).toEqual(scoreIssue(structuredClone(F.F01), S));
  });

  it('hash ignores label, component, link and remote link order', () => {
    const a = { ...F.F07, labels: ['a', 'b'], remoteLinkUrls: ['https://x.io/1', 'https://x.io/2'] };
    const b = {
      ...a,
      labels: ['b', 'a'],
      remoteLinkUrls: ['https://x.io/2', 'https://x.io/1'],
      issueLinks: [...a.issueLinks].reverse(),
    };
    expect(inputHash(a)).toBe(inputHash(b));
    expect(inputHash(a)).not.toBe(inputHash({ ...a, summary: 'changed' }));
    expect(inputHash(a)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe('{"a":[{"d":2}],"b":1}');
  });

  it('isStale compares the hash and the rubric version', () => {
    expect(isStale(null, 'h', 1)).toBe(true);
    expect(isStale({ inputHash: 'h', rubricVersion: 1 }, 'h', 1)).toBe(false);
    expect(isStale({ inputHash: 'h', rubricVersion: 1 }, 'h', 2)).toBe(true);
    expect(isStale({ inputHash: 'h', rubricVersion: 1 }, 'x', 1)).toBe(true);
  });

  it('AF-FR-01: applicability follows enabled issue types', () => {
    expect(isApplicable('Story', S)).toBe(true);
    expect(isApplicable('Epic', S)).toBe(false);
  });
});

describe('settings (§8.2)', () => {
  it('AC-14: weights must add up to 100', () => {
    const errors = validateSettings({ ...S, weights: { C1: 20, C2: 20, C3: 20, C4: 15, C5: 20 } });
    expect(errors.map((e) => e.field)).toEqual(['weights']);
  });

  it('defaults are valid', () => {
    expect(validateSettings(S)).toEqual([]);
  });

  it('rejects bad thresholds, domains, dictionaries, issue types and max points', () => {
    const errors = validateSettings({
      ...S,
      thresholds: { agent: 60, hybrid: 70 },
      designDomains: ['not a host'],
      dictionaries: { ...S.dictionaries, ui: ['x'.repeat(61)] },
      enabledIssueTypes: [],
      maxStoryPoints: 0,
      weights: { C1: -1, C2: 20, C3: 25, C4: 15, C5: 41 },
    });
    expect(errors.map((e) => e.field).sort()).toEqual(
      ['designDomains', 'dictionaries.ui', 'enabledIssueTypes', 'maxStoryPoints', 'thresholds', 'weights'].sort(),
    );
  });

  it('the AI toggle does not bump the rubric version', () => {
    expect(nextSettings(S, { ...S, aiDraftEnabled: true }).rubricVersion).toBe(S.rubricVersion);
  });
});

describe('text helpers', () => {
  it('matches Polish words on word boundaries', () => {
    expect(matchedTerms(normalize('Zmiana hasła i HASŁO'), ['hasło'])).toEqual(['hasło']);
    expect(matchedTerms(normalize('Hasłowanie'), ['hasło'])).toEqual([]);
    expect(countMatches(normalize('UI and ui, but not build'), ['ui'])).toBe(2);
  });

  it('normalizes with NFKC and collapses whitespace', () => {
    expect(normalize('  Ｆｕｌｌ\twidth \n TEXT ')).toBe('full width text');
  });

  it('design URLs match the host or its subdomains only', () => {
    expect(isDesignUrl('https://www.figma.com/design/x', S.designDomains)).toBe(true);
    expect(isDesignUrl('https://embed.figma.com/x', S.designDomains)).toBe(true);
    expect(isDesignUrl('https://notfigma.com/x', S.designDomains)).toBe(false);
    expect(isDesignUrl('ftp://figma.com/x', S.designDomains)).toBe(false);
    expect(hostOf('not a url')).toBeNull();
  });

  it('finds Given/When/Then across lines and in one line', () => {
    expect(gwtTriples(['Given a', 'noise', 'When b', 'Then c'])).toHaveLength(1);
    expect(gwtTriples(['- Given a, when b, then c'])).toHaveLength(1);
    expect(gwtTriples(['Zakładając a', 'Gdy b', 'Wtedy c'])).toHaveLength(1);
    expect(gwtTriples(['When b', 'Then c'])).toHaveLength(0);
  });
});

describe('ADF extraction (§7.5)', () => {
  it('collects links from marks, cards and plain text', () => {
    const x = extractAdf(
      F.doc(
        F.p(F.link('a', 'https://a.io'), ' and https://b.io/x', F.card('https://c.io')),
        { type: 'blockCard', attrs: { url: 'https://d.io' } },
      ),
    );
    expect(x.links).toEqual(['https://a.io', 'https://b.io/x', 'https://c.io', 'https://d.io']);
  });

  it('splits hard breaks into lines and handles nested lists', () => {
    const adf = F.doc(
      { type: 'paragraph', content: [F.t('Given a'), { type: 'hardBreak' }, F.t('When b'), { type: 'hardBreak' }, F.t('Then c')] },
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [F.p('outer'), F.ul('inner')] }],
      },
    );
    const x = extractAdf(adf);
    expect(x.lines.filter((l) => l.kind === 'listItem').map((l) => l.text)).toEqual(['outer', 'inner']);
    expect(crit(scoreIssue(F.base({ summary: 'x', descriptionAdf: adf }), S), 'C1').failed).not.toContain('C1.1');
  });

  it('returns empty features for an empty description', () => {
    expect(extractAdf(null)).toEqual({ lines: [], headings: [], links: [], hasCode: false, truncated: false });
  });
});

describe('scaleSubChecks', () => {
  it('keeps the sum equal to the weight', () => {
    for (const w of [0, 1, 7, 10, 13, 20, 33, 100]) {
      const m = scaleSubChecks(
        [
          { id: 'a', points: 8 },
          { id: 'b', points: 7 },
          { id: 'c', points: 7 },
          { id: 'd', points: 3 },
        ],
        w,
      );
      expect([...m.values()].reduce((x, y) => x + y, 0)).toBe(w);
    }
  });
});
