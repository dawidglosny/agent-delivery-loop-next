// Task Poker resolvers (Task Poker spec §7.3, with the reviewer from IA-FR-01..04).
import type Resolver from '@forge/resolver';
import { randomUUID } from 'node:crypto';
import {
  applyTimer,
  timerExpired,
  authorize,
  buildDecision,
  checkVote,
  currentVotes,
  markDecided,
  newSession,
  nextRound,
  reopen,
  restoreDecided,
  resolveRole,
  reveal,
  startTimer,
  withParticipant,
  type Action,
} from './domain/session';
import { DECISION_PROPERTY_KEY, toProperty } from './domain/property';
import { applyFocus, focusFor, segmentsOf } from './domain/segments';
import { toGuardReadiness, toLaneRef, type LaneRef } from './domain/lanes';
import type { LaneContext } from './domain/validation';
import type { Readiness } from '../shared/readiness';
import { DEFAULT_POKER_SETTINGS as SETTINGS, type ErrorCode, type Role, type Session, type Vote } from './domain/types';
import { validateNote, validateParams, validateParticipants } from './domain/validation';
import { classifyMissingScore, type MissingScore } from './domain/missing-score';
import { toSessionView, type ReadinessSummary, type SessionView } from './domain/view';
import { openBlockers } from '../board/domain';
import * as store from './store';
import { gateReadiness, getReadiness } from '../shared/readiness';
import { laneEvidence, type Evidence } from '../outcome/lanes';
import { projectOutcomeEntries } from '../outcome/service';
import { cachedFor, outcomesCacheKey } from '../outcome/cache';
import { fieldText } from '../aifit/inputs';
import { isApplicable } from '../aifit/engine';
import type { AdfNode } from '../aifit/engine/types';
import { jira, JiraError } from '../infra/jira';
import { loadSettings } from '../infra/store';

export type PokerEnvelope<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string; field?: string } };

type Ctx = {
  accountId?: string;
  extension?: { issue?: { id?: string | number; key?: string }; project?: { id?: string | number } };
};

const fail = (code: ErrorCode, message: string, field?: string): PokerEnvelope<never> => ({
  ok: false,
  error: { code, message, ...(field ? { field } : {}) },
});

const log = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

/**
 * Permission cache: 60 s per user and issue within a warm instance (spec §3.1). Reads only:
 * an action that changes something (`fresh`) always asks Jira, so a revoked permission stops it at once.
 */
const permCache = new Map<string, { at: number; canEdit: boolean; canAdmin: boolean; canBrowse: boolean }>();
async function permissions(issueId: string, accountId: string, fresh: boolean) {
  const key = `${issueId}:${accountId}`;
  const hit = fresh ? undefined : permCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit;
  const p = await jira.myPermissions(issueId, ['EDIT_ISSUES', 'ADMINISTER_PROJECTS', 'BROWSE_PROJECTS']);
  const value = { at: Date.now(), canEdit: !!p.EDIT_ISSUES, canAdmin: !!p.ADMINISTER_PROJECTS, canBrowse: !!p.BROWSE_PROJECTS };
  permCache.set(key, value);
  return value;
}

/**
 * Voters who can no longer edit the work item (TP-FR-62): their votes are left out at reveal.
 * Null when Jira cannot answer: the caller then does not reveal (fail closed).
 */
async function votersWithoutEdit(issueKey: string, votes: Vote[]): Promise<string[] | null> {
  const ids = [...new Set(votes.map((v) => v.voterId))];
  if (!issueKey) return null; // Jira finds the work item only by its key here
  try {
    const can = await Promise.all(ids.map((id) => jira.userCanEdit(issueKey, id)));
    return ids.filter((_, i) => !can[i]);
  } catch (e) {
    log({ fn: 'votersWithoutEdit', code: 'CHECK_FAILED', status: (e as { status?: number }).status });
    return null;
  }
}

/**
 * The executor: the work item's assignee, whose vote is binding (it can only lower autonomy).
 * Undefined when Jira cannot answer: the caller then does not reveal (fail closed).
 */
