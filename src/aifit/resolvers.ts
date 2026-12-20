import type Resolver from '@forge/resolver';
import { effectiveRubricVersion } from './engine/settings';
import type { Settings, StoredResult } from './engine/types';
import { appendToDescription, cleanTitle, criteriaToAdf, validateDesignUrl } from './actions';
import type { AdfNode } from './engine/types';
import { scoreForIssue } from './service';
import { JiraError } from '../infra/jira';
import { jira } from '../infra/jira';
import { hashAccount, loadSettings, takeRateLimit } from '../infra/store';

export type AifitErrorCode =
  | 'FORBIDDEN'
  | 'NOT_APPLICABLE'
  | 'VALIDATION'
  | 'RATE_LIMITED'
  | 'DESCRIPTION_CONFLICT'
  | 'LLM_UNAVAILABLE'
  | 'PROPERTY_WRITE_FAILED'
  | 'INTERNAL';

export type Envelope<T> = { ok: true; data: T } | { ok: false; error: { code: AifitErrorCode; message: string } };

/** What the issue panel renders. */
export type PanelView =
  | { state: 'notApplicable'; issueTypeName: string }
  | {
      state: 'scored';
      issueKey: string;
      result: StoredResult;
      canEdit: boolean;
      propertyWriteFailed: boolean;
      thresholds: Settings['thresholds'];
      rubricVersion: number;
      aiDraftEnabled: boolean;
      isEmpty: boolean;
      /** After an action: something the person should check (shown in the panel). */
      notice?: string;
    };

/** Shown when another description edit landed around the append: the criteria may be gone. */
export const OVERLAP_NOTICE =
  'Someone else changed the description while your criteria were saved. Reload the page and check the description: if your criteria are missing, add them again.';

const RESCORE_WINDOW_MS = 10_000;

type Ctx = { accountId?: string; extension?: { issue?: { id?: string | number; key?: string } } };

const issueIdOf = (context: Ctx): string | null => {
  const id = context.extension?.issue?.id;
  return id === undefined || id === null ? null : String(id);
};

export const fail = (code: AifitErrorCode, message: string): Envelope<never> => ({ ok: false, error: { code, message } });

export function toError(e: unknown): Envelope<never> {
  if (e instanceof JiraError && (e.status === 401 || e.status === 403 || e.status === 404)) {
    return fail('FORBIDDEN', "You don't have permission to do this.");
  }
  console.log(JSON.stringify({ fn: 'aifit', code: 'INTERNAL', status: (e as { status?: number })?.status, name: (e as Error)?.name }));
  return fail('INTERNAL', 'Something went wrong. Retry.');
}

/**
 * Edit permission, cached for 60 s per user and issue within a warm function instance, for display
 * only: an action that changes something (`fresh`) always asks Jira.
 */
const permCache = new Map<string, { at: number; canEdit: boolean }>();
async function canEdit(issueId: string, accountId: string | undefined, fresh = false): Promise<boolean> {
  const key = `${issueId}:${accountId ?? ''}`;
  const hit = fresh ? undefined : permCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.canEdit;
  const perms = await jira.myPermissions(issueId, ['EDIT_ISSUES']).catch(() => ({}) as Record<string, boolean>);
  const value = perms.EDIT_ISSUES === true;
  permCache.set(key, { at: Date.now(), canEdit: value });
  return value;
}

async function panelView(issueId: string, context: Ctx, force: boolean): Promise<Envelope<PanelView>> {
  const settings = await loadSettings();
  const out = await scoreForIssue(issueId, settings, { as: 'user', force });
  if (out.status === 'notApplicable') return { ok: true, data: { state: 'notApplicable', issueTypeName: out.issueTypeName } };
  return {
    ok: true,
    data: {
      state: 'scored',
      issueKey: out.issueKey,
      result: out.result,
      canEdit: await canEdit(issueId, context.accountId),
      propertyWriteFailed: out.propertyWriteFailed,
      thresholds: settings.thresholds,
      rubricVersion: effectiveRubricVersion(settings),
      aiDraftEnabled: settings.aiDraftEnabled,
      isEmpty: out.isEmpty,
    },
  };
}

async function requireEditor(issueId: string, ctx: Ctx): Promise<Envelope<never> | null> {
  return (await canEdit(issueId, ctx.accountId, true)) ? null : fail('FORBIDDEN', "You don't have permission to do this.");
}

