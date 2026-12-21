# Demo video script: Agent Delivery Loop (Next)

Target 4:30, hard limit under 5:00. Screen recording of the real app, with an English voice-over.
It shows one work item going around the whole loop: score, decide, hand off, run, review, track.

## Before recording

**Site and data**
- Record on the Rovo-enabled site, so the Rovo shot works.
- The app is installed there with a version that includes everything shown below.
- Create fresh demo data: *Jira settings → Apps → Agent Delivery Loop settings (Next) → Demo data → Create demo work items*. Wait about 10 s for the scores.
- *Create user registration form* must still have no acceptance criteria and no design link. Fresh demo data leaves it that way.
- *Retry the nightly export when the storage API returns 503* must have no decision yet.

**People**
- A second account with Edit permission, in a second browser profile. It casts the second vote and approves the run: the person a run is recorded as can't approve it.

**MCP**
- The MCP tools are enabled once by a site admin: *Atlassian Administration → Connected apps → Agent Delivery Loop (Next) → Details → Tools → Enable tools*.
- Claude Code is signed in to `adl-next` (README, step 9).
- Prepare a *Report back* text for the export item in a file, so it can be pasted without typing.

**Clipboard and screen**
- A `https://www.figma.com/...` link in the clipboard.
- Browser zoom 110–125%, bookmarks hidden, notifications off. Record at 1920×1080.
- Terminal font large enough to read.

## Shots

| Time | Screen | Action and voice-over (English) |
|---|---|---|
| 0:00–0:20 | Backlog of the demo project | "Coding agents can now take real work items. What nobody owns is the decision around them: can the agent take this one, with what limits, who checks the result, and did it land? Agent Delivery Loop puts that decision in Jira." |
| 0:20–0:45 | Project sidebar → **Delegation board (Next)** → *Work items* tab | "The Delegation board is a triage funnel. Every open work item gets an AI-Fit score and the next step: needs refinement, quick win, ready for an agent, or keep human. The payments migration is well written, but it touches card tokens, so it stays with a human." Hover the *Risky* tag once. |
| 0:45–1:30 | *Create user registration form* → **AI-Fit (Next)** | "AI-Fit explains the score with five criteria and shows what to fix, with the score you would get." **Add criteria**: fill one Given/When/Then line and save. "One click appends an acceptance criteria section…" **Link design**: paste the Figma link and save. "…and links the design. Now it's ready for an agent. Every change re-scores it in the background. The score is a rule set, not a language model, so it gives the same answer every time and explains every point." |
| 1:30–2:25 | *Retry the nightly export…* → **Task Poker (Next)** | "Readiness is half the decision. The team decides the rest together." **Start Task Poker**. Vote *Agent*, lane *Feature*, model *M*, reviewer *A person reviews the PR*. Switch to the second user and vote *Hybrid*. "Votes are blind: you see who voted, never what." Back as the first user: **Reveal votes**. "The reveal shows the votes next to the AI-Fit suggestion and each lane's track record. A lane guard stops risky work from going to an autonomous lane without a human reviewer." **Finalize decision**. |
| 2:25–2:50 | Same panel → **Hand off to agent** | "One click builds a self-contained brief for any agent: the task, its criteria, context, risks, the lane's rules and gates, and a report-back template." Scroll the brief briefly, then **Mark as dispatched**. |
| 2:50–3:25 | Terminal with Claude Code | "The agent doesn't even need the copy. Through the app's Rovo MCP server, Claude Code pulls the brief straight from Jira…" Ask: *"Use adl-next to get the agent brief for KEY"*. "…and when it's done, it reports its own run back." Ask: *"Report this run on KEY:"* and paste the prepared *Report back*. |
| 3:25–3:50 | Back in Jira, the export item, *Agent run* | Refresh. "The run is in Jira: status, gate results, files and pull request, marked as reported by the agent itself. A run is the agent's claim, never a sign-off." Switch to the second user: **Approve**. "Another person signs off. The one who recorded the run can't, and AI review never counts as approval." |
| 3:50–4:10 | Board → *Agent work* tab, then *Filters → Advanced search* | "The Agent work tab shows who acts next on everything handed off, and delivery outcomes show which lanes land right the first time." Run `nextTpDecision = "agent" AND nextTpReviewer = "human"`. "Every decision, run and outcome is a JQL field, so it works in filters and dashboards." |
| 4:10–4:25 | Rovo chat → Agents → **Delegation advisor (Next)** | Ask: *"Which work items in KEY can we hand to an agent?"* "The same answers are in Rovo, for anyone on the team." |
| 4:25–4:35 | Back to the Delegation board | "Agent Delivery Loop: know what to delegate, decide it together, and prove it landed. Built on Forge, and nothing leaves Atlassian." |

Replace `KEY` with the demo project key and the export item's key before recording.

## If time is short

Cut in this order:
1. The Rovo shot: the MCP shot already shows the same tools.
2. The JQL query: keep the *Agent work* tab.

Never cut the review sign-off: it closes the loop.

## Upload

- YouTube, visibility *Public* or *Unlisted*.
- Title: "Agent Delivery Loop — Codegeist 2026".
- Check that the length is under 5:00.
- Put the link in the Devpost submission.