async function executorOf(issueId: string): Promise<string | null | undefined> {
  try {
    const r = await jira.getIssue<{ fields?: { assignee?: { accountId?: string } | null } }>('app', issueId, ['assignee'], []);
    return r?.fields?.assignee?.accountId ?? null;
  } catch (e) {
    log({ fn: 'executorOf', code: 'CHECK_FAILED', status: (e as { status?: number }).status });
    return undefined;
  }
}

/** Display names for the results tabs, cached for 10 minutes per instance. Never logged. */
const nameCache = new Map<string, { at: number; name: string | null }>();
async function namesOf(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const hit = nameCache.get(id);
      let name = hit && Date.now() - hit.at < 600_000 ? hit.name : undefined;
      if (name === undefined) {
        name = await Promise.resolve()
          .then(() => jira.displayName(id))
          .catch(() => null);
        nameCache.set(id, { at: Date.now(), name });
      }
      if (name) out[id] = name;
    }),
  );
  return out;
}

const CHECK_FAILED = () => fail('INTERNAL', "Couldn't check who can still edit this work item. Nothing was revealed: try again.");

type Loaded = {
  issueId: string;
  issueKey: string;
  projectId: string;
  accountId: string;
  role: Role;
  session: Session | null;
  votes: Vote[];
  now: string;
  /** The admin's lanes, read on every call (the server is the authority on them). */
  lanes: LaneRef[];
  /** Stored AI-Fit result read in this call; null when missing, unreadable or empty. */
  stored: Readiness;
  /** A stored result exists and says the work item has no description and no acceptance criteria. */
  storedEmpty: boolean;
  /** Work types AI-Fit scores (admin setting): a missing score on any other type is not "unscored". */
  enabledIssueTypes: string[];
  acFieldId?: string;
  storyPointsFieldId?: string;
};

const laneCtx = (l: Pick<Loaded, 'lanes' | 'stored'>): LaneContext => ({ lanes: l.lanes, readiness: toGuardReadiness(l.stored) });

/** Loads everything a resolver needs and applies the lazy timer (TP-FR-32). */
async function load(ctx: Ctx, fresh: boolean): Promise<Loaded | PokerEnvelope<never>> {
  const accountId = ctx.accountId;
  // Only the panel's own context names the work item: a payload never picks another one.
  const issueId = ctx.extension?.issue?.id;
  if (!accountId || issueId === undefined) return fail('VALIDATION', 'Open Task Poker from a work item.');
  const id = String(issueId);
  const perms = await permissions(id, accountId, fresh);
  if (!perms.canBrowse) return fail('FORBIDDEN', "You don't have permission to do this.");

  const now = new Date().toISOString();
  const [found, settings, stored] = await Promise.all([store.getSession(id), loadSettings(), storedReadiness(id)]);
  let session = found ?? null;
  const lanes = settings.lanes.map(toLaneRef);
  let votes: Vote[] = session ? currentVotes(session, await store.listVotes(session.id, session.round)) : [];
  if (session && timerExpired(session, now)) {
    // The timer reveals only once the voters' permissions are known; until then it waits.
    const left = votes.length ? await votersWithoutEdit(ctx.extension?.issue?.key ?? '', votes) : [];
    const executor = votes.length ? await executorOf(id) : null;
    const timed = left && executor !== undefined ? applyTimer(session, votes, SETTINGS, now, laneCtx({ lanes, stored }), left, executor) : session;
    if (timed !== session) {
      // Only when nobody changed the session since this read; otherwise show what is stored now.
      const saved = await store.replaceSession(timed, store.revOf(session));
      session = saved ?? (await store.getSession(id)) ?? null;
      // Re-read the votes either way: a reveal can leave some out (TP-FR-62).
      votes = session ? currentVotes(session, await store.listVotes(session.id, session.round)) : [];
    }
  }
  const role = resolveRole({ accountId, facilitatorId: session?.facilitatorId ?? null, canEdit: perms.canEdit, canAdmin: perms.canAdmin });
  return {
    issueId: id,
    issueKey: ctx.extension?.issue?.key ?? '',
    projectId: String(ctx.extension?.project?.id ?? ''),
    accountId,
    role,
    session,
    votes,
    now,
    lanes,
    stored: stored && !stored.isEmpty ? stored : null,
    storedEmpty: !!stored?.isEmpty,
    enabledIssueTypes: settings.enabledIssueTypes,
    acFieldId: settings.acFieldId,
    storyPointsFieldId: settings.storyPointsFieldId,
  };
}

