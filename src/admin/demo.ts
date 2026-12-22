// Demo work items for the video and for judges (spec delta IA-FR-23). Pure data.
import type { AdfNode } from '../aifit/engine/types';

const t = (text: string): AdfNode => ({ type: 'text', text });
const p = (...texts: string[]): AdfNode => ({ type: 'paragraph', content: texts.map(t) });
const h = (text: string): AdfNode => ({ type: 'heading', attrs: { level: 3 }, content: [t(text)] });
const ul = (...items: string[]): AdfNode => ({
  type: 'bulletList',
  content: items.map((i) => ({ type: 'listItem', content: [p(i)] })),
});
const linkP = (label: string, href: string): AdfNode => ({
  type: 'paragraph',
  content: [t(label), { type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }],
});
const doc = (...content: AdfNode[]): AdfNode => ({ type: 'doc', version: 1, content } as AdfNode);

export type DemoItem = {
  ref: string;
  /** Preferred issue type, with fallbacks resolved against the project. */
  type: 'Story' | 'Bug' | 'Task';
  summary: string;
  description: AdfNode;
  labels: string[];
  designUrl?: string;
  /** Refs of demo items this one is blocked by. */
  blockedBy?: string[];
  /** The band the engine should give it, checked by the unit tests. */
  expect: 'agent' | 'hybrid' | 'human';
  /** True when the risk cap should lower the band. */
  expectCapped?: boolean;
};

/** Every demo work item carries it, so they are easy to find and to remove. */
export const DEMO_LABEL = 'demo-adl';

const SPEC = 'https://developer.atlassian.com/platform/forge/';

