# Devpost submission draft

**Project name:** Agent Delivery Loop
**Tagline (≤ 200 chars):** Jira as the policy layer for AI coding agents: decide which work items an agent may take, in which lane, who signs off, and whether it landed right the first time.
**Category:** Apps for Software Teams
**Bonus prizes:** Rovo agent and Rovo MCP — tick them **only** once both are shown working on the Rovo-enabled Codegeist site and in the video. Not Teamwork Graph, not Marketplace.
**Built with:** Atlassian Forge, Forge UI Kit, Rovo agent, Rovo MCP, Jira Cloud REST API, Jira entity properties with JQL aliases, Forge Storage (KVS), Forge Events (async queue), TypeScript, Vitest

> Fill in before submitting: installation link, YouTube link, App ID. The app titles carry "(Next)" on the test site only to tell it apart from an older build installed next to it.

---

## Inspiration

Coding agents (Copilot coding agent, Claude Code, Rovo Dev, Devin) can now take real work items. They execute well. What nobody owns is the decision around them: *Can the agent take this one? With what limits? Who checks the result? Did it actually land, or did it come back as rework?* In our standups that was guesswork, and a vague or risky ticket handed to an agent costs more review time than it saves.

We wanted that decision to live in Jira, next to the work, made by the team, enforced by rules, and measured afterwards. Agent Delivery Loop does not run agents. It governs the hand-off, so it works with any of them.

## What it does

One loop, on one work item, from "is this ready?" to "did it land?":

1. **Score — AI-Fit.** Rates how ready a work item is for an agent (0–100) on five criteria: acceptance criteria, scope and size, context and links, dependencies, risk. Every point has a reason, every gap has a fix and a projected score (*"Fixing both raises the score to about 95"*). Two fixes are one click: append a Given/When/Then acceptance-criteria section, or link a design. Sensitive areas (payments, auth, personal data, migrations) are named and limit what the item can be.
2. **Decide — Task Poker.** The team votes blind on *human, agent or hybrid*, the **lane** (for example Tests, Docs, UI — each with its implementer, mode, model and verification gates), the model tier, token budget, iteration limit, and **who reviews**. The reveal shows the votes next to the AI-Fit suggestion and each lane's track record. A **lane guard** refuses to send a work item that touches a sensitive area, or has no score, to an autonomous lane without a human reviewer.
3. **Hand off — the agent brief.** One click builds a self-contained prompt: the task and its criteria, context, risks, the lane's working agreement and gates, and a *Report back* template. Copy it into any agent, or post it on the work item. The hand-off is recorded.
4. **Record the run.** Paste the agent's report (or a delegate-relay `result.json`) and the run is stored: status, summary, gate results, files, pull request. Files outside the lane are flagged. A run is the agent's own claim, never a sign-off.
5. **Review.** Another person approves or requests changes. The person who recorded the run cannot review it, AI review never counts as approval, and a newer run or a re-decide makes the verdict out of date.
6. **Track — Delegation board.** *Work items* is a triage funnel (Not scored → Needs refinement → Quick wins → Ready for an agent, plus Keep human) with the next step for every item. *Agent work* shows who acts next on everything handed off: waiting on you, with the agent, landed or rework. *Delivery outcomes* report first-time-right by option, AI-Fit band and lane, from Jira status history.

Every decision, run status and outcome is a JQL field:
```
nextTpDecision = "agent" AND nextTpLane = "tests" AND nextTpReviewer = "human"
nextAdlRunStatus = "needs-input"
nextAdlDelivered > 0 AND nextAdlRework = 0
```

**Rovo.** A read-only *Delegation advisor* agent answers "what can we hand to an agent in this project?", "is KAN-12 ready?" and "give me the brief for KAN-12" through four actions. The same four tools are exposed as a **Rovo MCP server**, so an external coding agent can pull its brief straight from Jira.

## Why the score is deterministic

AI-Fit is a rule set, not a language model, on purpose. A policy gate that decides whether a payments ticket may run autonomously should give the same answer every time, explain every point, and send no ticket text outside Atlassian. The LLM layer sits on top, through Rovo, reading the same explained results.

## How we built it

- **Forge, Runs on Atlassian.** UI Kit on four surfaces (two issue panels, a project page, an admin page), a Rovo agent and a Rovo MCP server. No external egress: data stays in Jira properties and Forge storage.
- **Pure domains, thin services.** Scoring, voting, lanes, the guard, the brief, runs, review, the board state machine and outcomes are pure TypeScript modules with no Forge imports. 679 unit tests, golden fixtures for the scoring engine and enforced coverage gates (99.6% of statements overall).
- **Event-driven.** A Jira trigger only plans jobs (re-score, re-score dependents when a blocker changes, rebuild outcomes) and puts them on a Forge async queue. The consumer drops deleted items and retries 429/5xx with backoff. Outcomes are rebuilt from status history, so a job can safely run twice.
- **Trust boundaries.** Everything a person does runs `asUser()` with a fresh permission check; only background jobs run as the app. Work item properties can be written by any editor through REST, so runs, review verdicts and hand-offs are kept in Forge storage and the properties are only their JQL index. Data found only in a property is shown as unverified and counts for nothing.
- **Fail closed.** No score, unreadable data, an unknown run status or a lane that changed since the decision never routes work to an agent. The hand-off gates re-score instead of trusting the stored result.
- **Blind voting.** Votes are kept per round in Forge storage; the server never returns other people's votes before the reveal.
- **Versioned contracts.** Stored properties and settings are versioned and every older shape still reads.

## Challenges we ran into

- **A score people trust.** An opaque number is ignored, so every point traces to a criterion, every gap to a fix, and every cap to a named risk.
- **Two risk rules that looked inconsistent.** The band is capped only from three sensitive areas, but one is enough for the lane guard to require a human reviewer. We now state both rules in the panel.
- **Evidence that can't be forged.** Moving runs and verdicts out of user-writable properties into app storage, while keeping them searchable with JQL.
- **Keeping votes blind** while polling for live progress, without the panel flickering.

## Accomplishments that we're proud of

- The whole hand-off — who, which lane, which limits, who signs off — is an explicit, searchable team decision instead of a standup guess.
- Separation of duties for agent work: the person who records a run cannot approve it.
- The loop closes: delivery outcomes show which lanes and readiness bands land first time right.

## What we learned

Delegating to an agent is not a model problem. It is a ticket problem, a policy problem and a review problem, and Jira is already where the team keeps all three.

## What's next for Agent Delivery Loop

- **Write tools for agents:** an MCP/Rovo tool for an agent to report its own run, and one to fetch the next ready item for its lane.
- **Calibration:** compare the AI-Fit score at hand-off (`nextAdlAiFitAtStart`) with first-time-right outcomes and tune the rubric from real data.
- **One-click accept** of the AI-Fit suggestion for clearly agent-ready items, keeping Task Poker for contested ones.
- **Teamwork Graph context** (linked pull requests, owners, goals) in the score and the brief.
- Marketplace listing.

---

**Testing instructions for judges:** copy the *Install* and *Testing instructions* sections of the README, with the installation link filled in. Mention that creating demo data needs a Jira admin (one button on the settings page).