const isError = (x: Loaded | PokerEnvelope<never>): x is PokerEnvelope<never> => 'ok' in x;

async function storedReadiness(issueId: string): Promise<Readiness> {
  const r = await getReadiness(issueId, 'stored', 'user').catch(() => null);
  // The raw stored result; an empty one is not a usable score, the caller sets it aside.
  return r;
}

/** Why there is no score. Reads the work item only when nothing is stored; any failure is "unknown". */
async function missingScore(l: Loaded): Promise<{ missing: MissingScore; issueType?: string }> {
  // A stored empty result wins over current content until AI-Fit rescores it; the edit trigger does that.
  if (l.storedEmpty) return { missing: 'empty' };
  const fields = ['description', 'issuetype', ...(l.acFieldId ? [l.acFieldId] : [])];
  const issue = await jira.getIssue<{ fields: Record<string, unknown> }>('user', l.issueId, fields, []).catch(() => null);
  if (!issue) return { missing: 'unknown' };
  const f = issue.fields ?? {};
  const issueType = (f.issuetype as { name?: string } | undefined)?.name;
  // Same check as the scorer (isApplicable): a type AI-Fit skips is never "not scored yet".
  if (issueType && !isApplicable(issueType, { enabledIssueTypes: l.enabledIssueTypes })) return { missing: 'notApplicable', issueType };
  return {
    missing: classifyMissingScore({
      descriptionAdf: (f.description as AdfNode | null | undefined) ?? null,
      acFieldValue: l.acFieldId ? fieldText(f[l.acFieldId]) : null,
    }),
  };
}

function readiness(r: Readiness): ReadinessSummary {
  if (!r) return null;
  const capDomains = r.criteria.flatMap((c) => c.domains ?? []);
  return {
    score: r.score,
    band: r.band,
    bandCapped: r.bandCapped,
    gapCount: r.gapCount,
    capDomains,
    paths: r.paths,
    isEmpty: r.isEmpty,
    blockers: openBlockers(r),
  };
}

async function view(l: Loaded, session: Session | null, votes?: Vote[], background = false): Promise<PokerEnvelope<SessionView>> {
  const v = votes ?? (session ? currentVotes(session, await store.listVotes(session.id, session.round)) : []);
  const role = resolveRole({
    accountId: l.accountId,
    facilitatorId: session?.facilitatorId ?? null,
    canEdit: l.role !== 'viewer',
    canAdmin: l.role === 'admin',
  });
  const names = session && session.state !== 'VOTING' && v.length ? await namesOf(v.map((x) => x.voterId)) : undefined;
  return {
    ok: true,
    data: toSessionView({
      session,
      votes: v,
      ...(names ? { names } : {}),
      accountId: l.accountId,
      role,
      issueKey: l.issueKey,
      readiness: readiness(l.stored),
      ...(l.stored ? {} : background ? { skipNote: true } : await missingScore(l)),
      lanes: l.lanes,
      now: l.now,
    }),
  };
}

function guard(l: Loaded, action: Action): PokerEnvelope<never> | null {
  const r = authorize(action, l.role, l.session?.state ?? null);
  return r.ok ? null : fail(r.error.code, r.error.message);
}

const CHANGED = () => fail('INVALID_STATE', 'This session has changed. Refreshing…');

/** Saves a change to the session this call read; null when another call changed it first. */
const save = (l: Loaded, next: Session) => store.replaceSession(next, store.revOf(l.session));

/** The session is still the one this call read (checked before a work item property is written). */
const stillCurrent = async (l: Loaded) => store.revOf(await store.getSession(l.issueId)) === store.revOf(l.session);

function roundGuard(l: Loaded, round: unknown): PokerEnvelope<never> | null {
  if (l.session && typeof round === 'number' && round !== l.session.round) return fail('ROUND_MISMATCH', 'This session has changed. Refreshing…');
  return null;
}

type Handler = (l: Loaded, payload: Record<string, unknown>) => Promise<PokerEnvelope<unknown>>;

