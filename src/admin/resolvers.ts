// Admin page resolvers: Agent Delivery Loop settings (spec §8) and demo work items (IA-FR-23).
import { adoptLedger } from '../ledger/service';
import type Resolver from '@forge/resolver';
import { coerceLane } from '../aifit/engine/lanes';
import { nextSettings, validateSettings } from '../aifit/engine/settings';
import type { CriterionId, Settings } from '../aifit/engine/types';
import { enqueue } from '../aifit/jobs';
import { jira, JiraError } from '../infra/jira';
import { loadSettings, saveSettings, takeRateLimit, hashAccount } from '../infra/store';
import { DEMO_ITEMS, pickType } from './demo';

type Ctx = { accountId?: string };
const fail = (code: string, message: string, field?: string) => ({ ok: false as const, error: { code, message, ...(field ? { field } : {}) } });
const log = (e: Record<string, unknown>) => console.log(JSON.stringify(e));

export type FieldOption = { id: string; name: string };
export type AdminView = {
  settings: Settings;
  numberFields: FieldOption[];
  textFields: FieldOption[];
  projects: { key: string; name: string }[];
};

/** The editable part of the settings; everything else is kept from the stored copy. */
export type SettingsDraft = Pick<
  Settings,
  'thresholds' | 'weights' | 'enabledIssueTypes' | 'storyPointsFieldId' | 'maxStoryPoints' | 'acFieldId' | 'designDomains' | 'lanes'
>;

export function applyDraft(current: Settings, d: Partial<SettingsDraft>): Settings {
  const ids: CriterionId[] = ['C1', 'C2', 'C3', 'C4', 'C5'];
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const list = (v: unknown, fallback: string[]) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean) : fallback;
  const optId = (v: unknown, fallback?: string) => (v === null || v === '' ? undefined : typeof v === 'string' ? v : fallback);
  const draft: Settings = {
    ...current,
    thresholds: {
      agent: num(d.thresholds?.agent, current.thresholds.agent),
      hybrid: num(d.thresholds?.hybrid, current.thresholds.hybrid),
    },
    weights: Object.fromEntries(ids.map((id) => [id, num(d.weights?.[id], current.weights[id])])) as Settings['weights'],
    enabledIssueTypes: list(d.enabledIssueTypes, current.enabledIssueTypes),
    maxStoryPoints: num(d.maxStoryPoints, current.maxStoryPoints),
    designDomains: list(d.designDomains, current.designDomains).map((x) => x.toLowerCase()),
    // Not capped here: validation reports too many lanes instead of dropping them silently.
    lanes: Array.isArray(d.lanes) ? d.lanes.map(coerceLane) : current.lanes,
  };
  const sp = optId(d.storyPointsFieldId, current.storyPointsFieldId);
  const ac = optId(d.acFieldId, current.acFieldId);
  delete draft.storyPointsFieldId;
  delete draft.acFieldId;
  return { ...draft, ...(sp ? { storyPointsFieldId: sp } : {}), ...(ac ? { acFieldId: ac } : {}) };
}

async function requireAdmin(): Promise<boolean> {
  return jira.hasGlobalPermission('ADMINISTER');
}

async function view(): Promise<AdminView> {
  const [settings, fields, projects] = await Promise.all([loadSettings(), jira.listFields(), jira.listProjects()]);
  const opt = (f: { id: string; name: string }) => ({ id: f.id, name: f.name });
  return {
    settings,
    numberFields: fields.filter((f) => f.custom && f.schema?.type === 'number').map(opt).sort((a, b) => a.name.localeCompare(b.name)),
    textFields: fields
      .filter((f) => f.custom && f.schema?.type === 'string' && /textarea|textfield/.test(f.schema?.custom ?? ''))
      .map(opt)
      .sort((a, b) => a.name.localeCompare(b.name)),
    projects: projects.map((p) => ({ key: p.key, name: p.name })),
  };
}

