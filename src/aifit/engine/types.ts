// Pure types for the AI-Fit engine. No Forge imports in src/aifit/engine/**.

export type AdfMark = { type: string; attrs?: Record<string, unknown> };

export type AdfNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: AdfMark[];
  content?: AdfNode[];
};

export type StatusCategory = 'new' | 'indeterminate' | 'done';

/**
 * An issue link seen from the scored issue.
 * direction 'inward': the other issue is the link's inwardIssue, so for the
 * "Blocks" type this issue "is blocked by" the other issue.
 */
export type IssueLinkInput = {
  id: string;
  typeName: string;
  direction: 'inward' | 'outward';
  otherKey: string;
  otherStatusCategory: StatusCategory;
};

export type IssueInputs = {
  issueKey: string;
  summary: string;
  descriptionAdf: AdfNode | null;
  labels: string[];
  components: string[];
  issueTypeName: string;
  storyPoints: number | null;
  acFieldValue: string | null;
  childCount: number;
  issueLinks: IssueLinkInput[];
  remoteLinkUrls: string[];
  /** Development info (branch, commit or PR). Undefined when not available. */
  hasDevInfo?: boolean;
};

export type DictionaryKey =
  | 'acHeading'
  | 'vague'
  | 'scope'
  | 'ui'
  | 'openQuestion'
  | 'auth'
  | 'payments'
  | 'security'
  | 'personalData'
  | 'dataMigration'
  | 'infrastructure';

export type CriterionId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5';

export type Settings = {
  schemaVersion: 1;
  rubricVersion: number;
  thresholds: { agent: number; hybrid: number };
  weights: Record<CriterionId, number>;
  enabledIssueTypes: string[];
  storyPointsFieldId?: string;
  maxStoryPoints: number;
  acFieldId?: string;
  blockingLinkTypeName: string;
  relatesLinkTypeName: string;
  designDomains: string[];
  dictionaries: Record<DictionaryKey, string[]>;
  aiDraftEnabled: boolean;
  /**
   * Version of the lanes shape. Settings saved before lanes existed have neither field;
   * v1 lanes have no `scope` and read with an empty one; v1 and v2 lanes have no `kind` and read
   * with one inferred from the default keys (tests, docs, ui), every other lane as `any`.
   */
  lanesVersion: 3;
  lanes: Lane[];
};

export type LaneImplementer = 'claude-code' | 'codex' | 'cursor' | 'copilot' | 'rovo-dev' | 'other';
/** `autonomous-run` is the only autonomous mode (see isAutonomous): one source of truth. */
export type LaneMode = 'plan-first' | 'edit' | 'autonomous-run';

/** A named delegation lane an admin defines; decisions refer to it by `key`. */
export type Lane = {
  key: string;
  name: string;
  implementer: LaneImplementer;
  /** Free text, for example a model id; empty means the implementer's default. */
  model: string;
  mode: LaneMode;
  /** Checks the agent's work must pass before a human lands it. */
  gates: string[];
  /** What the agent may change in this lane, one boundary per line (lanes v2; may be empty). */
  scope: string[];
  /** Which files the lane's work may touch, for the lane-vs-task fit warning (lanes v3). `any` checks nothing. */
  kind: LaneKind;
};

export type LaneKind = 'any' | 'tests' | 'docs' | 'ui';

export type Band = 'agent' | 'hybrid' | 'human';

export type RiskDomain =
  | 'auth'
  | 'payments'
  | 'security'
  | 'personal-data'
  | 'data-migration'
  | 'infrastructure';

export type GapAction = 'addCriteria' | 'linkDesign' | null;

export type Gap = {
  id: string; // sub-check id, e.g. "C1.1"
  missing: number;
  action: GapAction;
  params?: Record<string, string | number | string[]>;
};

export type CriterionResult = {
  id: CriterionId;
  points: number;
  max: number;
  failed: string[];
  domains?: RiskDomain[];
};

/** The engine output. Stored as the `next.aifit.result` issue property (plus scoredAt). */
export type ScoreResult = {
  schemaVersion: 1;
  rubricVersion: number;
  score: number;
  band: Band;
  bandCapped: boolean;
  projectedScore: number;
  projectedBand: Band;
  gapCount: number;
  criteria: CriterionResult[];
  gaps: Gap[];
  inputHash: string;
  truncated: boolean;
  /**
   * Up to 5 file paths named in the summary or description, with their class (lane-vs-task fit).
   * Optional: results saved before it have none and are recomputed once.
   */
  paths?: { path: string; kind: 'test' | 'docs' | 'ui' | 'code' }[];
};

/** `isEmpty`: no description and no acceptance criteria (the panel shows an empty state). */
/** `index`: the JQL copy of the score (see src/aifit/score-index.ts); none for an empty work item. */
export type StoredResult = ScoreResult & {
  scoredAt: string;
  isEmpty?: boolean;
  index?: { score: number; band: Band; gapCount: number; projectedScore: number };
};
