# Devpost submission draft

**Project name:** Agent Delivery Loop
**Tagline (≤ 200 chars):** Know which Jira work items are ready for an AI coding agent, fix what's missing in one click, and let the team decide together how it gets delivered — and who reviews it.
**Category:** Apps for Software Teams
**Bonus prizes:** none checked for now (Rovo agent and Rovo MCP are in the app; tick them only if we can show them working on a Rovo-enabled site in the video)
**Built with:** Atlassian Forge, Forge UI Kit, Jira Cloud REST API, Forge Storage (KVS), Forge Events (async queue), Jira entity properties, TypeScript, Vitest

---

## Inspiration

Teams now hand real work to AI coding agents, but the handoff is guesswork. A vague ticket wastes tokens and review time; a ticket touching payments should not go to an agent unreviewed at all. We kept having the same conversation in standups: *"Can the agent take this one? With which model? Who checks the PR?"* We wanted that decision to live in Jira, next to the work item, and be repeatable.

## What it does

**AI-Fit** scores every work item from 0 to 100 on how ready it is for an AI agent, using five explainable criteria: acceptance criteria, scope and size, context and links, dependencies, and risk. It lists the gaps with a projected score, and fixes the two most common ones in one click: it appends a Given/When/Then acceptance-criteria section to the description, or links the design. Risky domains (payments, auth, personal data, migrations) cap the band, so a well-written payments ticket is still flagged for a human. The score updates by itself whenever the work item changes.

**Task Poker** turns the decision into a quick team ritual. Everyone votes blind on *human, agent or hybrid*, plus model tier, token budget, iteration limit and — the part teams forget — who reviews the result. After the reveal the team sees the distribution next to the AI-Fit suggestion and finalizes. The decision is saved on the work item and is searchable with JQL (`nextTpDecision = "agent" AND tpReviewer = "human"`).

**Delegation board** is a project page that groups all open work into *Ready for an agent*, *Quick wins* (one fix away), *Keep human*, *Needs refinement* and *Not scored yet*, so sprint planning starts from a delegation plan rather than a flat backlog.

**AI-Fit settings** let a Jira admin tune thresholds, weights, issue types and fields, and create demo data in one click.

## How we built it

- **Forge, Runs on Atlassian.** UI Kit for all four surfaces, no external egress; data stays in Jira and Forge storage.
- **A pure, deterministic scoring engine.** The engine has no Forge imports: ADF → features → weighted rubric → result. That made it testable with golden fixtures (148 unit tests in total, coverage enforced at 95% for the engine) and means the same ticket always gets the same, fully explained score.
- **Event-driven re-scoring.** A Jira trigger plans jobs only for relevant field changes (and re-scores dependents when a blocker changes status), pushes them to a Forge async queue, and the consumer retries 429/5xx with exponential backoff.
- **Searchable results.** Scores and decisions are Jira entity properties indexed with JQL aliases (`nextAiFitScore`, `nextAiFitBand`, `nextTpDecision`, `nextTpReviewer`…).
- **Fair blind voting.** Votes are stored per round in Forge KVS, and the server never returns other people's vote values before the reveal. The decision is written to the work item before the session is marked decided, so the two never disagree.
- **Least privilege.** Everything that reads or changes a work item runs `asUser()`, editing requires Edit permission, and settings require Jira admin.
- **Rovo-ready.** The app ships a *Delegation advisor* Rovo agent and the same three actions as Rovo MCP tools.

## Challenges we ran into

- Making a score people trust. An opaque number gets ignored, so every point had to be traceable to a criterion and every gap had to come with a fix and a projected score.
- Appending to the description safely: the issue view keeps its own copy of the description, so we refresh the view after the app writes, otherwise a later manual save would overwrite the new acceptance criteria.
- Keeping votes truly blind while polling for live progress, without the panel flickering.

## Accomplishments that we're proud of

- One click takes a typical story from "ready with gaps" to "agent-ready", and the team can see exactly why.
- The whole delegation decision, including the reviewer, is now a JQL field the team can report on.
- A scoring engine with golden tests that we can change confidently.

## What we learned

The hard part of delegating to AI agents isn't the agent, it's the ticket — and the review. Making both explicit changed how we plan.

## What's next for Agent Delivery Loop

- Agent Review: link the agent's pull request back to the decision and track whether the chosen reviewer signed off.
- Optional AI drafting of acceptance criteria.
- Team-level stats: how many delegated items needed rework, by model tier and AI-Fit band.
- Marketplace listing.

---

**Testing instructions for judges:** copy the *Install* and *Testing instructions* sections of the README, with the installation link filled in.
