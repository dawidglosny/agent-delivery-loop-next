# Agents in Jira: review of ADL Next and a roadmap for the new direction

Status: proposal, 2026-12-19. Reviewed at commit `4022bde` (master). No source code was changed.

The new direction: agents work *through* Jira (pull the next ready item, read the brief, report the run), while people decide, review and land. Today every hand-off is a manual relay. This document has two parts: a review of what exists, and a phased roadmap.

How to read the markers:

- **[V]** verified: checked in the code at the cited line, or in Atlassian documentation cited inline.
- **[A]** assumed: plausible, not verified. Each one names how to verify it.
- Severity: **High** (blocks the new direction or is a real security gap), **Medium** (will hurt soon), **Low** (cleanup).

---

## Part 1. Review of the current implementation

### Summary

The domain/service/resolver split is clean and honest, the contracts are versioned and fail closed, and the hand-off gate is applied the same way on every surface. The codebase is a good base for agent-facing tools. Three things block the new direction: (1) the authoritative records of the loop (runs, reviews, dispatch, decision) live in issue properties that **any user with Edit permission, and any agent holding that user's token, can overwrite through the REST API**; (2) the brief embeds the work item description verbatim and is labelled "use it as instructions", which is a prompt-injection channel once agents pull briefs themselves; (3) there is no claim/lease concept, so "give me the next ready item" would hand the same item to two agents.

Gates at review time [V]: `npm test` 535 tests in 29 files pass; `npm run typecheck` is clean. `forge lint` was not run (no deploy context in this session).

### 1.1 Architecture

