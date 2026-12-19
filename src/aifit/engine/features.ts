import { extractAdf, plainTextNoCode, type AdfExtract } from './adf';
import { openQuestionTerms } from './open-questions';
import { containsAny, countMatches, isDesignUrl, matchedTerms, normalize, wordCount } from './text';
import type { IssueInputs, RiskDomain, Settings } from './types';

export const MAX_LINKS = 200;

export type Features = {
  // C1
  acPresent: boolean;
  acItems: string[];
  vagueTerms: string[];
  // C2
  childCount: number;
  storyPoints: number | null;
  scopeStated: boolean;
  // C3
  descriptionWords: number;
  technicalAnchor: boolean;
  referenceLink: boolean;
  uiSignal: boolean;
  designLink: boolean;
  // C4
  blockedBy: string[];
  openQuestions: boolean;
  /** The open-question terms that count (KAN-20), shown in the C4 reason. */
  openQuestionTerms: string[];
  // C5
  riskDomains: RiskDomain[];
  truncated: boolean;
};

const RISK_DICTS: [RiskDomain, keyof Settings['dictionaries']][] = [
  ['auth', 'auth'],
  ['payments', 'payments'],
  ['security', 'security'],
  ['personal-data', 'personalData'],
  ['data-migration', 'dataMigration'],
  ['infrastructure', 'infrastructure'],
];

const FILE_PATH = /[\w.-]+\/[\w./-]+\.[a-z]{1,5}(?![\w])/;
const URL_ANYWHERE = /https?:\/\/\S+/g;

const B = '(?<![\\p{L}\\p{N}_])';
const E = '(?![\\p{L}\\p{N}_])';
const GIVEN = new RegExp(`^(given|zakładając)${E}`, 'u');
const WHEN = new RegExp(`^(when|gdy)${E}`, 'u');
const THEN = new RegExp(`^(then|wtedy)${E}`, 'u');
const ONE_LINE_GWT = new RegExp(`^(given|zakładając)${E}.*${B}(when|gdy)${E}.*${B}(then|wtedy)${E}`, 'u');

/** Given/When/Then triples, as normalized text (spec C1.1 b). */
export function gwtTriples(lines: string[]): string[] {
  const triples: string[] = [];
  let state: 'none' | 'given' | 'when' = 'none';
  let parts: string[] = [];
  for (const raw of lines) {
    const line = normalize(raw).replace(/^[-*•]\s*/, '');
    if (!line) continue;
    if (ONE_LINE_GWT.test(line)) {
      triples.push(line);
      state = 'none';
      parts = [];
    } else if (GIVEN.test(line)) {
      state = 'given';
      parts = [line];
    } else if (state === 'given' && WHEN.test(line)) {
      state = 'when';
      parts.push(line);
    } else if (state === 'when' && THEN.test(line)) {
      parts.push(line);
      triples.push(parts.join(' '));
      state = 'none';
      parts = [];
    }
  }
  return triples;
}

function acSection(x: AdfExtract, acTerms: string[]) {
  const acHeadings = new Set<number>();
  x.headings.forEach((h, i) => {
    if (containsAny(normalize(h.text), acTerms)) acHeadings.add(i);
  });
  const inSection = (headingIndex: number) => acHeadings.has(headingIndex);
  const items = x.lines.filter(
    (l) => (l.kind === 'listItem' || l.kind === 'taskItem') && inSection(l.headingIndex),
  );
  return { acHeadings, inSection, items: items.map((l) => l.text) };
}

export function extractFeatures(inputs: IssueInputs, settings: Settings): Features {
  const d = settings.dictionaries;
  const x = extractAdf(inputs.descriptionAdf);

  // ---------- C1 acceptance criteria
  const ac = acSection(x, d.acHeading);
  const nonCodeLines = x.lines.filter((l) => l.kind !== 'code').flatMap((l) => l.textNoCode.split('\n'));
  const triples = gwtTriples(nonCodeLines);
  const taskItems = x.lines.filter((l) => l.kind === 'taskItem').map((l) => l.text);
  const acFieldLines = (inputs.acFieldValue ?? '').split('\n').map((s) => s.trim()).filter(Boolean);

  const acPresent = ac.items.length > 0 || triples.length > 0 || taskItems.length > 0 || acFieldLines.length > 0;

  const seen = new Set<string>();
  const acItems: string[] = [];
  for (const item of [...ac.items, ...triples, ...taskItems, ...acFieldLines]) {
    const key = normalize(item).replace(/^[-*•]\s*/, '');
    if (key && !seen.has(key)) {
      seen.add(key);
      acItems.push(key);
    }
  }
  const vagueTerms = matchedTerms(acItems.join('\n'), d.vague);

  // ---------- shared text
  const descNoCode = normalize(plainTextNoCode(x));
  const allNoCode = normalize(`${inputs.summary}\n${plainTextNoCode(x)}`);
  const labelText = normalize([...inputs.labels, ...inputs.components].join('\n'));

  // ---------- C2 scope and size
  const scopeStated = containsAny(descNoCode, d.scope);

  // ---------- C3 context and links
  const nonAcText = x.lines
    .filter((l) => !(l.kind === 'heading' && ac.acHeadings.has(l.headingIndex)) && !ac.inSection(l.headingIndex))
    .map((l) => l.text)
    .join('\n');
  const descriptionWords = wordCount(nonAcText);

  const textWithoutUrls = x.lines.map((l) => l.text).join('\n').replace(URL_ANYWHERE, ' ');
  const technicalAnchor =
    inputs.components.length > 0 || x.hasCode || FILE_PATH.test(textWithoutUrls) || inputs.hasDevInfo === true;

  const issueLinks = inputs.issueLinks.slice(0, MAX_LINKS);
  const remoteUrls = inputs.remoteLinkUrls.slice(0, MAX_LINKS);
  const allUrls = [...x.links, ...remoteUrls];
  const referenceLink =
    allUrls.some((u) => !isDesignUrl(u, settings.designDomains)) ||
    issueLinks.some((l) => l.typeName === settings.relatesLinkTypeName);

  const uiSignal = containsAny(labelText, d.ui) || countMatches(allNoCode, d.ui) >= 2;
  const designLink = allUrls.some((u) => isDesignUrl(u, settings.designDomains));

  // ---------- C4 dependencies
  const blockedBy = issueLinks
    .filter(
      (l) => l.typeName === settings.blockingLinkTypeName && l.direction === 'inward' && l.otherStatusCategory !== 'done',
    )
    .map((l) => l.otherKey)
    .sort();
  const openQuestionHits = openQuestionTerms(inputs.summary, x, d.openQuestion);
  const openQuestions = openQuestionHits.length > 0;

  // ---------- C5 risk
  const riskDomains = RISK_DICTS.filter(
    ([, key]) => containsAny(labelText, d[key]) || containsAny(allNoCode, d[key]),
  ).map(([domain]) => domain);

  return {
    acPresent,
    acItems,
    vagueTerms,
    childCount: inputs.childCount,
    storyPoints: inputs.storyPoints,
    scopeStated,
    descriptionWords,
    technicalAnchor,
    referenceLink,
    uiSignal,
    designLink,
    blockedBy,
    openQuestions,
    openQuestionTerms: openQuestionHits,
    riskDomains,
    truncated: x.truncated,
  };
}