/** Resolvers that only read: they may use cached permissions. Every other one checks them fresh. */
const READS = new Set(['getSession', 'laneEvidence']);

function define(resolver: Resolver, name: string, handler: Handler) {
  resolver.define(`poker.${name}`, async ({ payload, context }) => {
    const p = (payload ?? {}) as Record<string, unknown>;
    try {
      const l = await load(context as Ctx, !READS.has(name));
      if (isError(l)) return l;
      const out = await handler(l, p);
      log({ action: name, issueId: l.issueId, sessionId: l.session?.id, round: l.session?.round, code: out.ok ? 'OK' : out.error.code });
      return out;
    } catch (e) {
      const status = e instanceof JiraError ? e.status : undefined;
      log({ action: name, code: status === 429 ? 'RATE_LIMITED' : 'INTERNAL', status });
      if (status === 429) return fail('RATE_LIMITED', 'Too many requests. Retrying…');
      if (status === 403 || status === 404) return fail('FORBIDDEN', "You don't have permission to do this.");
      return fail('INTERNAL', 'Something went wrong. Retry.');
    }
  });
}

export type LaneEvidenceView = (Evidence & { available: true }) | { available: false; text: string };

/** The project to read outcomes from: the panel's project id, else the work item key's prefix. */
const projectOf = (l: Pick<Loaded, 'projectId' | 'issueKey'>) =>
  /^\d+$/.test(l.projectId) ? l.projectId : (/^([A-Z][A-Z0-9_]{0,9})-\d+$/.exec(l.issueKey)?.[1] ?? null);

