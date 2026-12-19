# Agent Delivery Loop — Next

> Working copy for the post-Codegeist roadmap ([docs/ROADMAP.md](docs/ROADMAP.md)): lanes, routing from outcomes, agent run results. It is a separate Forge app (titles end in "(Next)", issue properties start with `next.`, JQL aliases with `next…`), so it can run next to the Codegeist version on the same site for comparison. The Codegeist version lives at https://github.com/dawidglosny/agent-delivery-loop.

A Forge app for Jira Cloud that helps a software team decide **which work items to hand to an AI coding agent, how, and who reviews the result**. Built for Codegeist 2026 (Apps for Software Teams).

One app, four surfaces:

| Surface | Where | What it does |
|---|---|---|
| **AI-Fit** | Work item → context panel | Scores readiness for an AI agent (0–100) on five criteria, lists the gaps, and fixes the two most common ones in one click (append acceptance criteria, link a design). Re-scores automatically when the work item changes. |
| **Task Poker** | Work item → context panel | The team votes blind on *human / agent / hybrid*, **lane** (for agent and hybrid), model tier, token budget, iteration limit and **who reviews**. An autonomous lane on a work item that touches a sensitive domain (payments, auth…), is risk-capped or is unscored needs a human reviewer. Each lane shows its scope and track record from delivered work (*4 delivered, 0% rework*; fewer than 5 deliveries are not compared), and a risky item in an autonomous lane gets a warning. Reveal, see the distribution, the AI-Fit suggestion and the lane evidence (a hint, never the decision), finalize. The decision is stored on the work item and searchable with JQL (`nextTpLane = tests`). *Hand off to agent* builds the agent brief: the decision, the lane (implementer, mode and how to work, model, verification gates as a checklist, scope), the task, context, risk and a *Report back* template (status `completed`, `failed`, `timeout`, `stalled` or `needs-input`) that the person handing off adds as a comment. When the agent reports back, *Record run result* stores its status, summary, gate results, files and pull request in an *Agent run* section under the decision (paste the report, or a delegate-relay `result.json`, to fill the form; the person still checks and saves it). Run results are the agent's own report, not a review sign-off; search the latest with `nextAdlRunStatus = "needs-input"`. Another person with edit permission (never the one who recorded the run) can *Approve* or *Request changes* on the latest completed run; a newer run or a re-decide makes the verdict out of date. A verdict never changes the work item's status. |
| **Delegation board** | Project → app page | All open work items grouped into *Ready for an agent*, *Quick wins*, *Keep human*, *Needs refinement* and *Not scored yet*, with score, gaps, projected score, the team's decision (a *Risky* tag marks a risky item in an autonomous lane) and the last agent run with its review state. The *Agent work* tab shows decided agent and hybrid work as a read-only state machine by lane: *Ready for agent → Dispatched → In review → Landed / Rework*, plus *Needs attention*, each card with the reason it is there. *Delivery outcomes* show first-time-right rates by option, AI-Fit band and lane; rework is a reopen after Done or changes requested in review, counted once per item. |
| **AI-Fit settings** | Jira settings → Apps | Thresholds, criterion weights, issue types, story points and acceptance-criteria fields, design domains, agent lanes (implementer, mode, kind, model, verification gates, scope, autonomous or supervised), and a button that creates demo work items. |

It also ships a **Rovo agent** ("Delegation advisor") and the same three actions as **Rovo MCP tools**.

## Install

1. Open the installation link: **`<INSTALL_LINK>`**
2. Pick your Jira Cloud site and approve the permissions.
3. As a Jira admin, open **Settings (gear) → Apps → AI-Fit settings**, choose a project in *Demo data* and click **Create demo work items**. This creates six work items labelled `demo-adl`, scores them in the background (a few seconds) and links one as blocked by another.

The app needs a Jira Software project (company-managed or team-managed). It works without changing any settings.

## Testing instructions (about 10 minutes)

**1. Delegation board.** Open the demo project and choose **Delegation board** in the project sidebar (under *Apps* on team-managed projects). You should see the six demo items in groups. Use the group buttons to filter. "Score N unscored" scores existing work items that have never been scored.

Expected bands for the demo items (default settings: Agent-ready ≥ 80, Ready with gaps 60–79):

| Work item | Band | Why |
|---|---|---|
| Retry the nightly export when the storage API returns 503 | Agent-ready | Clear criteria, small scope, context links |
| Create user registration form | Ready with gaps | No acceptance criteria, no design link |
| Migrate card payments and stored tokens… | Ready with gaps, **risk-capped** | Payments and credentials: the risk cap stops it from being agent-ready |
| Improve dashboard performance | Keep human | Vague, large, no criteria |
| Export the usage report as CSV | Agent-ready | Linked as blocked by the retry work item; the Dependencies criterion shows it |
| Fix the wrong currency symbol on the pricing page footer | Agent-ready | Small, precise bug fix |

