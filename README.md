<img src="static/icons/adl-logo.svg" alt="Agent Delivery Loop logo" width="64" height="64">

# Agent Delivery Loop — Next

A Forge app for Jira Cloud that helps a software team decide **which work items to hand to an AI coding agent, how, and who signs off on the result**. Jira stays the policy layer: the app never runs code, holds repository credentials or merges anything.

**Who it is for:** tech leads, product managers and reviewers on teams that already use coding agents (Claude Code, GitHub Copilot coding agent, Cursor, Rovo Dev). Those agents execute work; this app governs whether a work item goes to one, under which rules, and who signs off.

Module titles end in "(Next)" and everything the app stores is namespaced (`next.` properties, `next…` JQL aliases), so it can run next to an earlier version of the app on the same site.

## The loop

1. **Score: AI-Fit** (work item → context panel). Rates readiness for an agent from 0 to 100 on five criteria (acceptance criteria, scope and size, context and links, dependencies, risk). It explains every gap and fixes the two most common ones in one click: append acceptance criteria, or link a design. Sensitive domains (payments, auth, personal data, migrations…) cap the band. It re-scores in the background when the work item changes, and it notes the file paths the work item names (for lane fit, below).
2. **Decide: Task Poker** (work item → context panel). The team votes blind on *human / agent / hybrid* and, for agent and hybrid work:
   - the **lane**;
   - model tier (S, M, L), token budget and iteration limit, each explained under the field;
   - **who reviews**. When a person reviews, voters also estimate that human effort in story points (reviewing for agent, finishing and reviewing for hybrid). Human work gets its usual story-point estimate.
   Reveal shows the distribution, the AI-Fit suggestion and each lane's track record (*4 delivered, 0% rework*; lanes with fewer than 5 deliveries are not compared). None of it is ever the decision. Then the facilitator finalizes.
   When the work item has no AI-Fit score, Task Poker says why: it is empty, it has not been scored yet, or the app could not tell. A missing score still fails closed. When the AI-Fit panel scores the item, the score appears in Task Poker without a page reload.
   - **Lane guard (a block):** a work item that touches a sensitive domain, is risk-capped or is unscored cannot go to an autonomous lane without a human reviewer.
   - **Warnings, never a block:**
     - a risky item in an autonomous lane;
     - a work item that names files outside its lane's kind, for example *"May not fit the Tests lane: it only changes test files, and this work item names services/export/worker.ts"*.
3. **Hand off: the agent brief.** *Hand off to agent* builds a self-contained prompt: the decision, the lane, the task with its acceptance criteria, context, risks, a working agreement and a *Report back* template.
   - The lane part gives the implementer, the mode and how to work, the model, the verification gates as a checklist, the scope and any lane-fit note.
   - The hand-off gate re-checks a fresh AI-Fit score first.
   - The brief can be copied, or added to the work item as a comment.
4. **Dispatch.** Adding the brief as a comment, or clicking *Mark as dispatched*, records the hand-off for the current decision.
5. **Run result.** When the agent reports back, *Record run result* stores its status (`completed`, `failed`, `timeout`, `stalled` or `needs-input`), summary, gate results, files and pull request in an *Agent run* section under the decision.
   - Paste the agent's *Report back* text, or a delegate-relay `result.json` (the result file of [delegate-skills](https://github.com/amElnagdy/delegate-skills)), to fill the form. A person still checks every field and saves.
   - Or the agent reports itself: the `report-agent-run` Rovo action and MCP tool store the same report, recorded as the calling user and marked *Reported by the agent itself through Rovo or MCP*.
   - A run is the agent's own report, never a sign-off.
   - Files outside the lane's kind are flagged.
