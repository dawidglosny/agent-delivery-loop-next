// Task Poker UI: the session state from the server, kept fresh by polling, events and the timer.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { events, invoke, view as bridgeView } from '@forge/bridge';
import type { SessionView } from '../../../poker/domain/view';
import type { PokerEnvelope } from '../../../poker/resolvers';
import { AIFIT_SCORED_EVENT, isScoredFor } from '../../scoredEvent';

/**
 * Loads the session, runs actions (`call`) and refreshes in the background. A failed action keeps
 * the shown view and sets `notice`; `remaining` is the timer countdown in seconds, or null.
 */
export function usePokerSession() {
  const [res, setRes] = useState<PokerEnvelope<SessionView> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const offset = useRef(0);

  const last = useRef('');
  const lastNote = useRef<string | null | undefined>(undefined);
  /** Bumped by every action: a poll that started before an action never overwrites its result. */
  const actions = useRef(0);
  /** A view was shown: later errors become a notice instead of replacing the whole panel. */
  const shown = useRef(false);
  /** Background refresh: no busy state, and no re-render when nothing changed. True when it changed. */
  const poll = useCallback(async (): Promise<boolean> => {
    const startedAt = actions.current;
    try {
      const r = (await invoke('poker.getSession', { background: true })) as PokerEnvelope<SessionView>;
      if (!r.ok || actions.current !== startedAt) return false;
      // The server leaves the unchanging "why no score" note out of a poll: keep the last one.
      if (r.data.readinessNote === undefined && !r.data.readiness) {
        const prev = lastNote.current;
        if (prev !== undefined) r.data = { ...r.data, readinessNote: prev };
      }
      lastNote.current = r.data.readinessNote;
      const key = JSON.stringify({ ...r.data, serverTime: '' });
      if (key === last.current) return false;
      last.current = key;
      offset.current = Date.parse(r.data.serverTime) - Date.now();
      setRes(r);
      setNotice(null); // the view moved on: an earlier "session has changed" note no longer applies (QA L3)
      return true;
    } catch {
      return false; // keep the current view; the next poll retries
    }
  }, []);

  const call = useCallback(async (fn: string, payload?: Record<string, unknown>) => {
    actions.current += 1;
    setBusy(true);
    // Once a view is shown, a failed action keeps it (and the vote draft) and says what went wrong.
    const failWith = (r: PokerEnvelope<SessionView> & { ok: false }) => (shown.current ? setNotice(r.error.message) : setRes(r));
    try {
      const r = (await invoke(`poker.${fn}`, payload)) as PokerEnvelope<SessionView>;
      if (r.ok) {
        shown.current = true;
        offset.current = Date.parse(r.data.serverTime) - Date.now();
        last.current = JSON.stringify({ ...r.data, serverTime: '' });
        lastNote.current = r.data.readinessNote;
        setRes(r);
        setNotice(null);
      } else if (['INVALID_STATE', 'ROUND_MISMATCH', 'TIMER_EXPIRED', 'NO_VOTES', 'VALIDATION', 'PROPERTY_WRITE_FAILED', 'RATE_LIMITED'].includes(r.error.code)) {
        setNotice(r.error.message);
        if (r.error.code !== 'VALIDATION' && r.error.code !== 'PROPERTY_WRITE_FAILED') {
          const again = (await invoke('poker.getSession')) as PokerEnvelope<SessionView>;
          if (again.ok) {
            lastNote.current = again.data.readinessNote;
            last.current = JSON.stringify({ ...again.data, serverTime: '' });
            setRes(again);
            // The refresh is done: say so instead of leaving "Refreshing…" up (QA L3).
            if (r.error.message.endsWith('Refreshing…')) setNotice('Someone changed this session. You now see the latest state: try again if you still need to.');
          }
        }
      } else failWith(r);
    } catch {
      failWith({ ok: false, error: { code: 'INTERNAL', message: 'Something went wrong. Retry.' } });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void call('getSession');
  }, [call]);

  // KAN-14: when the AI-Fit panel stores a new score for this work item, re-read the view
  // in the background, so the score replaces the missing-score note without a page reload.
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void bridgeView
      .getContext()
      .then((c) => {
        const raw = (c.extension as { issue?: { id?: string | number } } | undefined)?.issue?.id;
        const issueId = raw === undefined || raw === null ? null : String(raw);
        if (!active || !issueId) return;
        return events
          .on(AIFIT_SCORED_EVENT, async (payload?: unknown) => {
            if (isScoredFor(payload, issueId)) await poll();
          })
          .then((sub) => {
            if (active) unsubscribe = () => sub.unsubscribe();
            else sub.unsubscribe();
          });
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [poll]);

  const view = res?.ok ? res.data : null;
  const s = view?.session ?? null;

  // Polling fallback (Task Poker §7.5). While a vote is open: every 5 s, slowing to 20 s while
  // nothing changes. Otherwise every 30 s, so a start, reopen or cancel by someone else shows up.
  useEffect(() => {
    const open = !!s && s.state !== 'DECIDED';
    let delay = open ? 5_000 : 30_000;
    let t: ReturnType<typeof setTimeout>;
    let active = true;
    const next = () => {
      t = setTimeout(async () => {
        const changed = await poll();
        if (!active) return;
        if (open) delay = changed ? 5_000 : Math.min(20_000, Math.round(delay * 1.5));
        next();
      }, delay);
    };
    next();
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [s?.state, poll]); // eslint-disable-line react-hooks/exhaustive-deps

  // Countdown (TP-FR-31/32): re-render every second, refetch at zero.
  const remaining = useMemo(() => {
    if (!s?.timerEndsAt || s.state !== 'VOTING') return null;
    return Math.max(0, Math.ceil((Date.parse(s.timerEndsAt) - (Date.now() + offset.current)) / 1000));
  }, [s?.timerEndsAt, s?.state, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (remaining === null) return;
    if (remaining === 0) {
      void poll();
      return;
    }
    const t = setTimeout(() => setTick((x) => x + 1), 1000);
    return () => clearTimeout(t);
  }, [remaining, poll]);

  return { res, view, s, busy, notice, call, remaining };
}
