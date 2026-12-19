// Lane-vs-task fit (ROADMAP "Later: Lane-vs-task fit"). Pure, no Forge imports.
// A warning only: it never blocks a decision, never changes routing, and "unknown" is never shown as "fits".
import { pathKind, type PathHint, type PathKind } from '../../aifit/engine/paths';
import type { LaneKind } from '../../aifit/engine/types';

/** Which path classes each lane kind accepts. `any` checks nothing. */
const ACCEPTS: Record<Exclude<LaneKind, 'any'>, PathKind[]> = {
  tests: ['test'],
  docs: ['docs'],
  ui: ['ui', 'test'],
};
const ONLY: Record<Exclude<LaneKind, 'any'>, string> = {
  tests: 'it only changes test files',
  docs: 'it only changes documentation',
  ui: 'it only changes UI files and their tests',
};
const SHOWN = 3;

type FitLane = { name: string; kind?: LaneKind } | null | undefined;
/** What the fit check reads from AI-Fit: `paths` is missing on results saved before the check existed. */
export type FitReadiness = { paths?: PathHint[]; isEmpty?: boolean } | null | undefined;

export type LaneFit =
  | { status: 'na' }
  | { status: 'unknown' | 'fits' | 'mismatch'; reason: string; outside: string[] };

const list = (paths: string[]) => paths.slice(0, SHOWN).join(', ') + (paths.length > SHOWN ? ` and ${paths.length - SHOWN} more` : '');

/** Does the work item, by the files it names, fit the lane? */
export function laneFit(lane: FitLane, readiness: FitReadiness): LaneFit {
  if (!lane || !lane.kind || lane.kind === 'any') return { status: 'na' };
  const name = `the ${lane.name} lane`;
  if (!readiness || readiness.paths === undefined) {
    return { status: 'unknown', reason: `Fit with ${name} not checked yet: AI-Fit hasn't read which files this work item names.`, outside: [] };
  }
  if (readiness.isEmpty || readiness.paths.length === 0) {
    return { status: 'unknown', reason: `Fit with ${name} unknown: this work item names no files.`, outside: [] };
  }
  const accepts = ACCEPTS[lane.kind];
  const outside = readiness.paths.filter((p) => !accepts.includes(p.kind)).map((p) => p.path);
  if (outside.length === 0) {
    const n = readiness.paths.length;
    return { status: 'fits', reason: n === 1 ? `The file named in the description fits ${name}.` : `The ${n} files named in the description fit ${name}.`, outside: [] };
  }
  return { status: 'mismatch', reason: `May not fit ${name}: ${ONLY[lane.kind]}, and this work item names ${list(outside)}.`, outside };
}

/** The brief's note, for a mismatch only. */
export function fitBriefNote(fit: LaneFit): string | null {
  return fit.status === 'mismatch'
    ? `This work item names files outside the lane's scope (${list(fit.outside)}). If they must change, stop and ask.`
    : null;
}

/**
 * A recorded run's files against the lane: the files outside it, or null when the lane checks nothing,
 * the run lists no files or every file fits. A relay result lists the whole working tree, and the text says so.
 */
export function runFit(lane: FitLane, files: string[], fromRelay = false): { outside: string[]; text: string } | null {
  if (!lane || !lane.kind || lane.kind === 'any' || files.length === 0) return null;
  const accepts = ACCEPTS[lane.kind];
  const outside = files.filter((f) => !accepts.includes(pathKind(f)));
  if (outside.length === 0) return null;
  const n = outside.length;
  const tail = fromRelay ? ' (the relay lists the whole working tree)' : '';
  return { outside, text: `${n} ${n === 1 ? 'file' : 'files'} outside the ${lane.name} lane${tail}: ${list(outside)}.` };
}