export function registerAifitResolvers(resolver: Resolver) {
  /** AF-FR-20: append criteria to the description (asUser, additive only). */
  resolver.define('aifit.appendCriteria', async ({ payload, context }) => {
    const ctx = context as Ctx;
    const issueId = issueIdOf(ctx);
    if (!issueId) return fail('VALIDATION', 'Open this panel from a work item.');
    const text = (payload as { text?: unknown })?.text;
    if (typeof text !== 'string') return fail('VALIDATION', 'Write at least one criterion.');
    const parsed = criteriaToAdf(text);
    if (!parsed.ok) return fail('VALIDATION', parsed.message);
    try {
      const denied = await requireEditor(issueId, ctx);
      if (denied) return denied;
      // Re-read immediately before writing and append to that version (§9.2 rule 4).
      const current = await jira.getIssue<{ fields: { description?: AdfNode | null; updated?: string } }>(
        'user',
        issueId,
        ['description', 'updated'],
        [],
      );
      const next = appendToDescription(current.fields.description, parsed.nodes);
      // Jira has no conditional write for a description: check that nothing changed since the read,
      // so an edit made meanwhile is never overwritten. Nothing is written when it did.
      const before = current.fields.updated;
      const again = await jira.getIssue<{ fields: { updated?: string } }>('user', issueId, ['updated'], []);
      if (!before || again.fields.updated !== before) {
        console.log(JSON.stringify({ fn: 'aifit.appendCriteria', issueId, code: 'DESCRIPTION_CONFLICT' }));
        return fail('DESCRIPTION_CONFLICT', 'The work item changed while saving. Nothing was added: retry.');
      }
      try {
        await jira.setDescription('user', issueId, next);
      } catch (e) {
        if (e instanceof JiraError && e.status === 409) return fail('DESCRIPTION_CONFLICT', 'The description changed while saving. Retry.');
        throw e;
      }
      // The few milliseconds between the check and the write remain: if another description edit
      // landed around ours, say so rather than claim the criteria are safely there.
      const edits = await jira.descriptionEditsSince('user', issueId, before).catch(() => null);
      const overlap = edits !== null && edits.length > 1;
      console.log(JSON.stringify({ fn: 'aifit.appendCriteria', issueId, code: overlap ? 'OVERLAP' : 'OK' }));
      const out = await panelView(issueId, ctx, true);
      return overlap && out.ok && out.data.state === 'scored' ? { ok: true, data: { ...out.data, notice: OVERLAP_NOTICE } } : out;
    } catch (e) {
      return toError(e);
    }
  });

  /** AF-FR-22: link a design as a remote link (asUser). */
  resolver.define('aifit.linkDesign', async ({ payload, context }) => {
    const ctx = context as Ctx;
    const issueId = issueIdOf(ctx);
    if (!issueId) return fail('VALIDATION', 'Open this panel from a work item.');
    const settings = await loadSettings();
    const p = (payload ?? {}) as { url?: unknown; title?: unknown };
    const check = validateDesignUrl(p.url, settings.designDomains);
    if (!check.ok) return fail('VALIDATION', check.message);
    try {
      const denied = await requireEditor(issueId, ctx);
      if (denied) return denied;
      await jira.addRemoteLink('user', issueId, check.url, cleanTitle(p.title));
      console.log(JSON.stringify({ fn: 'aifit.linkDesign', issueId, code: 'OK' }));
      return await panelView(issueId, ctx, true);
    } catch (e) {
      return toError(e);
    }
  });

  resolver.define('aifit.getScore', async ({ context }) => {
    const issueId = issueIdOf(context as Ctx);
    if (!issueId) return fail('VALIDATION', 'Open this panel from a work item.');
    try {
      return await panelView(issueId, context as Ctx, false);
    } catch (e) {
      return toError(e);
    }
  });

  resolver.define('aifit.rescore', async ({ context }) => {
    const ctx = context as Ctx;
    const issueId = issueIdOf(ctx);
    if (!issueId) return fail('VALIDATION', 'Open this panel from a work item.');
    try {
      const allowed = await takeRateLimit(`af:rl:${issueId}:${hashAccount(ctx.accountId ?? 'anon')}`, RESCORE_WINDOW_MS);
      if (!allowed) return fail('RATE_LIMITED', 'Just re-scored. Try again in a few seconds.');
      return await panelView(issueId, ctx, true);
    } catch (e) {
      return toError(e);
    }
  });
}
