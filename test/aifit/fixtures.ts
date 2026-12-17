// Golden fixtures F01–F14 (AI-Fit spec §12.2), built with small ADF helpers so
// they stay readable. The expected engine output of each is stored as JSON in
// test/aifit/golden/ and compared byte for byte.
import type { AdfNode, IssueInputs } from '../../src/aifit/engine/types';

// ---------- ADF builders
export const t = (text: string, ...marks: string[]): AdfNode => ({
  type: 'text',
  text,
  ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
export const link = (text: string, href: string): AdfNode => ({
  type: 'text',
  text,
  marks: [{ type: 'link', attrs: { href } }],
});
export const card = (url: string): AdfNode => ({ type: 'inlineCard', attrs: { url } });
export const p = (...content: (AdfNode | string)[]): AdfNode => ({
  type: 'paragraph',
  content: content.map((c) => (typeof c === 'string' ? t(c) : c)),
});
export const h = (text: string, level = 3): AdfNode => ({ type: 'heading', attrs: { level }, content: [t(text)] });
export const ul = (...items: string[]): AdfNode => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(i)] })),
});
export const tasks = (...items: string[]): AdfNode => ({
  type: 'taskList',
  attrs: { localId: 'tl' },
  content: items.map((i, n) => ({ type: 'taskItem', attrs: { localId: `t${n}`, state: 'TODO' }, content: [t(i)] })),
});
export const code = (text: string): AdfNode => ({ type: 'codeBlock', attrs: { language: 'ts' }, content: [t(text)] });
export const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', attrs: { version: 1 }, content } as AdfNode);

export const base = (over: Partial<IssueInputs>): IssueInputs => ({
  issueKey: 'TP-1',
  summary: '',
  descriptionAdf: null,
  labels: [],
  components: [],
  issueTypeName: 'Story',
  storyPoints: null,
  acFieldValue: null,
  childCount: 0,
  issueLinks: [],
  remoteLinkUrls: [],
  ...over,
});

const CONFLUENCE_SPEC = 'https://caskcode.atlassian.net/wiki/spaces/TP/pages/101/Registration+spec';

// ---------- F01: the mockup reference (TP-14), expected 72 / hybrid, projected 95
export const F01 = base({
  issueKey: 'TP-14',
  summary: 'Create user registration functionality',
  components: ['Auth'],
  descriptionAdf: doc(
    p(
      'Implement sign-up with email and password, including email verification and field validation. ' +
        'Reuse form components from the design system.',
    ),
    p('Validation rules: the email must be unique and the password needs at least twelve characters.'),
    p('Spec: ', card(CONFLUENCE_SPEC)),
    p('Out of scope: social login, password reset.'),
  ),
});

// ---------- F02: everything present, no UI, no risk → 100 / agent
const perfectDescription = (...extra: AdfNode[]) =>
  doc(
    p(
      'The nightly export worker fails when the storage API returns a 503. Add retries with exponential ' +
        'backoff so that a short outage does not fail the whole export run. The worker lives in ' +
        'services/export/worker.ts and uses the shared HTTP client.',
    ),
    ...extra,
    h('Acceptance criteria'),
    ul(
      'A 503 response is retried up to 3 times with exponential backoff',
      'After the third failure the job is marked as failed and logged',
      'Successful retries do not create duplicate export files',
    ),
    h('Out of scope'),
    ul('Retries for 4xx responses'),
    p('Background: https://caskcode.atlassian.net/wiki/spaces/ENG/pages/7/Export+retries'),
    code("retry(fn, { attempts: 3, backoff: 'exponential' })"),
  );

export const F02 = base({
  issueKey: 'TP-2',
  summary: 'Add retry with exponential backoff to the export worker',
  descriptionAdf: perfectDescription(),
});

// ---------- F03: summary only → 52 / human
export const F03 = base({ issueKey: 'TP-3', summary: 'Update copy on the settings page' });

// ---------- F04: acceptance criteria as Given/When/Then lines without a heading
export const F04 = base({
  issueKey: 'TP-4',
  summary: 'Show the sprint goal on the board',
  descriptionAdf: doc(p('Given an open sprint'), p('When the board loads'), p('Then the sprint goal is shown above the columns')),
});

// ---------- F05: acceptance criteria as a task list
export const F05 = base({
  issueKey: 'TP-5',
  summary: 'Archive old exports',
  descriptionAdf: doc(tasks('Exports older than 90 days are archived', 'Archived exports can be restored by an admin')),
});

// ---------- F06: vague criteria
export const F06 = base({
  issueKey: 'TP-6',
  summary: 'Improve report loading',
  descriptionAdf: doc(h('Acceptance criteria'), ul('The report loads fast', 'Error states are TBD')),
});

// ---------- F07: blocked by an unresolved issue (a resolved blocker does not count)
export const F07 = base({
  ...F02,
  issueKey: 'TP-17',
  issueLinks: [
    { id: '10002', typeName: 'Blocks', direction: 'inward', otherKey: 'TP-12', otherStatusCategory: 'indeterminate' },
    { id: '10001', typeName: 'Blocks', direction: 'inward', otherKey: 'TP-11', otherStatusCategory: 'done' },
    { id: '10003', typeName: 'Blocks', direction: 'outward', otherKey: 'TP-30', otherStatusCategory: 'new' },
  ],
});

// ---------- F08: three risk domains, otherwise ≥ 80 → band capped to hybrid
export const F08 = base({
  ...F02,
  issueKey: 'TP-8',
  components: ['Auth', 'Billing'],
  descriptionAdf: perfectDescription(p('The exported rows include personal data and must stay encrypted at rest.')),
});

// ---------- F09: parent with 3 children
export const F09 = base({ ...F02, issueKey: 'TP-9', childCount: 3 });

// ---------- F10: Polish headings, compared with the English equivalent
export const F10_PL = base({
  issueKey: 'TP-10',
  summary: 'Eksport raportu do CSV',
  descriptionAdf: doc(
    h('Kryteria akceptacji'),
    ul('Plik CSV zawiera wszystkie kolumny raportu', 'Nazwa pliku zawiera datę eksportu'),
    h('Poza zakresem'),
    ul('Eksport do XLSX'),
  ),
});
export const F10_EN = base({
  issueKey: 'TP-10',
  summary: 'Export the report to CSV',
  descriptionAdf: doc(
    h('Acceptance criteria'),
    ul('The CSV file has every report column', 'The file name has the export date'),
    h('Out of scope'),
    ul('Export to XLSX'),
  ),
});

// ---------- F11: 13 story points with max 5
export const F11 = base({ ...F02, issueKey: 'TP-11', storyPoints: 13 });

// ---------- F12: description over 50,000 characters
export const F12 = base({
  issueKey: 'TP-12',
  summary: 'Large description',
  descriptionAdf: doc(p('lorem ipsum '.repeat(5_000)), p('This paragraph is beyond the limit. TODO')),
});

// ---------- F13: custom weights 30/20/20/10/20 on the F01 inputs (see test)
export const F13 = F01;

// ---------- F14: unknown ADF nodes do not fail
export const F14 = base({
  issueKey: 'TP-14b',
  summary: 'Unknown nodes',
  descriptionAdf: doc(
    { type: 'mediaSingle', attrs: { layout: 'center' }, content: [{ type: 'media', attrs: { id: 'x', type: 'file' } }] },
    { type: 'extension', attrs: { extensionKey: 'x', extensionType: 'y' } },
    p('State: ', { type: 'status', attrs: { text: 'IN REVIEW', color: 'blue' } }),
    { type: 'someFutureNode', content: [p('Nested text survives')] } as AdfNode,
  ),
});
