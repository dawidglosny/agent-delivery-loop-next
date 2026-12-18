# Demo video script (target 3:45, hard limit under 5:00)

**Before recording**
- Fresh demo data: Jira settings → Apps → AI-Fit settings → Create demo work items in the demo project. Wait ~10 s.
- On *Create user registration form*: no acceptance criteria, no design link (fresh from demo data).
- Have a Figma link in the clipboard.
- Browser zoom 110–125%, hide bookmarks, close notifications. Record at 1920×1080.
- Second browser profile (or a teammate) logged in as another user, to show a second vote.

| Time | Screen | Voice-over (English) |
|---|---|---|
| 0:00–0:20 | Backlog of the demo project | "Our team hands more and more work to AI coding agents. But every time, it's the same questions: is this ticket good enough for an agent? Which model, what budget? And who reviews the result? Agent Delivery Loop answers them inside Jira." |
| 0:20–0:50 | Project sidebar → **Delegation board** | "This is the Delegation board. Every open work item gets an AI-Fit score and lands in a group: ready for an agent, quick wins, keep human, needs refinement. The payments migration is well written, but it touches card tokens, so the risk cap keeps it out of the agent-ready group." Click the group filters once. |
| 0:50–1:50 | Open *Create user registration form* → **AI-Fit** panel | "Let's open a quick win. AI-Fit explains the score with five criteria — acceptance criteria, scope, context, dependencies and risk — and shows what to fix and what score we would get." Click **Add criteria**, fill one Given/When/Then line, save. "One click appends a proper acceptance criteria section to the description…" Score goes up. Click **Link design**, paste Figma link, save. "…and links the design. Now it's agent-ready. Every change to the ticket re-scores it automatically in the background." |
| 1:50–3:00 | **Task Poker** panel | "Readiness is only half of the decision. Task Poker lets the team decide together." Start session; vote *Agent*, model tier *Medium*, reviewer *Human*. Switch to second user, vote *Hybrid*. "Votes are blind: you see who has voted, never what." Reveal. "After the reveal we see the distribution next to the AI-Fit suggestion." Finalize with a note. "The decision — agent, medium model, human review — is now stored on the work item." Point at the panel title. |
| 3:00–3:25 | Filters → Advanced search | Type `nextTpDecision = "agent" AND tpReviewer = "human"`, then `nextAiFitScore >= 80`. "Because scores and decisions are searchable with JQL, they work in filters, dashboards and reports." |
| 3:25–3:40 | Jira settings → Apps → **AI-Fit settings** | "Admins can tune thresholds, weights, issue types and fields, and create demo data in one click." |
| 3:40–3:55 | Back to the Delegation board | "Built on Forge, it runs entirely on Atlassian — the scoring engine is deterministic and fully tested. Agent Delivery Loop: know what to delegate, fix what's missing, and decide together who's accountable." |

**If Rovo becomes available:** insert 0:30 before the closing shot — Rovo chat → Delegation advisor → "Which work items in TP can we hand to an agent?" — and tick the Rovo bonus on Devpost.

**Upload:** YouTube, visibility *Public* or *Unlisted*, title "Agent Delivery Loop — Codegeist 2026". Check the length is under 5:00.
