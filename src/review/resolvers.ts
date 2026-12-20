// Review sign-off for the Agent run section. A person with Edit permission, other than the run's
// recorder, records a verdict. Nothing moves the work item, merges or opens the pull request.
import type Resolver from '@forge/resolver';
import { randomUUID } from 'node:crypto';
import { jira, JiraError } from '../infra/jira';
import { hashAccount, takeRateLimit } from '../infra/store';
import { buildView } from '../run/resolvers';
import { loadDecision, loadRuns } from '../run/service';
import { validateReview } from './domain';
import { loadReviews, saveReview } from './service';
import { UNVERIFIED_TEXT } from '../ledger/domain';
import { canEditIssue } from '../infra/permissions';

type Ctx = { accountId?: string; extension?: { issue?: { id?: string | number } } };

const fail = (code: string, message: string, field?: string) => ({ ok: false as const, error: { code, message, ...(field ? { field } : {}) } });
const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));
const UNAVAILABLE = 'Review history unavailable. Reviewing is off so stored verdicts are not overwritten.';

export function registerReviewResolvers(resolver: Resolver) {
  resolver.define('review.record', async ({ payload, context }) => {
    const ctx = context as Ctx;
    const raw = ctx.extension?.issue?.id;
    const id = raw === undefined || raw === null ? null : String(raw);
    if (!id || !ctx.accountId) return fail('VALIDATION', 'Open the review from a work item.');
    try {
      const [edit, decision, runs] = await Promise.all([canEditIssue(id), loadDecision(id), loadRuns(id)]);
      if (!runs.ok) return fail('UNREADABLE', runs.unverified ? UNVERIFIED_TEXT : 'Run history unavailable. Reviewing is off.');
      const v = validateReview(payload, {
        decision,
        runs: runs.runs,
        accountId: ctx.accountId,
        canEdit: edit,
        id: randomUUID(),
        now: new Date().toISOString(),
      });
      if (!v.ok) {
        log({ fn: 'review.record', code: v.error.code, field: v.error.field });
        return fail(v.error.code, v.error.message, v.error.field);
      }
      if (!(await takeRateLimit(`review:rl:${id}:${hashAccount(ctx.accountId)}`, 10_000))) {
        return fail('RATE_LIMITED', 'A verdict was just recorded. Wait a moment.');
      }
      const saved = await saveReview(id, v.value);
      if (!saved) {
        log({ fn: 'review.record', code: 'UNREADABLE' });
        const stored = await loadReviews(id, 'app').catch(() => null);
        return fail('UNREADABLE', stored && !stored.ok && stored.unverified ? UNVERIFIED_TEXT : UNAVAILABLE);
      }
      log({ fn: 'review.record', code: 'OK', verdict: v.value.verdict, count: saved.reviews.length });
      return { ok: true as const, data: await buildView(id, ctx.accountId) };
    } catch (e) {
      const status = e instanceof JiraError ? e.status : undefined;
      log({ fn: 'review.record', code: 'ERROR', status });
      if (status === 403 || status === 404) return fail('FORBIDDEN', 'You need edit permission on this work item to review.');
      return fail('INTERNAL', "Couldn't save the verdict. Earlier verdicts are unchanged. Retry.");
    }
  });
}