export const DEMO_ITEMS: DemoItem[] = [
  {
    ref: 'retry',
    type: 'Task',
    summary: 'Retry the nightly export when the storage API returns 503',
    labels: [DEMO_LABEL],
    expect: 'agent',
    description: doc(
      p(
        'The nightly export worker fails when the storage API returns a 503. Add retries with exponential backoff so a short ' +
          'outage does not fail the whole export run. The worker lives in services/export/worker.ts and uses the shared HTTP client.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'A 503 response is retried up to 3 times with exponential backoff',
        'After the third failure the job is marked as failed and logged',
        'Other 5xx responses are not retried',
      ),
      h('Out of scope'),
      ul('Changing the export schedule'),
    ),
  },
  {
    ref: 'signup',
    type: 'Story',
    summary: 'Create user registration form',
    labels: [DEMO_LABEL],
    expect: 'hybrid',
    description: doc(
      p(
        'Build the sign-up form with email and password, including field validation. Reuse the form components from the design ' +
          'system so the page matches the rest of the app. The form posts to the existing accounts endpoint in api/accounts.ts.',
      ),
      p('Validation: the email must be unique and the password needs at least twelve characters.'),
      linkP('Reference: ', SPEC),
      p('Out of scope: social login and password reset.'),
    ),
  },
  {
    ref: 'payments',
    type: 'Story',
    summary: 'Migrate card payments and stored tokens to the new payment provider',
    labels: [DEMO_LABEL],
    expect: 'hybrid',
    expectCapped: true,
    description: doc(
      p(
        'Move card payments, saved payment tokens and refunds to the new provider. This touches checkout, the billing database ' +
          'migration and the authentication of webhook calls. Customer data must stay encrypted during the migration in billing/migrate.ts.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'Given a saved card, when the customer pays, then the charge goes through the new provider',
        'Given a refund request, when support issues it, then the new provider processes it',
      ),
      h('Out of scope'),
      ul('Changing prices'),
    ),
  },
  {
    ref: 'perf',
    type: 'Task',
    summary: 'Improve dashboard performance',
    labels: [DEMO_LABEL],
    expect: 'human',
    description: doc(p('The dashboard feels slow. Make it faster. Not sure which part is slow yet, maybe the charts?')),
  },
  {
    ref: 'csv',
    type: 'Story',
    summary: 'Export the usage report as CSV',
    labels: [DEMO_LABEL],
    blockedBy: ['retry'],
    expect: 'agent',
    description: doc(
      p(
        'Add a Download CSV option to the usage report. The file has one row per day with the columns date, active users and ' +
          'exports. The report service is reports/usage.ts.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'Given the usage report, when the user clicks Download CSV, then a file with one row per day downloads',
        'The header row is date, active users, exports',
      ),
      h('Out of scope'),
      ul('Excel export'),
    ),
  },
  {
    ref: 'typo',
    type: 'Bug',
    summary: 'Fix the wrong currency symbol on the pricing page footer',
    labels: [DEMO_LABEL],
    expect: 'agent',
    description: doc(
      p(
        'The pricing page footer shows the dollar sign for customers in the euro zone. The footer reads the currency from ' +
          'web/pricing/footer.tsx but ignores the locale passed by the page, so it always renders USD.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul('Given a euro zone locale, when the pricing page loads, then the footer shows €', 'Other locales keep their current symbol'),
      h('Out of scope'),
      ul('Translating the footer text'),
    ),
  },
  {
    ref: 'webhook',
    type: 'Task',
    summary: 'Retry failed webhook deliveries with exponential backoff',
    labels: [DEMO_LABEL],
    expect: 'agent',
    description: doc(
      p(
        'Webhook deliveries fail for good when the receiving endpoint returns a 503 or times out once. Add retries with exponential ' +
          'backoff so a short outage at the receiver does not drop events. The sender lives in services/webhooks/sender.ts and uses the shared HTTP client.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'A 503 or a timeout is retried up to 5 times with exponential backoff starting at 1 second',
        'After the last failure the delivery is marked as failed and logged with the event id',
        '4xx responses are not retried',
      ),
      h('Out of scope'),
      ul('Changing the webhook payload format'),
    ),
  },
  {
    ref: 'meter',
    type: 'Story',
    summary: 'Add a password strength meter to the sign-up form',
    labels: [DEMO_LABEL],
    expect: 'hybrid',
    description: doc(
      p(
        'Show a password strength meter under the password field of the sign-up form, so people pick a stronger password before ' +
          'they submit. Reuse the meter component from the design system so it matches the rest of the app. The form lives in web/signup/SignupForm.tsx.',
      ),
      p('Strength levels: weak, fair, strong, based on length and character variety.'),
      linkP('Reference: ', SPEC),
      p('Out of scope: server-side password policy changes.'),
    ),
  },
  {
    ref: 'docs',
    type: 'Task',
    summary: 'Document the export API rate limits in the developer guide',
    labels: [DEMO_LABEL],
    expect: 'agent',
    description: doc(
      p(
        'The developer guide does not say how many export requests a client may send. Add a Rate limits section to ' +
          'docs/developer-guide/export.md with the per-minute limit, the 429 response and the Retry-After header.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'The guide has a Rate limits section with the limit of 60 requests per minute',
        'It shows an example 429 response with the Retry-After header',
        'The section links from the guide table of contents',
      ),
      h('Out of scope'),
      ul('Changing the limits themselves'),
    ),
  },
  {
    ref: 'tests',
    type: 'Task',
    summary: 'Add unit tests for invoice total rounding',
    labels: [DEMO_LABEL],
    expect: 'agent',
    description: doc(
      p(
        'Invoice totals are rounded by the billing totals module, but no test covers half-cent cases, so a refactor could change ' +
          'totals silently. Add unit tests in test/billing/totals.test.ts; the module itself does not change.',
      ),
      linkP('Reference: ', SPEC),
      h('Acceptance criteria'),
      ul(
        'Half-cent amounts round half to even, with at least 5 cases',
        'Totals in three currencies with different minor units are covered',
        'The tests run in the existing unit test job',
      ),
      h('Out of scope'),
      ul('Changing the rounding rule'),
    ),
  },
];

/** Pick the issue type for a demo item from what the project offers. */
export function pickType(wanted: DemoItem['type'], available: string[]): string | null {
  const order: Record<DemoItem['type'], string[]> = {
    Story: ['Story', 'Task'],
    Task: ['Task', 'Story'],
    Bug: ['Bug', 'Task', 'Story'],
  };
  return order[wanted].find((n) => available.includes(n)) ?? null;
}