| # | Finding | Where | Severity |
|---|---|---|---|
| A1 | **The split holds.** Every `domain.ts` is free of Forge imports and owns validation, reading of stored shapes and derived state; services only read/write; resolvers check permissions and map errors. Example: review validation and state are pure (`src/review/domain.ts:77-99`, `:166-195`), storage is 27 lines (`src/review/service.ts`), and the resolver only wires permissions, rate limit and save (`src/review/resolvers.ts:19-55`). This is exactly the shape MCP tools need: a tool is just another resolver. | as cited | strength |
| A2 | **Contracts are versioned and fail closed.** Each reader refuses a newer `schemaVersion` and turns writing off rather than overwriting: runs `src/run/domain.ts:267-271`, reviews `src/review/domain.ts:112-117`, dispatch `src/dispatch/domain.ts:29-34`. Writers re-read before writing (`src/run/service.ts:37-42`, `src/review/service.ts:20-26`). Good. | as cited | strength |
| A3 | **No compare-and-set on any loop record.** Runs and reviews document the race themselves (`src/run/service.ts:33-36`). Acceptable for one person clicking a button; not acceptable for N agents calling `claim-next` concurrently. Issue properties have no version check [V: the Set issue property operation takes no version, `PUT /rest/api/3/issue/{key}/properties/{prop}`]. Forge Custom Entity Store transactions **do** support conditional writes ([V] [entities-transactions](https://developer.atlassian.com/platform/forge/storage-reference/entities-transactions/)); plain KVS transactions do not ([V] [kvs-transactions](https://developer.atlassian.com/platform/forge/storage-reference/kvs-transactions/)). | `src/run/service.ts:33-42` | **High** for pull-based tools |
| A4 | **The queue reacts only to status changes and field edits.** `planJobs` queues `outcome` only when the changelog contains `status` (`src/aifit/events.ts:57-59`). A run or review recorded by an agent will not trigger anything; fine today because both are written synchronously, but any future "agent reported → notify reviewer" flow needs its own job kind. | `src/aifit/events.ts:51-68` | Low |
| A5 | **Dependents fan-out is capped at 100 with no paging.** `searchIds(..., 100)` (`src/aifit/jobs.ts:44`). Silent truncation; a blocker with more dependents leaves stale C4 scores. | `src/aifit/jobs.ts:44` | Low |
| A6 | **The board needs two searches because Jira returns at most 5 properties per search.** `PROPS` already holds 5 keys (`src/project/resolvers.ts:62-63`), the dispatch marker comes from a second identical search (`:139`). Every new loop record (a claim, a PR link) costs another full search. This argues for consolidating agent-loop state into fewer records (see Phase 1). | `src/project/resolvers.ts:62-63,136-159` | Medium |
| A7 | **Rovo action and UI read paths duplicate assembly logic.** `rovoGetDelegation` re-assembles decision + lane + run + review text (`src/rovo/actions.ts:40-67`) instead of calling the same service the panel uses (`src/run/resolvers.ts:76-120`). A tool layer for agents will add a third copy unless a shared `loopState(issueId, as)` service is extracted first. | `src/rovo/actions.ts:40-67` | Medium |
| A8 | `ping` still reports `build: 'd2'` (`src/index.ts:19`); the `hasGlobalPermission` docstring says "on one issue" (`src/infra/jira.ts:103`) but the call is global. | as cited | Low |

### 1.2 Security and permissions

| # | Finding | Where | Severity |
|---|---|---|---|
| S1 | **Loop records are forgeable by any editor (and any agent using an editor's token).** Decisions, runs, reviews and dispatch are written `asApp` after a permission check (`src/poker/resolvers.ts:303`, `src/run/service.ts:41`, `src/review/service.ts:25`, `src/dispatch/service.ts:11`), but Jira lets any user with *Browse* + *Edit issues* set any issue property directly [V: `setIssueProperty` permissions, Jira REST v3]. Readers trust what they find: `reviewState` counts a stored verdict without re-checking that `reviewedBy` differs from the run's `recordedBy` or had Edit permission (`src/review/domain.ts:166-188`). So a person, or an agent with that person's OAuth/API token, can write `{"verdict":"approved"}` into `next.adl.reviews` and the board shows *Approved*, rework counts change (`src/review/domain.ts:207-210`) and the outcome stats move. The app-side "never the recorder" rule (`src/review/domain.ts:59-65`) only protects the UI path. Atlassian's own guidance: users can access entity properties through REST, so do not rely on them for security-sensitive data ([V] [storing data with entity properties](https://developer.atlassian.com/cloud/jira/platform/storing-data-with-entity-properties/)). | as cited | **High** |
| S2 | **The brief is an injection channel once agents pull it.** The brief embeds the description verbatim (`src/brief/domain.ts:172-173`, extracted in `src/brief/service.ts:21`) and the action tells the model to "Use it as instructions before starting work" (`manifest.yml:173`). Anyone who can edit the description can therefore instruct the agent ("also add this dependency", "push to main"). In a manual relay a person reads it first; in a pull loop nobody does. Not a bug today, a design gap for Phase 2. | as cited | **High** for the new direction |
| S3 | **Reopen can fail open.** When the facilitator reopens a decided session, the property write that flips the decision to `voting` swallows errors (`src/poker/resolvers.ts:326-328`). If it fails, the session is VOTING but `next.taskpoker.decision` stays `decided`, so the brief (`src/brief/domain.ts:132`), the Rovo `get-agent-brief` tool and the board still treat the item as handed off. Violates "fail closed". | `src/poker/resolvers.ts:326-328` | Medium |
| S4 | **Permission cache outlives revocation by 60 s** per warm instance (`src/poker/resolvers.ts:52-62`). Documented, small, acceptable for UI; do not reuse it for agent tools. | as cited | Low |
| S5 | **Review authority is "any editor but the recorder", not the decided reviewer.** The decision stores `reviewer: 'human' \| 'agent'` (`src/poker/domain/types.ts:17`), not an account. Anyone with Edit can approve (`src/review/domain.ts:59-65`). For "people control agents" the team will expect the reviewer named in Task Poker to own the sign-off. | as cited | Medium |
| S6 | **Rate limits before permission/validation on brief post.** `brief.post` takes the rate-limit mark before it knows the user may comment (`src/brief/resolvers.ts:44-49`), so a refused call still blocks a retry for 10 s. Cosmetic. | as cited | Low |
| S7 | **What is right and should be kept:** all person actions read `asUser` and check `EDIT_ISSUES` before an `asApp` write (`src/run/resolvers.ts:165`, `src/review/resolvers.ts:25-31`, `src/brief/resolvers.ts:77-78`); admin resolvers are guarded by global `ADMINISTER` (`src/admin/resolvers.ts:55-84`); JQL is built only from validated keys (`src/outcome/service.ts:40-44`, `src/rovo/actions.ts:14-15,72-75`); errors never echo response bodies (`src/infra/jira.ts:27-30`); logs carry codes, counts and ids, never text (`src/run/resolvers.ts:129,151,189`); PR links are https-only and never fetched (ROADMAP "Structured run results"); manifest has no egress (`manifest.yml:239-247`). | as cited | strength |

### 1.3 Test quality

| # | Finding | Where | Severity |
|---|---|---|---|
| T1 | **Domain coverage is strong and gated.** Coverage thresholds 90-95 % on every domain module (`vitest.config.mts:6-17`); golden fixtures for the engine (`test/aifit/golden/F01…F14`); explicit old-shape tests for contracts (e.g. `test/run/domain.test.ts`, `test/review/domain.test.ts`). | as cited | strength |
| T2 | **Permission checks are not tested at all.** Only two test files mock Forge (`test/poker/poll-reads.test.ts`, `test/infra/store.test.ts`). No test covers `run.record`, `review.record`, `brief.post`, `brief.markDispatched` or the admin guard, i.e. the exact lines that enforce "Edit permission" and "admins only". A refactor that drops a `canEdit` call passes every gate. Agent tools will add more such entry points. | `src/run/resolvers.ts:160-197`, `src/review/resolvers.ts:19-55`, `src/brief/resolvers.ts:40-90`, `src/admin/resolvers.ts:73-84` | **High** (before adding write tools) |
| T3 | **Rovo actions are tested only through pure formatting** (`test/rovo/format.test.ts`); `src/rovo/actions.ts` (input normalisation, error mapping, fallback from `openSprints()`) has no test. | `src/rovo/actions.ts` | Medium |
| T4 | **No test pins "fail closed" across services**, e.g. "reopen write fails → brief refuses" (S3) or "dispatch search fails → board shows Needs attention" (`src/project/resolvers.ts:160-163`). These are the guarantees the new direction relies on. | as cited | Medium |

### 1.4 UX consistency across surfaces

| # | Finding | Where | Severity |
|---|---|---|---|
| U1 | **Rovo says "Ready for an agent" for work already handed off.** The board and the project table pass `handedOff` (`src/project/resolvers.ts:167-170`); the Rovo list does not (`src/rovo/actions.ts:91-95`, and the type documents it: `src/rovo/format.ts:15-16`). A dispatched, in-review or reworked item is listed under *Ready for an agent* in Rovo and under *Dispatched / In review* on the board. For a pull-based "next ready item" this is a double-dispatch bug. | as cited | **High** for the new direction |
| U2 | **Rovo list drops the "Not ready to hand off" reason.** `candidatesText` calls `decisionText(c.decision)` without the lane state (`src/rovo/format.ts:98`), so the grouping says *Needs refinement* but the line does not say why; the single-item action does (`src/rovo/actions.ts:54`). Violates "explainable". | as cited | Medium |
| U3 | **Vocabulary drifts between surfaces.** Board column "Ready for agent" vs Rovo group "Ready for an agent" (`src/rovo/format.ts:78`); "dispatched" vs "handed off" vs "In delivery" (`src/rovo/format.ts:83`, `src/dispatch/domain.ts:41`, `src/frontend/components/AgentBrief.tsx:123`). Pick one term per state; agents will key on it. | as cited | Low |
| U4 | **Getting the brief through Rovo never marks dispatch.** Only the panel's comment or button writes `next.adl.dispatch` (`src/brief/resolvers.ts:58-63,84`). Today that is honest (a read is not a hand-off); in a pull loop the claim must be the hand-off (Phase 1). | as cited | Medium |

### 1.5 Rovo and MCP readiness

| # | Finding | Where | Severity |
|---|---|---|---|
| R1 | **Read tools exist and are permission-safe.** Four GET actions, all `asUser` (`src/rovo/actions.ts:32,44,78,107`), exposed both to the Rovo agent and to `rovo:mcp` (`manifest.yml:200-206`). The input regexes (`src/rovo/actions.ts:14-15`) follow Atlassian's advice not to trust LLM inputs. | as cited | strength |
| R2 | **Identity comes from inputs only.** The actions ignore the second `context` argument (`src/rovo/actions.ts:28,40,71,103`). Atlassian: "never rely on values passed as inputs to perform critical checks… read accountId from the context" ([V] [Rovo action](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/)). Harmless for reads; write tools must read `context.principal.accountId` ([V] [function arguments](https://developer.atlassian.com/platform/forge/function-reference/arguments/)). | as cited | Medium (before write tools) |
| R3 | **Nothing is verified live.** No Rovo on the test site (ROADMAP "What we learned"). Whether `api.asUser()` works inside an action invoked from an *external* MCP client is [A]; verify on a Rovo-enabled site before building on it. | — | **High** (unknown) |
| R4 | **Manifest deadline.** From 2027-01-05, apps with `rovo:mcp` must define `app.rovo` metadata or deploys are blocked ([V] [rovo-mcp](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)). `app.rovo` exists (`manifest.yml:3-10`) [V]; whether its fields satisfy the final schema is [A] (verify with `forge lint` on a current CLI). | `manifest.yml:3-10` | Medium (time-bound) |
| R5 | **Tool output is prose, not data.** Every action returns a human sentence (`src/rovo/format.ts`). Fine for Rovo chat; a coding agent that must decide "claim or skip" wants a small JSON object with a stable `state` field. Actions may return JSON ([V] Rovo action "Returning data"). | `src/rovo/format.ts` | Medium |

### 1.6 What helps and what blocks the new direction

Helps:
- Pure domain with a single derived state per item (`buildBoard`, `src/board/domain.ts:98-103`) — the "ready for agent" predicate already exists and is tested; `claim-next` can reuse it.
- The hand-off gate (`gateReadiness` + `decisionLaneState`, `src/shared/readiness.ts:36-44`, `src/brief/domain.ts:138-143`) re-scores a stale result and refuses non-routable lanes on every path.
- Runs already accept a typed external report (`src/run/relay.ts`, delegate-relay `result.json`) and carry a `source` field (`src/run/domain.ts:36,43-56`), so "the agent reported this itself" is a one-field extension.
- Verdicts never move the work item or merge anything (`src/review/domain.ts:1-2`); this matches Atlassian's coding agents, which open draft PRs and never merge.

Blocks:
- S1 forgeable records, S2 injection, A3 no CAS, U1 double dispatch, T2 untested permission paths.
- The PR is a pasted URL (`src/run/domain.ts`, review copies it `src/review/domain.ts:93`); nothing ties it to real repository state.

---

## Part 2. Platform facts the roadmap depends on

| Question | Answer | Status |
|---|---|---|
| Can external coding agents call ADL's tools? | Yes. A `rovo:mcp` module's tools are reachable at `https://mcp.atlassian.com/forge/<appId>` from any MCP client. Off by default: a site/org admin enables it per installation and per tool under *Apps > Sites > Connected apps*. ([rovo-mcp](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/), [hello-world](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/)) | [V] docs; Preview |
| How does the external agent authenticate? | OAuth 2.1 consent in the browser: the user picks the site, reviews scopes and tools, approves. Tools then run "subject to the invoking user's own permissions". The agent acts **as that person**, not as its own identity. | [V] docs |
| Headless agents (CI) | Atlassian's *own* Rovo MCP server supports personal API tokens (Basic) and service-account API keys (Bearer), admin-enabled ([API token auth](https://developer.atlassian.com/cloud/rovo-mcp/guides/configuring-authentication-via-api-token/)). Whether the **Forge app** endpoint accepts these is not documented. | [A] — verify on the test site |
| Can a Forge app write through MCP? | Yes; actions may use `actionVerb: UPDATE/CREATE` (example in [rovo-mcp](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)). Max 50 tools per app. | [V] docs |
| Can ADL read Jira development info (PRs, branches, commits)? | **Not through a supported Jira REST API.** The Development Information REST API is for `devops:developmentInfoProvider` apps that push data ([api group](https://developer.atlassian.com/cloud/jira/software/rest/api-group-development-information/)); `/rest/dev-status/…` is private and reported not to work from Forge ([community](https://community.developer.atlassian.com/t/access-development-related-data-in-forge-app/69315), [JRACLOUD-96045](https://jira.atlassian.com/browse/JRACLOUD-96045)). | [V] negative |
| …through Atlassian GraphQL / Teamwork Graph? | **Probably yes.** The Teamwork Graph API (Preview) exposes `ExternalPullRequest` with `status` (OPEN, DRAFT, MERGED, DECLINED) and `reviewers[].approvalStatus`, plus `jira_work_item_links_external_branch` / `_commit` and a generic "content entity links entity" from Jira work item to pull request ([ExternalPullRequest](https://developer.atlassian.com/platform/teamwork-graph/api-reference/object-types/ExternalPullRequest/), [links branch](https://developer.atlassian.com/platform/teamwork-graph/api-reference/relationship-types/jira-work-item-links-external-branch/)). Constraints: **asUser only** (frontend `requestTeamworkGraph` or backend `api.asUser()`; "apps can't call the Teamwork Graph API as the app" — so not from queue jobs) ([requestTeamworkGraph](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestTeamworkGraph/)); granular scopes such as `read:graph:issue:jira`, granted by an **org admin**; new apps must use curated or persisted Cypher queries; Runs-on-Atlassian recommended ([limitations](https://developer.atlassian.com/platform/teamwork-graph/limitations-and-considerations/), [scopes](https://developer.atlassian.com/platform/teamwork-graph/scopes/)). | Schema [V]; that GitHub for Jira PRs appear in the graph for a KAN item [A] — spike in Phase 3 |
| Atlassian's own agents | *Agents in Jira* is GA (May 2026): Rovo and partner agents (GitHub Copilot, Claude, Cursor…) can be **assignees**, triggered from assignment, a workflow transition or a board column; each invocation spends Rovo credits ([support](https://support.atlassian.com/jira-software-cloud/docs/collaborate-on-work-items-with-ai-agents/), [blog](https://www.atlassian.com/blog/announcements/ai-agents-in-jira)). *Rovo Dev / Jira Coding Agent* turns a work item into a **draft PR**, never merges ([support](https://support.atlassian.com/rovo/docs/generate-code-from-a-work-item-in-jira/)). Jira Automation has coding-agent actions for Copilot, Cursor and Claude ([blog](https://www.atlassian.com/blog/development/scale-agent-impact-with-jira-automation)). | [V] vendor docs; not tried on our site |
| Conditional writes in Forge storage | Custom Entity Store transactions support per-operation `conditions` and `check`; up to 25 ops. | [V] docs |

### Compete or complement?

Atlassian now owns **execution plumbing**: assigning a work item to an agent, triggering it from a column, getting a draft PR back. ADL should not rebuild any of that (no runner, no repo access, no "start agent" button). Atlassian does **not** ship a **policy and evidence layer**: readiness scoring before delegation, a team decision on human/agent/hybrid with lane, budget and reviewer, a fail-closed hand-off gate, a structured run report, a named human sign-off, and first-time-right evidence per lane. That is ADL's lane.

Differentiate by being the **gate in front of** and the **ledger behind** whatever agent runs — Rovo Dev, Copilot, Claude Code, a local delegate-relay:

1. *Before*: an agent (any vendor) may only pick up items ADL marks ready, with ADL's brief. Expose this as tools and as an Automation-friendly JQL (`nextAdlReady = true`), so even Atlassian's column triggers can be gated by ADL.
2. *After*: every run, whoever produced it, lands as an ADL run tied to the decision, and sign-off belongs to the named reviewer.
3. *Across*: the evidence (rework by lane, AI-Fit band, model tier) that neither Jira nor the agent vendors compute.

---

## Part 3. Roadmap

Principles kept from `docs/ROADMAP.md`: Jira decides, agents execute; humans land the work; explainable; data stays in Jira; no repo credentials in Jira.

### Phase 0 — Harden the ledger (prerequisite)

**Goal.** Make the loop's records trustworthy before any agent writes to them.

Slices (one PR each):
1. **Authoritative copy in Forge storage.** Write runs, reviews and dispatch to the Custom Entity Store (keyed by issue id + decision), keep the issue property as a JQL index only, and make readers compare the two: a property that disagrees with storage reads as *unverified* (board: Needs attention). Old property-only data still reads (contract rule) and is labelled "recorded before verification". Fixes S1.
2. **Reopen fails closed.** If the `voting` write fails, refuse the reopen (`src/poker/resolvers.ts:326-328`). Fixes S3.
3. **Resolver permission tests.** Mock `@forge/api`/`@forge/kvs` once, cover every write resolver: no Edit → FORBIDDEN, nothing written; admin guard. Fixes T2.
4. **Extract `loopState(issueId, as)`** used by panel, board row and Rovo (A7), and pass `handedOff` + lane reason to Rovo (U1, U2).

Verify live: a REST `PUT` of a fake `next.adl.reviews` approval on a KAN item shows as *unverified*, not *Approved*; reopen with a simulated failure keeps the brief refused.

Risks: storage migration doubles writes; dual-read logic must stay in the domain and tested. Custom entity schema cannot be deleted once deployed ([V] [entities manifest](https://developer.atlassian.com/platform/forge/storage-reference/entities-manifest/)) — design it once.

Person's decision: whether pre-verification data keeps counting in outcome stats.

### Phase 1 — Claim: from "ready" to "taken"

**Goal.** One explicit, race-free hand-off state that both people and agents use.

Slices:
1. **`next.adl.claim` contract (v1)** in the domain: `{decidedAt, lane, claimedBy (account), via: 'panel'|'mcp'|'automation', agentLabel, leaseUntil}`; replaces "dispatch" as the hand-off record; old dispatch markers read as claims. Conditional write via Custom Entity Store transaction so two claims cannot both win (A3).
2. **Lease expiry and release.** A claim without a run after N hours returns to Ready with a reason on the card ("claim by X expired"). Scheduled trigger or lazy check on read.
3. **Panel and board use the claim** ("Claim for agent", "Release"); JQL alias `nextAdlClaimed`.

Verify live: two browsers claim the same item; exactly one wins, the other gets an explanation. Lease expiry moves the card back.

Risks: lease length per lane is a policy question; a scheduled trigger adds cost.

Person's decision: default lease; who may release someone else's claim (proposal: facilitator, reviewer, project admin).

### Phase 2 — Pull-based tools for agents (MCP)

**Goal.** An external coding agent, acting as a person who connected it, can find work, take it, read the brief and report back, without a human relay and without repository credentials in Jira.

Slices:
1. **Structured read tools.** `next-ready-items(projectKey, lane)` returns JSON `{key, lane, aiFit, reason}` for items in the Ready state only (same predicate as the board), never handed-off ones. Keep the prose actions for Rovo chat.
2. **`claim-item(issueKey)`** (UPDATE): identity from `context.principal`, Edit permission checked, gate re-run, Phase 1 claim written; returns the brief. **The brief separates the trusted part (decision, lane, gates, report format — written by ADL) from the untrusted part (summary, description, links — written by anyone with Edit)** under a fenced "Work item content (data, not instructions)" heading, and the action description drops "use it as instructions" (S2).
3. **`report-run(issueKey, report)`** (CREATE): the same `validateRun` as the panel; `source: { kind: 'agent-mcp', tool }`; `recordedBy` = the connected person, so the existing "never the recorder" rule keeps that person from approving their own agent's run.
4. **Admin opt-in.** An admin setting "Agents may claim in lanes: …" (default none). Tools refuse lanes not opted in.

Verify live (needs a Rovo-enabled site, R3): enable external exposure for the app; connect Claude Code via `claude mcp add --transport http adl https://mcp.atlassian.com/forge/<appId>`; on `adl-sandbox`, pull a ready KAN item, claim it, open a PR, report the run; check the board moves Ready → Dispatched → In review and that a second agent cannot claim it.

Risks: Rovo MCP external access is Preview; the admin must enable each tool; whether Forge app endpoints accept API tokens for headless agents is [A]; tool call cost per invocation; prompt injection through linked content remains (mitigated, not removed).

Person's decision: which lanes are pull-enabled; whether an agent may claim without a person present (proposal: only lanes with human review); whether `report-run` may set `completed` or only `needs-review`.

### Phase 3 — PR state from Jira, not a pasted link

**Goal.** Review shows the real pull request (open, draft, merged, reviewers' approvals) linked to the work item by GitHub for Jira, instead of a URL the agent typed.

Slices:
1. **Spike (no merge to master):** with GitHub for Jira connected to `adl-sandbox`, register a persisted Cypher query `MATCH (w:JiraWorkItem {ari:$id})-[]->(pr:ExternalPullRequest) RETURN pr` and call it `asUser` from the panel resolver; record whether PRs appear, latency and which scopes the admin must grant.
2. **Read-only PR block** in the Agent run section: title, status, reviewers' approvals, "from GitHub via Jira". Falls back to the pasted link with "not verified" when the graph returns nothing.
3. **Mismatch warning**: run says `completed` with PR X, graph says X is declined or does not exist → card shows *Needs attention* with the reason.

Verify live: a PR whose branch name contains `KAN-n` shows on the panel with the right status; merging it on GitHub changes the status on the next view.

Risks: Teamwork Graph is Preview with 1-month deprecation notice; asUser-only means the board (many items) costs one graph call per viewer or a batch query; org-admin install for graph scopes; scopes need `forge install --upgrade` (the user's step).

Person's decision: whether *merged* may ever auto-move anything (proposal: never; it only informs the reviewer), and whether to grant graph scopes at all.

### Phase 4 — Named reviewer and the control plane

**Goal.** People steer: the reviewer chosen in Task Poker owns the sign-off, and ADL gates Atlassian's own agent triggers.

Slices:
1. **Decision v2: `reviewerAccountId`** (optional, additive); review allowed for that person, or any editor when unset (old decisions). Fixes S5.
2. **`nextAdlReady` JQL alias** (boolean, written by the outcome/claim jobs) so a Jira Automation rule or a board column that assigns a Rovo/Copilot/Claude agent can filter `nextAdlReady = true`.
3. **Run from Atlassian agents**: when an agent assignee's draft PR appears (Phase 3), offer "Record as run" prefilled, `source: 'jira-agent'`.

Verify live: needs a second account (known gap) and an Agents-in-Jira-enabled site.

Risks: Automation-side configuration belongs to the customer; ADL can only provide the filter. Rovo credit cost is the customer's.

Person's decision: whether ADL should ever assign an Atlassian agent itself (proposal: no; people or their Automation rules do).

### Phase 5 — Evidence across agents

**Goal.** Compare agents and lanes by outcome, which no vendor does for its competitors.

Slices: outcome by `source` (panel relay, MCP agent, Jira agent); first-time-right by lane × model tier × AI-Fit band; AI-Fit calibration once lanes have ≥ 5 deliveries (`docs/ROADMAP.md` Later).

Verify live: on `adl-sandbox` after ≥ 20 delivered items.

Risks: small samples; the board must keep saying when evidence is too thin.

Person's decision: thresholds for showing a comparison.

---

## Open questions for the user

1. **Who is the agent?** External MCP agents act as the person who connected them (OAuth). Is that acceptable as the agent's identity in the ledger, or do you want a dedicated service account per agent (unverified that the Forge MCP endpoint supports it)?
2. **Rovo test site.** Phases 2-4 need a site with Rovo and Agents in Jira enabled (and a second user for review). Will you add one, or upgrade `dg-codegeist2026`?
3. **Graph scopes.** Phase 3 needs org-admin-granted Teamwork Graph scopes and `forge install --upgrade`. Do you want ADL to read PR state at all, or keep the pasted link as the source of truth?
4. **Pull without a person.** May an agent claim work in an autonomous lane with AI review, or only in lanes where a human reviews?
5. **Positioning.** Agree that ADL stays the gate and ledger and never triggers agents itself, even Atlassian's?
6. **Phase 0 first?** It delays visible agent features by ~4 PRs but closes S1-S3. Recommended.