6. **Review sign-off.** Another person with edit permission (never the one who recorded the run) can *Approve* or *Request changes* on the latest completed run. A newer run or a re-decide makes the verdict out of date. A reviewed run is never rewritten: saving it again records a new run, so the verdict goes out of date. A verdict never changes the work item's status. Runs and verdicts are kept in the app's own storage; the work item properties are only their search index (see Security).
7. **The board** (project → *Delegation board (Next)*).
   - An introduction explains the loop in four steps. Its steps start expanded on a person's first visit and on an empty board, collapsed after that, and it can be hidden. A project admin can create the ten demo work items from it.
   - *Work items* groups open items into *Ready for an agent*, *Quick wins*, *Needs refinement*, *Human-led*, *In delivery* and *Not scored*, with score, gaps, the decision, the last run and its review. A quick win is *Ready with gaps* with at most 2 gaps. *In delivery* is decided agent or hybrid work already handed off; the *Agent work* tab follows it from there.
   - *Agent work* shows decided agent and hybrid work as a read-only state machine by lane: *To hand off → Dispatched → In review → Landed / Rework*, plus *Needs attention*. Each card says why it is there, and columns that are empty everywhere are hidden. A Landed card that was done without a review sign-off is tagged *Not reviewed*.
8. **Outcomes.** Delivery is tracked per work item from Jira status changes. *How past delegations went* on the *Work items* tab shows first-time-right rates by option and AI-Fit band; each lane's track record is on *Agent work* and in the Task Poker reveal. Rework is a reopen after Done, or changes requested in review, counted once per item.

**Settings** (Jira settings → Apps → *Agent Delivery Loop settings (Next)*, Jira admins) include:
- thresholds and criterion weights;
- issue types, the story-point and acceptance-criteria fields, and design domains;
- **agent lanes**: implementer, mode, kind, model, verification gates and scope;
- a button that creates demo work items.

**Rovo and MCP.** The app ships a **Rovo agent** (*Delegation advisor (Next)*) with five actions, and exposes the same five as tools of a **Rovo MCP server** (*Agent Delivery Loop (Next)*), so any MCP client (Claude Code, Cursor, Rovo Dev…) can use them:
- `list-delegation-candidates`, `get-readiness`, `get-delegation`: what can be delegated and why;
- `get-agent-brief`: the brief of a work item the team delegated (refused, with the next step, when there is no decision);
- `report-agent-run`: the agent reports its run back. It is stored as the agent's own unverified claim; a person other than the caller still reviews it. It needs an agent or hybrid decision and Edit permission, and an unknown status is never read as completed.

All actions run as the user, so Jira permissions apply.

## Stored data and JQL

Everything lives in Jira work item properties and Forge storage (see [PRIVACY.md](PRIVACY.md)). The JQL aliases match `manifest.yml`.

| Property | What it holds | JQL aliases |
|---|---|---|
| `next.aifit.result` | AI-Fit score, criteria, gaps, rubric version, named file paths | `nextAiFitScore`, `nextAiFitBand`, `nextAiFitGaps`, `nextAiFitProjected`, `nextAiFitRubric`, `nextAiFitScoredAt` |
| `next.taskpoker.decision` | The team's decision and its parameters | `nextTpStatus`, `nextTpDecision`, `nextTpModelTier`, `nextTpTokenBudget`, `nextTpIterationLimit`, `nextTpReviewer`, `nextTpStoryPoints`, `nextTpLane`, `nextTpConsensus`, `nextTpDecidedAt` |
| `next.adl.outcome` | Delivery outcome of the current decision | `nextAdlOption`, `nextAdlState`, `nextAdlDelivered`, `nextAdlRework`, `nextAdlAiFitAtStart`, `nextAdlFirstDoneAt` |
| `next.adl.runs` | Recorded agent runs (up to 10), an index of the app's stored copy | `nextAdlRunStatus` (latest run) |
| `next.adl.reviews` | Review verdicts (up to 20), an index of the app's stored copy | none |
| `next.adl.dispatch` | The hand-off marker of the current decision, an index of the app's stored copy | none |

Examples:
```
labels = demo-adl AND nextAiFitScore >= 80
nextTpStatus = "decided" AND nextTpDecision = "agent" AND nextTpLane = "tests" AND nextTpReviewer = "human"
nextAdlRunStatus = "needs-input"
nextAdlDelivered > 0 AND nextAdlRework = 0
nextTpDecidedAt >= -7d
```