const guarded =
  <P>(name: string, fn: (payload: P, ctx: Ctx) => Promise<unknown>) =>
  async ({ payload, context }: { payload: unknown; context: unknown }) => {
    try {
      if (!(await requireAdmin())) return fail('FORBIDDEN', 'Only Jira admins can change these settings.');
      return await fn((payload ?? {}) as P, (context ?? {}) as Ctx);
    } catch (e) {
      const status = e instanceof JiraError ? e.status : undefined;
      log({ fn: name, code: 'ERROR', status });
      return fail('INTERNAL', 'Something went wrong. Retry.');
    }
  };

export function registerAdminResolvers(resolver: Resolver) {
  // One-time, explicit: a Jira admin trusts the runs and verdicts stored in properties today.
  resolver.define(
    'admin.adoptLedger',
    guarded('admin.adoptLedger', async (_p, ctx) => {
      if (!(await takeRateLimit(`adl:adopt:${hashAccount(ctx.accountId ?? '')}`, 30_000))) {
        return fail('RATE_LIMITED', 'Adoption just ran. Wait a moment.');
      }
      return { ok: true as const, data: await adoptLedger() };
    }),
  );

  resolver.define(
    'admin.get',
    guarded('admin.get', async () => ({ ok: true as const, data: await view() })),
  );

  resolver.define(
    'admin.save',
    guarded<{ draft?: Partial<SettingsDraft> }>('admin.save', async (p) => {
      const current = await loadSettings();
      const draft = applyDraft(current, p.draft ?? {});
      const errors = validateSettings(draft);
      if (errors.length) return fail('VALIDATION', errors[0]!.message, errors[0]!.field);
      const next = nextSettings(current, draft);
      await saveSettings(next);
      log({ fn: 'admin.save', code: 'OK', rubricVersion: next.rubricVersion });
      return { ok: true as const, data: { ...(await view()), bumped: next.rubricVersion !== current.rubricVersion } };
    }),
  );

  resolver.define(
    'admin.createDemo',
    guarded<{ projectKey?: unknown }>('admin.createDemo', async (p, ctx) => {
      const key = typeof p.projectKey === 'string' ? p.projectKey : '';
      if (!/^[A-Z][A-Z0-9_]{0,9}$/.test(key)) return fail('VALIDATION', 'Pick a project.', 'projectKey');
      if (!(await takeRateLimit(`adl:demo:${key}:${hashAccount(ctx.accountId ?? '')}`, 60_000))) {
        return fail('RATE_LIMITED', 'Demo work items were just created. Wait a minute.');
      }
      const types = (await jira.projectIssueTypes(key)).filter((t) => !t.subtask).map((t) => t.name);
      const created = new Map<string, { id: string; key: string }>();
      for (const item of DEMO_ITEMS) {
        const type = pickType(item.type, types);
        if (!type) return fail('VALIDATION', 'This project has no Story, Task or Bug work item type.', 'projectKey');
        const issue = await jira.createIssue('user', {
          project: { key },
          issuetype: { name: type },
          summary: item.summary,
          description: item.description,
          labels: item.labels,
        });
        created.set(item.ref, issue);
        if (item.designUrl) await jira.addRemoteLink('user', issue.id, item.designUrl, 'Design');
      }
      for (const item of DEMO_ITEMS) {
        for (const ref of item.blockedBy ?? []) {
          const blocker = created.get(ref);
          const blocked = created.get(item.ref);
          // POST /issueLink: the inwardIssue takes the outward description ("blocks").
          if (blocker && blocked) await jira.createIssueLink('user', 'Blocks', blocker.key, blocked.key).catch(() => undefined);
        }
      }
      // Score them now so the board and JQL show results right away.
      await enqueue([...created.values()].map((i) => ({ kind: 'rescore' as const, issueId: i.id })));
      log({ fn: 'admin.createDemo', code: 'OK', count: created.size });
      return { ok: true as const, data: { keys: [...created.values()].map((i) => i.key) } };
    }),
  );
}
