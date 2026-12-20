// Agent brief resolvers for the Task Poker panel. Run as the user: Jira permissions apply.
import type Resolver from '@forge/resolver';
import { jira, JiraError } from '../infra/jira';
import { hashAccount, takeRateLimit } from '../infra/store';
import { briefComment, briefFor } from './service';
import { markDispatched } from '../dispatch/service';
import { readDispatch } from '../dispatch/domain';
import { loadTrusted } from '../ledger/service';
import { loadDecision } from '../run/service';

type Ctx = { accountId?: string; extension?: { issue?: { id?: string | number } } };

/** The hand-off already recorded for the current decision, if any: the buttons start from it. */
export type BriefDispatch = { via: string; at: string } | null;

export type BriefView = { available: true; title: string; text: string; dispatch: BriefDispatch } | { available: false; message: string };

/** The dispatch marker of the current decision; null when there is none or it can't be read. */
async function currentDispatch(issueId: string): Promise<BriefDispatch> {
  const [decision, raw] = await Promise.all([
    loadDecision(issueId),
    // The stored copy, not the property: a marker written outside the app does not count.
    loadTrusted('dispatch', issueId, 'user').catch(() => undefined),
  ]);
  const r = readDispatch(raw);
  if (!decision || !r.ok || !r.dispatch || r.dispatch.decidedAt !== decision.decidedAt) return null;
  return { via: r.dispatch.via, at: r.dispatch.at };
}

const fail = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

const issueIdOf = (ctx: Ctx) => {
  const id = ctx.extension?.issue?.id;
  return id === undefined || id === null ? null : String(id);
};

const errorOf = (fn: string, e: unknown, message: string) => {
  const status = e instanceof JiraError ? e.status : undefined;
  log({ fn, code: 'ERROR', status });
  return fail(status === 403 || status === 404 ? 'FORBIDDEN' : 'INTERNAL', message);
};

export function registerBriefResolvers(resolver: Resolver) {
  resolver.define('brief.get', async ({ context }) => {
    const id = issueIdOf(context as Ctx);
    if (!id) return fail('VALIDATION', 'Open the brief from a work item.');
    try {
      const b = await briefFor(id, 'user');
      log({ fn: 'brief.get', code: b.ok ? 'OK' : b.reason });
      const data: BriefView = b.ok
        ? { available: true, title: b.title, text: b.text, dispatch: await currentDispatch(id).catch(() => null) }
        : { available: false, message: b.message };
      return { ok: true as const, data };
    } catch (e) {
      return errorOf('brief.get', e, "Couldn't build the agent brief. Retry.");
    }
  });

  resolver.define('brief.post', async ({ context }) => {
    const ctx = context as Ctx;
    const id = issueIdOf(ctx);
    if (!id || !ctx.accountId) return fail('VALIDATION', 'Open the brief from a work item.');
    if (!(await takeRateLimit(`brief:rl:${id}:${hashAccount(ctx.accountId)}`, 10_000))) {
      return fail('RATE_LIMITED', 'The brief was just posted. Wait a moment.');
    }
    try {
      const b = await briefFor(id, 'user');
      if (!b.ok) return fail('VALIDATION', b.message);

      await jira.addComment('user', id, briefComment(b.title, b.text));
      // The comment is the hand-off: record it for the board. A failed marker never fails the post.
      // Only someone with Edit permission moves the work item on the board (commenting alone is not enough).
      const canEdit = await jira
        .myPermissions(id, ['EDIT_ISSUES'])
        .then((p) => !!p.EDIT_ISSUES)
        .catch(() => false);
      const marked = !canEdit
        ? false
        : await markDispatched(id, ctx.accountId, 'brief-comment').catch((e) => {
            log({ fn: 'brief.post', code: 'DISPATCH_FAILED', status: e instanceof JiraError ? e.status : undefined });
            return false;
          });
      log({ fn: 'brief.post', code: 'OK', dispatched: marked });
      return { ok: true as const, data: { posted: true, dispatched: marked } };
    } catch (e) {
      return errorOf('brief.post', e, "Couldn't add the brief as a comment. You may not have permission to comment.");
    }
  });

  /** "Mark as dispatched" after copying the brief into an agent. Same hand-off gate as the brief. */
  resolver.define('brief.markDispatched', async ({ context }) => {
    const ctx = context as Ctx;
    const id = issueIdOf(ctx);
    if (!id || !ctx.accountId) return fail('VALIDATION', 'Open the brief from a work item.');
    try {
      const perms = await jira.myPermissions(id, ['EDIT_ISSUES']);
      if (!perms.EDIT_ISSUES) return fail('FORBIDDEN', 'You need edit permission on this work item to mark it as dispatched.');
      const b = await briefFor(id, 'user');
      if (!b.ok) return fail('VALIDATION', b.message);
      if (!(await takeRateLimit(`dispatch:rl:${id}:${hashAccount(ctx.accountId)}`, 10_000))) {
        return fail('RATE_LIMITED', 'It was just marked. Wait a moment.');
      }
      const marked = await markDispatched(id, ctx.accountId, 'marked');
      log({ fn: 'brief.markDispatched', code: marked ? 'OK' : 'NO_DECISION' });
      return marked ? { ok: true as const, data: { dispatched: true } } : fail('VALIDATION', 'Finalize an agent or hybrid decision first.');
    } catch (e) {
      return errorOf('brief.markDispatched', e, "Couldn't mark it as dispatched. Retry.");
    }
  });
}