- While a decision is reopened for a new vote, `nextTpStatus` is `"voting"` and the other decision fields keep the earlier decision, so cancelling the vote can restore it. Add `nextTpStatus = "decided"` to search current decisions only.
- `nextAiFitScore`, `nextAiFitBand`, `nextAiFitGaps` and `nextAiFitProjected` read a copy of the score kept for JQL. A work item with no description and no acceptance criteria has no copy, so these aliases do not find it and board averages leave it out; `nextAiFitScoredAt` and `nextAiFitRubric` still do. Scores saved before 2026-12-20 have no copy yet: the board marks them Outdated, and opening the work item or **Re-score outdated** adds it.
- Date aliases (`nextAiFitScoredAt`, `nextTpDecidedAt`, `nextAdlFirstDoneAt`) hold UTC times to the second. Values written before 2026-12-20 carried milliseconds, which Jira does not index: a score is rewritten the next time it is read, a decision or outcome the next time it changes.

## Install

1. A site admin opens the **[installation link](https://developer.atlassian.com/console/install/b0634558-d5ca-4796-baff-1626e0caea74?signature=AYABeCbABp38%2BMMj9bSsA9bjwzYAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBQpnastQwU%2FFGNOaTJWsNMQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDJEIfFptjUDDSFQEIAIBEIA7UGhgg7MmQaguaF7aSkdHs9tjWTz4%2B5aC2yYI73W%2FZmdpFrea1ChRWTi6QeyC%2FEkFH7zWTPXXsdQDj%2BMAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEmKDvQJmgwPjeERzuxRbkZAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMctNLpjsC4%2FYk9bd6AgEQgDv%2Bo1Pxa5D6rcomRnwIwnfgpSsvVb%2BFw07IVNzUv3Gskx1uaFnkg2lJz96L5ujdZ1zQjwb3bP8Sc9pA2gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEATFFEdp4JhZKGyEHSXjb0pQAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAytJwI1P7Jv8oen%2F0UCARCAO9K7p1vMRsgrgeLL1ll39NZZkNyR89%2Ba2wHHU0R%2FnSGkCgpuxixONz71vpy6nkfSnpvN7e%2BnrHrXhTI3AgAAAAAMAAAQAAAAAAAAAAAAAAAAAPbCnVhjKnbmGYBCuT%2F8ddD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADKqypRXkFQTKVVaYRfB4uegL1%2B8k1JEyBjR4FuNyzYVVfqnEVzrtObG6IOZj4Jjo4JR6X1T7O9oABWxwTEDiEc2QtA%3D&product=jira)**, picks the Jira Cloud site and approves the permissions. (To run your own build instead, see [Develop](#develop).)
2. As a Jira admin, open **Settings (gear) → Apps → Agent Delivery Loop settings (Next)**, choose a project in *Demo data* and click **Create demo work items** (a project admin can also click **Create 10 demo work items** in the board's introduction). This creates ten work items labelled `demo-adl`, scores them in the background (a few seconds) and links one as blocked by another.

The app needs a Jira Software project (company-managed or team-managed). It works without changing any settings.

## Testing instructions (about 15 minutes)

**1. Delegation board.** Open the demo project and choose **Delegation board (Next)** in the project sidebar (under *Apps* on team-managed projects). You should see the ten demo items in groups; use the group buttons to filter. "Score N unscored" scores existing work items that have never been scored.

Expected bands for the demo items (default settings: Agent-ready ≥ 80, Ready with gaps 60–79):

| Work item | Band | Why |
|---|---|---|
| Retry the nightly export when the storage API returns 503 | Agent-ready | Clear criteria, small scope, context links |
| Create user registration form | Ready with gaps | No acceptance criteria, no design link |
| Migrate card payments and stored tokens… | Ready with gaps, **risk-capped** | Payments and credentials: the risk cap stops it from being agent-ready |
| Improve dashboard performance | Not ready | Vague, large, no criteria |
| Export the usage report as CSV | Agent-ready | Linked as blocked by the retry work item; the Dependencies criterion shows it |
| Fix the wrong currency symbol on the pricing page footer | Agent-ready | Small, precise bug fix |
| Retry failed webhook deliveries with exponential backoff | Agent-ready | Clear criteria and scope; the item the demo video takes through the whole loop |
| Add a password strength meter to the sign-up form | Ready with gaps | No acceptance criteria, no design link; names one UI file, so it fits a UI lane |
| Document the export API rate limits in the developer guide | Agent-ready | Names only a documentation file: a clear fit for the Docs lane |
| Add unit tests for invoice total rounding | Agent-ready | Names only a test file: a clear fit for the Tests lane |

**2. AI-Fit panel.** Open *Create user registration form*. In the work item's context area open **AI-Fit (Next)**: it shows the score, the five criteria and the gaps with a projected score.
- Click **Add criteria**, replace the `<…>` placeholders with real text (for example `- Given a new email, when I submit, then an account is created`) and save. The description gets an *Acceptance criteria* section and the score goes up.
- Click **Link design**, paste any `https://www.figma.com/...` link and save. The link appears under *Web links* and the score goes up again.
- Edit the description by hand. The score is recalculated in the background within a few seconds; reopen the panel to see it.

**3. Task Poker and lanes.** Open *Retry the nightly export…* and open **Task Poker (Next)** → **Start Task Poker**.
- Vote *Agent* in the *Tests* lane. Because its description names `services/export/worker.ts`, the lane picker warns that it may not fit the Tests lane. A warning never blocks the vote.
- **Reveal votes**, then **Accept proposal** (or adjust it and **Finalize decision**). On the payments item, an autonomous lane with AI review is refused until a human reviewer is chosen.

**4. Hand off, run and review.** On the decided item:
- Click **Hand off to agent** to read the brief. **Mark as dispatched** records the hand-off; **Add to work item** posts the brief as a comment and records it too.
- **Record run result**: paste a *Report back* text or a delegate-relay `result.json`, check the fields and save. The run shows under *Agent run*.
- A second person with edit permission can **Approve** or **Request changes**. The person who recorded the run cannot review it.

**5. Agent work.** On the board, open the **Agent work** tab: the item moves *Ready → Dispatched → In review* as you go. Hover a tag (*Risky*, *Lane fit?*, *Lane blocked*, *Outside lane*, *Not reviewed*) for its reason.

**6. JQL.** Try the examples above in *Filters → Advanced search*.

**7. Settings.** In **Agent Delivery Loop settings (Next)**, change a threshold or a weight and save. Scores are recalculated with the new rubric version when a work item is next opened or changed.
- In *Agent lanes*, add or edit a lane. Lane changes never start a new rubric version.
- A lane's *Kind* (Any work, Tests only, Docs only, UI and its tests) turns on the lane-fit warning.
- Lanes saved before *Kind* existed get one for the default keys (tests, docs, ui); every other lane reads as *Any work*. Lanes saved before *Scope* existed read with an empty scope.

**8. Rovo (sites with Rovo enabled).** Open Rovo chat → Agents → **Delegation advisor (Next)** and ask:
- *"Which work items in <PROJECT KEY> can we hand to an agent?"* or *"Is <KEY> ready for an agent?"*;
- *"Give me the agent brief for <KEY>"*: on the decided item you get the brief; on an undecided one, the refusal names the next step;
- *"The agent finished <KEY>. Record its run with this report:"* followed by a *Report back* section. Rovo asks you to confirm, then the run appears under *Agent run* in the Task Poker panel, waiting for another person's review.

The agent only repeats what the actions return. Its only write is `report-agent-run`.

**9. MCP from an external agent (Claude Code shown; any MCP client works).**
1. A site admin enables the tools once: *Atlassian Administration → your site → Connected apps → Agent Delivery Loop (Next) → Details → Tools → Enable tools*.
2. Add the server and sign in:
   ```bash
   claude mcp add --transport http adl-next https://mcp.atlassian.com/forge/b0634558-d5ca-4796-baff-1626e0caea74
   ```
   Then run `/mcp` in Claude Code, choose `adl-next` and sign in with your Atlassian account. If the sign-in page says *failed to retrieve client*, add the server with a pre-registered OAuth client instead (`--client-id <id> --callback-port <port>`).
3. Ask, in order: *"Use adl-next to list delegation candidates in <PROJECT KEY>"*, *"…get the agent brief for <KEY>"*, then *"…report this run on <KEY>:"* with a *Report back* section. The run shows in Jira as *Reported by the agent itself through Rovo or MCP*; tool names carry an environment suffix such as `_development`.

Steps 4 and 8–9 need a second account with Edit permission to see the review: the person a run is recorded as can't approve it.

## How it works

- **Deterministic scoring.** The AI-Fit engine (`src/aifit/engine`) is pure TypeScript with no Forge imports. It parses the description (ADF), extracts features and applies a weighted rubric. The same input always gives the same score, and every point is explained in the panel.
- **Pure domains, thin services.** Each feature keeps its rules in pure, unit-tested domain modules (`src/<feature>/domain*.ts`). Services read and write Jira and Forge storage; resolvers check permissions.
- **Event-driven background work.** A trigger on work item and issue link events plans jobs (`rescore`, `dependents`, `outcome`) and pushes them to a Forge async queue. The consumer retries 429/5xx with exponential backoff.
- **Blind voting.** Votes are stored per round in Forge storage. Until reveal, the server never returns other people's vote values.
- **Fail closed.** Missing or unreadable data never routes work to an agent: an unscored item is treated as risky, unreadable run or review data shows as *Needs attention*, and an unknown relay status is never read as completed. The hand-off gates (finalize, brief, dispatch) always re-score AI-Fit and never trust the stored `next.aifit.result`. A decision property that can't be updated stops a reopen or a clear, so the panel and the property never disagree.
- **Permissions.** Anything a person does runs `asUser()` and checks permissions: editing needs Edit permission, settings need a Jira admin. Task Poker and the AI-Fit panel cache a permission check for up to 60 seconds per user and work item. Only background jobs run as the app. Stored contracts are versioned and old shapes still read.
- **Runs, verdicts and hand-offs are kept by the app.** Work item properties can be written through the Jira REST API by anyone with Edit permission, so the app keeps its own copy of agent runs, review verdicts and the hand-off marker in Forge storage and reads that copy everywhere: the panels, the brief, the board, Rovo and the delivery stats. The properties are only the JQL index and are rewritten from the copy on every save. Data that exists only in a property shows as unverified and counts for nothing (a hand-off marker puts the card in Needs attention); a Jira admin can adopt what was stored before this change once, in Agent Delivery Loop settings (Next).
- **AI-Fit at the gates.** The hand-off gates re-score AI-Fit instead of trusting `next.aifit.result`.
- **Runs on Atlassian.** No external egress; all data stays in Jira and Forge storage.

## Develop

```bash
npm install
npm test            # unit tests, including golden fixtures for the scoring engine
npm run coverage    # coverage gates on the engine and every pure domain module (enforced)
npm run typecheck
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

```
src/
  aifit/engine/   pure scoring engine: adf → features → rubric → result (+ named file paths)
  aifit/          panel resolvers, one-click fixes, trigger planning, queue consumer
  poker/          Task Poker domain (state machine, lanes, guard, fit, evidence), storage, resolvers
  brief/          agent brief and hand-off
  dispatch/       hand-off marker
  run/            agent run results and the delegate-relay result.json parser
  review/         review sign-off
  outcome/        delivery outcomes and lane records
  ledger/         the app's own copy of runs, verdicts and hand-off markers (properties are only the index)
  board/          the Agent work state machine
  project/        Delegation board resolvers
  admin/          settings and demo data
  rovo/           Rovo agent actions and MCP tools
  frontend/       UI Kit entry points and components
  infra/          Jira REST and storage helpers
test/             unit tests and golden fixtures
```

After an intended rubric change, bump `RUBRIC_CODE_VERSION` in `src/aifit/engine/settings.ts`, run `npx vitest run -u` and review the JSON diff in `test/aifit/golden/`.

## Privacy

See [PRIVACY.md](PRIVACY.md) for what the app stores and how to remove it.

## License

[MIT](LICENSE)
