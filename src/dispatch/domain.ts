// Dispatch marker: the work was handed to an agent (the brief added as a comment, or marked by a
// person after copying it). Pure: no Forge imports. One marker per work item, keyed to the decision.
export const DISPATCH_PROPERTY_KEY = 'next.adl.dispatch';
export const DISPATCH_SCHEMA_VERSION = 1;

/** How the work was dispatched. A later bridge may write other values; readers show them as "other". */
export type DispatchVia = 'brief-comment' | 'marked';

/** Public contract `next.adl.dispatch`. */
export type Dispatch = {
  schemaVersion: 1;
  /** The decision this hand-off belongs to; a re-decide makes the marker stale. */
  decidedAt: string;
  lane: string | null;
  at: string;
  by: string;
  via: string;
};

export function toDispatch(p: { decidedAt: string; lane?: string | null; at: string; by: string; via: DispatchVia }): Dispatch {
  return { schemaVersion: 1, decidedAt: p.decidedAt, lane: p.lane ?? null, at: p.at, by: p.by, via: p.via };
}

export type ReadDispatch = { ok: true; dispatch: Dispatch | null } | { ok: false };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Missing → no marker. Garbled or newer data → not ok (the board fails closed). */
export function readDispatch(raw: unknown): ReadDispatch {
  if (raw === undefined || raw === null) return { ok: true, dispatch: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false };
  const o = raw as Record<string, unknown>;
  if (typeof o.schemaVersion === 'number' && o.schemaVersion > DISPATCH_SCHEMA_VERSION) return { ok: false };
  if (!str(o.decidedAt) || !str(o.at)) return { ok: false };
  return {
    ok: true,
    dispatch: { schemaVersion: 1, decidedAt: str(o.decidedAt), lane: str(o.lane) || null, at: str(o.at), by: str(o.by), via: str(o.via) || 'other' },
  };
}

export const viaText = (via: string) => (via === 'brief-comment' ? 'brief added as a comment' : via === 'marked' ? 'marked as dispatched' : 'dispatched');
