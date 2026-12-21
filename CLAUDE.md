# Agent Delivery Loop — Next

Forge app for Jira Cloud (UI Kit, TypeScript). The post-Codegeist line of Agent Delivery Loop: it implements [docs/ROADMAP.md](docs/ROADMAP.md). Talk to the user in Polish; code, comments, commits and docs are in English.

## Two apps, one site — keep them apart

- This repo is **Agent Delivery Loop Next** (Forge app `b0634558-…`, GitHub `dawidglosny/agent-delivery-loop-next`, private).
- The Codegeist version is a different app and repo (remote `codegeist`). Never push to it, deploy it or change its files from here.
- Both are installed on `dg-codegeist2026.atlassian.net`, project **KAN**. To avoid collisions, everything this app stores in Jira is namespaced:
  - issue properties start with `next.` (`next.aifit.result`, `next.taskpoker.decision`, `next.adl.outcome`);
  - JQL aliases start with `next` (`nextAiFitScore`, `nextTpDecision`, `nextAdlDelivered`…);
  - module titles end in `(Next)`.
  Any new property or alias follows the same rule.

## Architecture

- `src/<feature>/domain*.ts` (and `src/aifit/engine`, `src/poker/domain`) — pure logic, **no Forge imports**, fully unit-tested. New rules go here first.
- `src/<feature>/service.ts` — Jira/KVS reads and writes through `src/infra`.
- `src/<feature>/resolvers.ts` — UI Kit resolvers; `src/frontend` — UI Kit surfaces and components.
- Background work: Jira trigger → `src/*/events.ts` plans jobs → Forge queue `ai-fit-jobs` → `jobs.ts` (kinds `rescore`, `dependents`, `outcome`).
- Features: `aifit` (score), `poker` (decide), `brief` (hand off), `outcome` (track), `project` (Delegation board), `admin` (settings + demo data), `rovo` (Rovo agent actions / MCP tools — no Rovo on the test site, so they are untested live).

## Rules

- Anything a person does runs `asUser()` and checks permissions (edit needs Edit permission, settings need Jira admin). Only background jobs run as the app.
- No external egress. Data stays in Jira properties and Forge storage.
- Never log description text, prompts, briefs or LLM output. Hash account IDs used in KVS keys.
- Stored contracts (issue properties, settings) are versioned and backward-compatible: old shapes must still read.
- Explainable: every score, cap, suggestion and route carries its reason in the UI.
- Fail closed: when data is missing or a rule cannot be evaluated, do not route work to an agent.

## Gates (all must pass before a commit)

```bash
npm test
npm run typecheck
forge lint
```

The engine has a coverage gate (`npm run coverage`). Domain changes come with tests; contract changes come with a test that old stored data still reads.

## Deploy and test

- `forge deploy -e development` is fine to run. If it reports new scopes or egress, stop: the user runs `forge install --upgrade` in their own terminal.
- Never `forge register`, never accept terms, never deploy to staging or production, never touch app installs — those are the user's.
- Test live on KAN in the in-app browser (the user is signed in; treat the session as theirs). Do not change admin settings or delete work items without asking.

## Git

- `git pull --ff-only` before starting and before committing.
- Commit and push only when the user asks; one slice per commit. End commit messages with the `Co-Authored-By` line the session gives you.
