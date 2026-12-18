# Roadmap

Agent Delivery Loop today is the MVP of a bigger idea: **shared delegation governance on the board the team already plans on.** Agents run wherever they run — a developer's terminal, CI, a cloud sandbox. What teams are missing is not another local runner, but one place where PMs, leads, QA and engineers agree which work is ready, how it should be delegated, who signs off, and whether it actually paid off.

## Where we are: the MVP loop (Codegeist 2026)

The full loop works end to end inside Jira, with no external egress. Every action a person takes runs with their own Jira permissions, and one-click demo data (label `demo-adl`) lets anyone verify it on a clean site.

1. **Score** — AI-Fit rates every work item 0–100 on how ready it is for an agent, explains each gap, caps high-risk domains (payments, auth, personal data, migrations) and fixes common gaps in one click. Empty items show an empty state instead of a misleading score.
2. **Decide** — Task Poker: the team votes blind on human, agent or hybrid, with model tier, budget, iteration limit and reviewer. Human work gets a normal story-point estimate.
3. **Hand off** — the agent brief turns the decision into a self-contained task (goal, acceptance criteria, constraints, reviewer) that can be copied or added to the work item. It also ships as a Rovo action and Rovo MCP tool.
4. **Track** — delivery outcomes (delivered, reopened, reworked) are recorded per item and shown on the Delegation board as first-time-right rates by option and AI-Fit band. Decisions and outcomes are JQL-searchable (`nextTpDecision`, `nextTpReviewer`, `nextTpStoryPoints`, `nextAdlDelivered`, `nextAdlRework`…).

## Next: lanes with guardrails

Today "agent" is a single option. Real teams split work by risk and specialty, while keeping Jira as the policy layer.

- **Lanes with fail-closed rules.** Admins define named lanes — `feature`, `tests`, `ui`, `docs` — each bound to an implementer profile (Claude Code, Codex, Cursor, Copilot, Rovo Dev…) with model and mode settings and verification gates. Items that touch any sensitive domain (or are risk-capped) cannot be routed to an autonomous lane without an explicit human reviewer. The lane is searchable as `nextTpLane`. *Status: lane settings are in (admin page, defaults `feature`, `tests`, `ui`, `docs`), and Task Poker votes and decisions carry a lane, with the risk rule (any one sensitive domain, the AI-Fit risk cap or no score) enforced at vote and finalize. A decision whose lane was removed, changed mode or now fails the rule is shown as not ready to hand off. The hand-off gates (finalize and the brief) re-score a stale AI-Fit result first and refuse an autonomous lane with AI review when it cannot be scored. Briefs are lane-aware (see below).*
- **Lane-aware briefs.** Briefs embed the lane's gates, scope boundaries and expected report format, so the agent needs no chat history. *Status: done. The brief has a Lane section (implementer, mode and how to work, model, gates as a checklist, admin-defined scope) and a Report back template; decisions without a lane get supervised wording. Gates and scope are read live, so changing them applies to the next brief without a re-decide.*
- **Evidence-based routing.** The orchestrators we looked at leave routing to the user. We combine AI-Fit bands with recorded outcomes to suggest a lane with its track record: *"tests lane: 4 delivered, 0% rework."* *Status: done. Outcomes record the lane and its mode (`next.adl.outcome`, additive). Task Poker shows each lane's track record and scope, and after reveal an evidence line that ranks lanes only with at least 5 deliveries each in their current mode, preferring the item's AI-Fit band. It never suggests an autonomous lane the guard would block, and it never prefills the decision. A risky item in an autonomous lane gets a warning in Task Poker, on the board and in the brief. The board shows outcomes by lane.*

## Then: closed-loop reporting and review gates

- **Structured run results.** Agents or orchestrators report a typed result — status (`completed`, `failed`, `timeout`, `stalled`, `needs-input`), summary, touched files, pull request — into an *Agent run* view next to the decision. *Status: done (first version). A person with Edit permission records what the agent reported back, in an Agent run section under an agent or hybrid decision; pasting the brief's Report back fills the form. Results live in `next.adl.runs` (up to 10 runs, size-capped, the oldest dropped first), belong to the decision they were recorded for, and are labelled as the agent's own report, not a review sign-off. The latest status is searchable as `nextAdlRunStatus`, shown on the board and mentioned by the Rovo delegation action. Pull request links must be https and are never fetched. Agents writing results directly comes with the pull-based tools (Later). A [delegate-skills](https://github.com/amElnagdy/delegate-skills) `result.json` (`delegate-relay.result.v1`) can be pasted too: the relay's status (an unknown status is never read as completed; the worse of the relay's and the agent's own status wins), the final report and the working-tree files fill the form, and the run says it was pasted from that result. Local paths, cost and stderr stay out of Jira. Mapping lanes to delegate implementers is Later.*
- **Review sign-off as a first-class step.** Tie pull requests to the decision and record the reviewer's approval, so rework is measured explicitly instead of inferred from reopened statuses. *Status: done (first version). A person with Edit permission, never the one who recorded the run, approves or requests changes on the latest completed run of the current decision. Verdicts live in `next.adl.reviews` (history kept, size-capped) and carry the run and its pull request link. The review state is always computed: a newer run or a re-decide makes a verdict out of date. AI review never counts as approval, and a verdict never moves the work item. Delivery outcomes count rework once per item: reopened after Done, or changes requested in review (read from the verdicts, so `next.adl.outcome` is unchanged). No JQL alias for verdicts yet.*
- **The board as a state machine.** Columns that mirror agent work — *Ready for agent → Dispatched → In review → Landed / Rework* — with swimlanes per lane. *Status: done (first version). An Agent work tab next to the table, read-only. Every column is derived (decision, lane rules, runs, reviews, delivery outcome, Jira status), first match wins: Done → Landed; reopened or changes requested → Rework; unreadable data, a blocked lane or a run that needs a person → Needs attention; a completed run → In review; a hand-off → Dispatched; otherwise Ready. Each card says why it is there. The hand-off is recorded in `next.adl.dispatch` when the brief is added as a comment or marked as dispatched. Landed covers work items done in the last 14 days, from a separate search.*

## Later: orchestrator integrations, calibration and scale

- **Pull-based MCP / Rovo tools.** Fetch the next ready item for a lane, pull its brief and report the run result, without giving agents repository credentials or merge rights through Jira.
- **AI-Fit calibration.** Compare readiness scores at decision time (already stored as `nextAdlAiFitAtStart`) with outcomes, to tune thresholds and catch false positives.
- **Team analytics and opt-in drafting.** Cost, rework and first-time-right by lane, model tier and AI-Fit band; optional, admin-gated AI drafting of acceptance criteria and briefs.
- **Lane-vs-task fit.** A structured check that a task fits its lane (for example, a tests lane whose task changes production code), from lane kinds and detected paths, instead of free-text heuristics.
- **Marketplace listing.**

## Principles we keep

- **Jira decides, agents execute.** The app never runs code or holds repository credentials.
- **Humans land the work.** The reviewer, not the agent, owns the merge and the sign-off.
- **Explainable over clever.** Every score, cap and route shows why.
- **Data stays in Jira.** Entity properties and Forge storage, no external services unless the team opts in.