**2. AI-Fit panel.** Open *Create user registration form*. In the work item's right-hand context area open **AI-Fit**. It shows the score, the five criteria and the gaps with a projected score.
- Click **Add criteria**, replace the `<…>` placeholders with real text (for example `- Given a new email, when I submit, then an account is created`) and save. The description gets an *Acceptance criteria* section and the score goes up.
- Click **Link design**, paste any `https://www.figma.com/...` link and save. The link appears under *Web links* and the score goes up again.
- Edit the description by hand (for example delete the criteria). The score is recalculated in the background within a few seconds; reopen the panel to see it.

**3. Task Poker.** In the same work item open **Task Poker** and click **Start session**.
- Pick an option (Human / Agent / Hybrid), adjust model tier, budget, iterations and reviewer, and vote. Other voters see only *Voted*, never the value.
- Click **Reveal**: the distribution and the AI-Fit suggestion appear. Click **Finalize** (optionally with a note).
- The panel title shows the decision (for example *Agent · M · Human review*). **Reopen** and **Cancel and clear decision** are available afterwards.

**4. JQL.** In *Filters → Advanced search*, try:
```
labels = demo-adl AND aiFitScore >= 80
labels = demo-adl AND aiFitBand = "hybrid"
tpDecision = "agent" AND tpReviewer = "human"
```

**5. Settings.** In **AI-Fit settings**, change a threshold or a weight and save. Scores are recalculated with the new rubric version when a work item is next opened or changed. In *Agent lanes*, add or edit a lane; lane changes never start a new rubric version. Lanes saved before the *Scope* field existed (lanes v1) read with an empty scope: add one by hand if you want it in the brief. A lane's *Kind* (Any work, Tests only, Docs only, UI and its tests) turns on the lane-fit warning: Task Poker, the decision, the brief and the board warn when the work item names files outside that kind, and a run shows the files it changed outside it. It is a warning only, never a block. Lanes saved before *Kind* existed get one for the default keys (tests, docs, ui); every other lane reads as *Any work*.

**6. Rovo (sites with Rovo enabled).** Open Rovo chat → Agents → **Delegation advisor** and ask *"Which work items in <PROJECT KEY> can we hand to an agent?"* or *"Is <KEY> ready for an agent?"*. The agent only repeats what the app's actions return and never changes work items. The same actions are exposed as Rovo MCP tools under *Agent Delivery Loop*.

## How it works

- **Deterministic scoring.** The AI-Fit engine (`src/aifit/engine`) is pure TypeScript with no Forge imports: it parses the description (ADF), extracts features and applies a weighted rubric — C1 Acceptance criteria, C2 Scope and size, C3 Context and links, C4 Dependencies, C5 Risk and sensitivity. Risk domains (payments, auth, personal data, migrations…) cap the band. The same input always gives the same score, and every point is explained in the panel.
- **Event-driven re-scoring.** A trigger on work item and issue link events plans jobs (only relevant field changes count; status changes re-score dependents) and pushes them to a Forge async queue. The consumer retries 429/5xx with exponential backoff.
- **Searchable results.** Scores and decisions are stored as work item entity properties and indexed with JQL aliases (`nextAiFitScore`, `nextAiFitBand`, `nextTpDecision`, `nextTpLane`, `nextTpReviewer`, `nextAdlRunStatus`, …).
- **Blind voting.** Votes are stored per round in Forge storage. Until reveal, the server never returns other people's vote values. The decision property is written before the session is marked decided.
- **Permissions.** Reads and writes on behalf of the user use `asUser()`, so the app never shows or changes what the user cannot. Editing is limited to users with Edit permission; settings to Jira admins.
- **Runs on Atlassian.** No external egress; all data stays in Jira and Forge storage.

## Develop

```bash
npm install
npm test            # 148 unit tests, including golden fixtures for the scoring engine
npm run coverage    # engine ≥ 95%, poker domain ≥ 90% (enforced)
npm run typecheck
forge lint
forge deploy -e development
forge install -e development --site <your-site>.atlassian.net --product jira
```

```
src/
  aifit/engine/   pure scoring engine: adf → features → rubric → result
  aifit/          panel resolvers, one-click fixes, trigger planning, queue consumer
  poker/          Task Poker domain (state machine, aggregation, view), storage, resolvers
  project/        Delegation board resolvers
  admin/          settings and demo data
  rovo/           Rovo agent actions and text formatting
  frontend/       UI Kit entry points and components
  infra/          Jira REST and storage helpers
test/             unit tests and golden fixtures
```

After an intended rubric change, bump `RUBRIC_CODE_VERSION` in `src/aifit/engine/settings.ts`, run `npx vitest run -u` and review the JSON diff in `test/aifit/golden/`.

## Privacy

See [PRIVACY.md](PRIVACY.md) for what the app stores and how to remove it.
