// The Delegation board's introduction: whether the person hid it, and the demo work items it offers.
import type Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { createDemoItems, demoJql, PROJECT_KEY } from '../admin/demo-service';
import { jira, JiraError } from '../infra/jira';
import { canAdministerProject } from '../infra/permissions';
import { hashAccount, takeRateLimit } from '../infra/store';
import { readIntroState, type IntroState } from './domain';

type Ctx = { accountId?: string; extension?: { project?: { key?: string } } };

export type IntroView = {
  /** The person hid the introduction on the board (stored per person, for every project). */
  hidden: boolean;
  /** The person has opened the board with the introduction before (its steps then start collapsed). */
  seen: boolean;
  /** Project or Jira admin: may create demo work items here. */
  canCreateDemo: boolean;
  /** Demo work items in this project, open or done (at most 10 are counted). */
  demoCount: number;
  /** The search that lists them, for the "Show demo work items" link. */
  demoJql: string;
};

const DEMO_COUNT_LIMIT = 10;
const introKey = (accountId: string) => `adl:intro:${hashAccount(accountId)}`;

const fail = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
const log = (e: Record<string, unknown>) => console.log(JSON.stringify(e));

function keyOf(ctx: Ctx): string | null {
  const k = ctx.extension?.project?.key;
  return typeof k === 'string' && PROJECT_KEY.test(k) ? k : null;
}

export function registerIntroResolvers(resolver: Resolver) {
  resolver.define('project.intro', async ({ context }) => {
    const ctx = context as Ctx;
    const key = keyOf(ctx);
    if (!key || !ctx.accountId) return fail('VALIDATION', 'Open this page from a project.');
    const jql = demoJql(key);
    // Each part degrades on its own: the intro still shows when a check fails, without the demo button.
    const [stored, canCreateDemo, demoIds] = await Promise.all([
      kvs.get<IntroState>(introKey(ctx.accountId)).catch(() => null),
      canAdministerProject(key),
      jira.searchIds('user', jql, DEMO_COUNT_LIMIT).catch(() => []),
    ]);
    const data: IntroView = { ...readIntroState(stored), canCreateDemo, demoCount: demoIds.length, demoJql: jql };
    return { ok: true as const, data };
  });

  resolver.define('project.setIntroHidden', async ({ payload, context }) => {
    const ctx = context as Ctx;
    if (!ctx.accountId) return fail('VALIDATION', 'Open this page from a project.');
    const hidden = (payload as { hidden?: unknown } | undefined)?.hidden === true;
    try {
      // Hiding or showing it again means the person has seen it.
      await kvs.set(introKey(ctx.accountId), { hidden, seen: true } satisfies IntroState);
      return { ok: true as const, data: { hidden } };
    } catch {
      return fail('INTERNAL', "Couldn't save that. Retry.");
    }
  });

  resolver.define('project.markIntroSeen', async ({ context }) => {
    const ctx = context as Ctx;
    if (!ctx.accountId) return fail('VALIDATION', 'Open this page from a project.');
    try {
      const key = introKey(ctx.accountId);
      const current = readIntroState(await kvs.get<IntroState>(key));
      if (!current.seen) await kvs.set(key, { ...current, seen: true } satisfies IntroState);
      return { ok: true as const, data: { seen: true } };
    } catch {
      return fail('INTERNAL', "Couldn't save that. Retry.");
    }
  });

  resolver.define('project.createDemo', async ({ context }) => {
    const ctx = context as Ctx;
    const key = keyOf(ctx);
    if (!key || !ctx.accountId) return fail('VALIDATION', 'Open this page from a project.');
    if (!(await canAdministerProject(key))) return fail('FORBIDDEN', 'Only project admins can create demo work items.');
    if (!(await takeRateLimit(`adl:demo:${key}:${hashAccount(ctx.accountId)}`, 60_000))) {
      return fail('RATE_LIMITED', 'Demo work items were just created. Wait a minute.');
    }
    try {
      const r = await createDemoItems(key);
      if (!r.ok) return fail('VALIDATION', 'This project has no Story, Task or Bug work item type.');
      log({ fn: 'project.createDemo', code: 'OK', count: r.keys.length });
      return { ok: true as const, data: { keys: r.keys } };
    } catch (e) {
      log({ fn: 'project.createDemo', code: 'ERROR', status: e instanceof JiraError ? e.status : undefined });
      return fail('INTERNAL', "Couldn't confirm the demo work items. Refresh the board before retrying: some may have been created.");
    }
  });
}