export function registerPokerResolvers(resolver: Resolver) {
  // The 5 s background poll sends `background`: the "why no score" note is not re-read then (it does not change).
  define(resolver, 'getSession', async (l, p) => view(l, l.session, l.votes, p.background === true));

  /**
   * Lane track record from delivery outcomes: a hint for voters, never part of the
   * decision. One project search per user, cached for 5 minutes per user.
   */
  define(resolver, 'laneEvidence', async (l) => {
    const project = projectOf(l);
    const unavailable: PokerEnvelope<LaneEvidenceView> = { ok: true, data: { available: false, text: 'Track record unavailable.' } };
    if (!project || l.lanes.length === 0) return unavailable;
    try {
      const { entries, truncated } = await cachedFor(outcomesCacheKey(project, l.accountId), () => projectOutcomeEntries(project));
      const e = laneEvidence({ entries, lanes: l.lanes, band: l.stored?.band ?? null, readiness: toGuardReadiness(l.stored), truncated });
      return { ok: true, data: { available: true, ...e } };
    } catch (err) {
      log({ action: 'laneEvidence', code: 'SEARCH_FAILED', status: err instanceof JiraError ? err.status : undefined });
      return unavailable;
    }
  });

  define(resolver, 'startSession', async (l, p) => {
    const denied = guard(l, 'start');
    if (denied) return denied;
    if (l.session) return view(l, l.session, l.votes); // idempotent (TP-FR-03)
    const ids = validateParticipants(p.participantIds, SETTINGS);
    if (!ids.ok) return fail(ids.error.code, ids.error.message, ids.error.field);
    const created = await save(l, newSession({ id: randomUUID(), issueId: l.issueId, projectId: l.projectId, facilitatorId: l.accountId, participantIds: ids.value, now: l.now }));
    if (!created) return CHANGED(); // someone else started one a moment ago
    const s = created;
    return view({ ...l, role: l.role === 'admin' ? 'admin' : 'facilitator' }, s, []);
  });

  define(resolver, 'castVote', async (l, p) => {
    const denied = guard(l, 'vote');
    if (denied) return denied;
    const s = l.session!;
    const check = checkVote(s, typeof p.round === 'number' ? p.round : -1, l.now);
    if (!check.ok) return fail(check.error.code, check.error.message);
    // In a revote of the split segments, the settled ones keep the agreed value (TP redesign).
    const params = validateParams(applyFocus(p, s.focus), SETTINGS, laneCtx(l));
    if (!params.ok) return fail(params.error.code, params.error.message, params.error.field);
    // The vote counts only while the round is still open: a reveal or a new round since this read wins.
    let current = await store.getSession(l.issueId);
    if (!current || current.state !== 'VOTING' || current.round !== s.round) return CHANGED();
    await store.putVote(s.id, { voterId: l.accountId, ...params.value, round: s.round, updatedAt: l.now });
    // Joining rewrites the session: retry on a fresh read so a parallel change is kept, not overwritten.
    for (let attempt = 0; attempt < 3; attempt++) {
      const joined = withParticipant(current, l.accountId);
      if (joined === current) break;
      const saved = await store.replaceSession({ ...joined, updatedAt: l.now }, store.revOf(current));
      if (saved) {
        current = saved;
        break;
      }
      current = await store.getSession(l.issueId);
      if (!current || current.state !== 'VOTING' || current.round !== s.round) return CHANGED();
    }
    return view(l, current);
  });

  define(resolver, 'reveal', async (l, p) => {
    const denied = guard(l, 'reveal') ?? roundGuard(l, p.round);
    if (denied) return denied;
    if (l.session!.state === 'REVEALED') return view(l, l.session, l.votes); // idempotent (TP-FR-20)
    const left = l.votes.length ? await votersWithoutEdit(l.issueKey, l.votes) : [];
    if (!left) return CHECK_FAILED();
    const executor = await executorOf(l.issueId);
    if (executor === undefined) return CHECK_FAILED();
    const r = reveal(l.session!, l.votes, SETTINGS, l.now, laneCtx(l), left, executor);
    if (!r.ok) return fail(r.error.code, r.error.message);
    if (!(await save(l, r.value))) return CHANGED();
    return view(l, r.value, currentVotes(r.value, l.votes.map((v) => ({ ...v, round: r.value.round }))));
  });

  const newRound = (action: 'resetRound' | 'revote'): Handler => async (l, p) => {
    const denied = guard(l, action);
    if (denied) return denied;
    // "Revote the split segments": the server reads which ones from the revealed votes, not the client.
    let focus = null;
    if (action === 'revote' && p.segments === 'split') {
      const r = l.session!.result;
      focus = r ? focusFor(segmentsOf(l.votes, r, SETTINGS, l.lanes.length > 0), l.session!.round) : null;
      if (!focus) return fail('VALIDATION', 'No segment is split any more. Revote everything or accept the proposal.');
    }
    const s = nextRound(l.session!, l.now, focus);
    if (!(await save(l, s))) return CHANGED();
    await store.deleteVotes(s.id, l.session!.round).catch(() => undefined); // old votes are ignored anyway
    return view(l, s, []);
  };
  define(resolver, 'resetRound', newRound('resetRound'));
  define(resolver, 'revote', newRound('revote'));

  define(resolver, 'startTimer', async (l, p) => {
    const denied = guard(l, 'startTimer');
    if (denied) return denied;
    const r = startTimer(l.session!, typeof p.seconds === 'number' ? p.seconds : 0, l.now);
    if (!r.ok) return fail(r.error.code, r.error.message, r.error.field);
    if (!(await save(l, r.value))) return CHANGED();
    return view(l, r.value, l.votes);
  });

  define(resolver, 'finalize', async (l, p) => {
    const denied = guard(l, 'finalize') ?? roundGuard(l, p.round);
    if (denied) return denied;
    // Lanes and readiness come from this call's own reads, never from the client (fail closed).
    // The guard runs on a fresh AI-Fit result (re-scored if stale); the stored one only
    // explains a change since the vote. Human decisions skip the re-score.
    const fresh = p.option === 'human' ? l.stored : await gateReadiness(l.issueId, 'user');
    const params = validateParams(p, SETTINGS, { lanes: l.lanes, readiness: toGuardReadiness(fresh), seen: toGuardReadiness(l.stored) });
    if (!params.ok) return fail(params.error.code, params.error.message, params.error.field);
    const note = validateNote(p.note);
    if (!note.ok) return fail(note.error.code, note.error.message, note.error.field);
    const decision = buildDecision(l.session!, params.value, note.value, l.accountId, l.now);
    // Checked before the property is written: a revote or reset since this read is never finalized.
    if (!(await stillCurrent(l))) return CHANGED();
    try {
      // The property is written before the session becomes DECIDED (TP-FR-26).
      await jira.setProperty('app', l.issueId, DECISION_PROPERTY_KEY, toProperty(decision));
    } catch {
      return fail('PROPERTY_WRITE_FAILED', "Couldn't save the decision to the work item. Retry.");
    }
    const s = markDecided(l.session!, decision, l.now);
    if (!(await save(l, s))) return CHANGED();
    // A human estimate goes to the story points field too, when one is configured.
    if (decision.option === 'human' && typeof decision.storyPoints === 'number') {
      const fieldId = l.storyPointsFieldId;
      if (fieldId) {
        await jira
          .setFields('user', l.issueId, { [fieldId]: decision.storyPoints })
          .then(() => console.log(JSON.stringify({ fn: 'poker.finalize', code: 'STORY_POINTS_WRITTEN' })))
          .catch((e) => console.log(JSON.stringify({ fn: 'poker.finalize', code: 'STORY_POINTS_FAILED', status: e instanceof JiraError ? e.status : undefined })));
      }
    }
    return view(l, s, l.votes);
  });

  define(resolver, 'reopen', async (l) => {
    const denied = guard(l, 'reopen');
    if (denied) return denied;
    const s = reopen(l.session!, l.now);
    if (!(await stillCurrent(l))) return CHANGED();
    if (s.decision) {
      // Fail closed: while the property still says "decided", the brief, dispatch and runs keep
      // routing the old decision. So the session reopens only after the property is updated.
      try {
        await jira.setProperty('app', l.issueId, DECISION_PROPERTY_KEY, toProperty(s.decision, 'voting'));
      } catch (e) {
        log({ fn: 'reopen', code: 'PROPERTY_WRITE_FAILED', status: e instanceof JiraError ? e.status : undefined });
        return fail('PROPERTY_WRITE_FAILED', "Couldn't reopen: the decision on the work item could not be updated, so it still stands. Retry.");
      }
    }
    if (!(await save(l, s))) return CHANGED();
    return view(l, s, []);
  });

  define(resolver, 'cancel', async (l, p) => {
    const denied = guard(l, 'cancel');
    if (denied) return denied;
    const earlier = l.session?.decision ?? null;
    if (!(await stillCurrent(l))) return CHANGED();
    const failed = (code: string) => (e: unknown) => log({ fn: 'cancel', code, status: e instanceof JiraError ? e.status : undefined });
    if (p.clearDecision === true) {
      // Fail closed: the decision is cleared before the session goes, so a failed clear never
      // leaves a decision on the work item that the panel no longer shows. A missing one is fine.
      try {
        await jira.deleteProperty('app', l.issueId, DECISION_PROPERTY_KEY);
      } catch (e) {
        if (!(e instanceof JiraError && e.status === 404)) {
          failed('CLEAR_FAILED')(e);
          return fail('PROPERTY_WRITE_FAILED', "Couldn't clear the decision on the work item. Nothing was changed. Retry.");
        }
      }
    }
    // Cancelling a reopened session keeps the earlier decision: mark it decided again, and put the
    // session back to DECIDED so the panel shows the decision (and its brief) again.
    const restored = p.clearDecision !== true && earlier ? restoreDecided(l.session!, l.now) : null;
    if (p.clearDecision !== true && earlier) {
      try {
        await jira.setProperty('app', l.issueId, DECISION_PROPERTY_KEY, toProperty(earlier, 'decided'));
      } catch (e) {
        // The property still says "voting", which routes nothing: keep the session as it is.
        failed('RESTORE_FAILED')(e);
        return fail('PROPERTY_WRITE_FAILED', "Couldn't restore the earlier decision on the work item. Nothing was changed. Retry.");
      }
    }
    if (restored) {
      for (let round = restored.round + 1; round <= l.session!.round; round++) await store.deleteVotes(restored.id, round);
      const saved = await save(l, restored);
      if (!saved) return CHANGED();
      return view(l, saved);
    }
    await store.deleteSession(l.issueId);
    return view(l, null, []);
  });
}

/** TP-FR-60: remove the session and votes of a deleted issue. */
export const onIssueDeleted = (issueId: string) => store.deleteSession(issueId);
