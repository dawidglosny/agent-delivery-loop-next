# Demo video script: Agent Delivery Loop

**Length:** 4:29 (final edit), hard limit 4:50.
**Built with:** Remotion. Real screen recordings of the app on `one-atlas-a2k6r.atlassian.net`, project **TD (Tally Dev)**, framed by a few motion scenes. English voice-over (ElevenLabs, voice *Roger*) and small burned-in captions.

## Where this comes from

This version combines two inputs.

**A simulated judge panel.** Six judges: Forge engineer, Jira/Rovo PM, ADS designer, engineering-manager customer, AI-agent expert and developer advocate.

**A reference demo.** *Token Lens*, a fellow Codegeist entry.

### What the judges asked for

1. Problem, audience and "Forge app" in the first 15 s, and real Jira on screen by then.
2. One loop diagram, then a chapter strip that stays on screen, with one new concept per step.
3. The differentiators, shown rather than told:
   - Jira **refuses** an undecided hand-off.
   - The **lane guard** blocks risky routing.
   - A run is a **claim**, and a **different person** signs off.
4. Readable, labelled Rovo (`rovo:agent`) and MCP (`rovo:mcp`) shots. They are two separate bonus prizes.
5. The loop closes on the **same** work item: it lands, it is searchable in JQL, and we show how it is built.
6. Every claim about the app is real footage. Remotion only frames it.

### What we take from the reference demo

- Motion scenes built from the app's own visual language: light ADS colours and cards that appear one by one.
- The "old way, struck through" opening.
- A three-column architecture and privacy scene: *stored in Jira* versus *never leaves*.
- A short end card with three chips.

### What we avoid from it

- About 40 % motion graphics.
- Real footage shown small and unreadable.
- A 15 s end-card hold.
- No voice.

### What we learned from the first cut (21 Dec)

The recordings were shrunk into small browser frames next to big titles, and the Jira text could not be read. In this version the real footage fills the frame in a card under the chapter strip (browser chrome and the Claude extension overlay cropped away), and we use zooms instead of frames.

## Story in one line

A coding agent asks Jira for work and is told "not yet". The team scores the item, decides with limits, and hands it off. The same agent then gets its brief, reports back, a teammate signs off, and the item lands. Everything is searchable, in Rovo too, and nothing leaves Atlassian.

## Hero items (fresh copies, created just before recording)

The rehearsal used TD-7 and TD-8, so the video uses fresh copies with the same text.

| Key (expected) | Copy of | State before recording | Used in |
|---|---|---|---|
| **TD-11** | TD-8 *Retry failed webhook deliveries with exponential backoff* | AI-Fit 100, no decision | Decide → Hand off → Run → Review → Landed |
| **TD-12** | TD-7 *Add a password strength meter to the sign-up form*, **original** description (no criteria, no design link) | AI-Fit 72, 2 gaps | Score |
| **TD-13** | TD-3 *Migrate card payments and stored tokens to the new payment provider* | Scored, sensitive domain, no decision | Cold open (refused: no decision yet), Lane guard |

Background items stay as they are: TD-3 (decided, Risky), TD-5 (awaiting review), TD-4 (52, needs refinement), TD-1 (landed), TD-2, TD-6, TD-7, TD-8, TD-9 and TD-10.

If Jira assigns other keys, replace them everywhere: the prompts, the JQL and the captions.

## Visual rules

- **Footage fills the frame** in a card below the chapter strip, fitted to the clip's aspect ratio. Record the browser page area at 1920×1080 or larger, browser zoom 125 %. Crop away the browser chrome and the Claude extension overlay but keep the Jira top bar: it proves the app is native.
- **Split screens** are 2 × 960 px. Record each side with a narrow window (about 960 px wide), so the panels lay out for that width instead of being shrunk.
- **Zooms:** 1.4–2×, eased in over 0.5 s, held at least 2 s, with a soft dimming mask around the target.
- **Captions:** burned in, small (27 px, white on a dark box at the bottom, 2 lines at most), identical to the voice-over.
- **Overlays:** neutral (ADS blue `#0C66E4` or dark neutral `#172B4D`), never red, yellow or green, and one at a time.
- **Text on screen:** at least 28 px, on screen at least 2 s.
- **Terminal:** light theme, font 20 pt or larger, clean prompt.
- **Speed:** typing, form filling and waits run at 2–4×. Never speed up a moment the voice-over talks about. A short honest spinner is fine.
- **Motion scenes:** about 45 s in total (title, problem, loop, architecture, end card). Everything else is real footage.
- **Audio:** voice-over at 130–140 words per minute (ElevenLabs, *Roger*). Music only under the title and end cards, at -25 dB or lower.
- **Naming:** say "Agent Delivery Loop". On first sight, a small caption: "(Next) = this build's module label".

## Overlay components (Remotion)

| Component | Purpose |
|---|---|
| `ChapterStrip` | Top-left: Score · Decide · Hand off · Run · Review · Landed. The current step is lit and done steps are ticked. Shown from 0:38 to 4:05. |
| `ModuleTag` | Top-right chip naming the Forge module on screen, e.g. `jira:issueContext`. |
| `Zoom` | Region zoom plus a dimming mask on a clip. |
| `LowerThird` | Who is acting ("Facilitator · Dawid", "Teammate · Mega", "Agent · Claude Code"), or one new term. |
| `Callout` | One short line pinned near the target, e.g. "Fail closed". |
| `Captions` | Generated from the voice-over lines and their measured durations. |

## Scenes

Times are the final edit. The **VO** column is the exact voice-over text: generate the voice from it and keep the captions identical.

### 0 · Title — 0:00–0:04 (motion)
- **Screen:** light grid background, logo, **Agent Delivery Loop**, then "Decide what AI coding agents may take, inside Jira", then chips *Forge app for Jira · Rovo agent · Rovo MCP server*.
- **VO:** none, or a short sting.

### 1 · Cold open — 0:04–0:12 (real terminal)
- **Screen:** Claude Code. Prompt: `Use adl-next to get the agent brief for TD-13.` The answer refuses because there is no team decision yet and points to Task Poker. (TD-13, not TD-11: TD-11 was already decided when the terminal shots were re-recorded.)
- **Layer:** `LowerThird` "Agent · Claude Code, via the app's MCP server". `Zoom` on the refusal line. `Callout` "No decision, no brief".
- **VO:** "A coding agent just asked Jira for its next task. Jira said no: the team hasn't decided yet."

### 2 · Problem — 0:12–0:28 (motion over the blurred TD backlog)
- **Screen:** four question cards appear one by one: *Can an agent take this? · With what limits? · Who checks the result? · Did it land?* Under each, today's answer is struck through: *a guess in chat · whatever the prompt said · whoever is free · nobody tracks it*.
- **Layer:** `LowerThird` "For software teams already handing tickets to Copilot, Claude Code or Rovo Dev".
- **VO:** "Coding agents can take real work items now. What nobody owns is the decision around them. Can an agent take this one? With what limits? Who checks the result? Did it land? Today, that's a guess in a chat thread."

### 3 · Loop — 0:28–0:38 (motion)
- **Screen:** six steps light up in turn: Score → Decide → Hand off → Run → Review → Landed. A TD-11 card travels along them. Then the row shrinks into the `ChapterStrip`.
- **VO:** "Agent Delivery Loop is a Forge app that puts that decision in Jira. Let's take one work item all the way round."

### 4 · Board — 0:38–0:54 (real, Dawid)
- **Screen:** TD → **Delegation board (Next)**, *Work items* tab. Show the intro, then the funnel tiles, then TD-3's **Risky** tag (hover, hold 3 s).
- **Layer:** `ModuleTag` `jira:projectPage`. Caption "(Next) = this build's module label". `Zoom` on the tiles, then on the Risky tag.
- **VO:** "The Delegation board gives every open work item one next step: fix it, decide it, or keep it human. This payment migration is well written, but it touches card tokens, so a person stays in the loop."

### 5 · Score — 0:54–1:24 (real, Dawid) · strip: Score
- **Screen:** TD-12 → **AI-Fit (Next)**.
  1. 72 and 2 gaps.
  2. **Add criteria**: replace the template with one Given/When/Then line → **Append to description**.
  3. **Link design**: paste the Figma link.
  4. Re-score, then hold on *No gaps found. Ready to delegate.*
- **Layer:** `ModuleTag` `jira:issueContext`.
  - Zooms in turn: score and band → one criterion with its reason → "Fixing both raises the score to about 95".
  - Typing at 3×.
  - `Callout` for 4 s: "Rules, not an LLM: same input, same answer".
- **VO:** "AI-Fit scores how ready a work item is for an agent, and shows why: five criteria, each with its reason. This one is missing acceptance criteria and a design. One click adds testable criteria. One more links the design. It re-scores in seconds: ready to delegate. It's a rule set on purpose. A gate should give the same answer every time."

### 6 · Decide — 1:24–1:59 (real, split screen Dawid | Mega) · strip: Decide
- **Screen:** TD-11 → **Task Poker (Next)**.
  1. Dawid: **Start Task Poker** → *Agent*, **Propose a lane → Feature**, *A person reviews the PR*, effort **3** → vote.
  2. Mega's side shows *1 voted* without a reload. If that takes ~15 s, speed up the wait; don't cut it.
  3. Mega votes *Agent*, effort **3**.
  4. Dawid: **Reveal votes**. The reveal goes full screen.
  5. Dawid confirms the decision (**Accept proposal**, or the button the panel shows).
- **Layer:** `ModuleTag` `jira:issueContext`.
  - `LowerThird` on the left "Facilitator · Dawid", on the right "Teammate · Mega".
  - Badge "Votes stay blind".
  - On the reveal, `Zoom` on the agreement and the effort split.
  - `LowerThird` once: "Lane = a kind of work with its own gates and scope".
- **VO:** "Readiness is half the decision. The people who will review the work decide the rest, in Task Poker. Each person picks human, agent or hybrid, a lane, and who reviews. Voting is blind until it closes. You can see who has voted, but not what they voted for. Once it closes, the results are revealed."

### 7 · Lane guard — 1:59–2:14 (real, Dawid) · strip: Decide
- **Screen:** TD-13 → **Task Poker**. Pick *Agent*, lane **Tests** (autonomous), *AI reviews*. The panel shows: *"Card payments risk cap: an autonomous lane needs a human reviewer, or pick a supervised lane."* (The exact wording depends on whether AI-Fit capped the band.) Do not finalize.
- **Layer:** `Zoom` and mask on the warning. `Callout` "Fail closed".
- **VO:** "Risky work is different. On a payment migration, an autonomous lane with AI review stays blocked whenever a rule fails. Nothing ships until it passes."

### 8 · Hand off — 2:14–2:35 (real, Dawid) · strip: Hand off
- **Screen:** TD-11 → **Hand off to agent**. One scroll through the brief, then **Mark as dispatched** (shown, not named).
- **Layer:** `Zoom` on three sections in turn: the team's limits, the lane's gates, *Report back*.
- **VO:** "Once the team decides, one click builds a self-contained brief: the task, the criteria, the team's limits, the lane's gates, and how to report back."

### 9 · Run — 2:35–2:58 (real, split screen terminal | Jira) · strip: Run
- **Screen:**
  1. Terminal: `Use adl-next to get the agent brief for TD-11.` The brief arrives.
  2. Freeze on the tool-call line and 2–3 lines of the brief.
  3. `Report this run on TD-11:` and paste the *Report back* below.
  4. The confirmation appears.
  5. Right side: reload TD-11, and the run appears.
- **Layer:** `ModuleTag` `rovo:mcp`. `Zoom` on `get-agent-brief` and `report-agent-run`. `LowerThird` "Runs as the signed-in user, with their Jira permissions". Waits at 3–4×.
- **VO:** "Now the same agent asks again, through the app's MCP server, and gets the brief straight from Jira, as the signed-in user, with their permissions. When it's done, it reports its own run back."

### 10 · Review — 2:58–3:24 (real, Dawid 3 s, then Mega) · strip: Review
- **Screen:**
  1. Dawid's TD-11 → *Agent run*: the run is marked as the agent's own report, and Dawid has no approve action.
  2. Cut to Mega: **Approve**.
  3. Dawid moves TD-11 to **Done**.
- **Layer:** `Zoom` on *Reported by the agent itself*. `LowerThird` "Teammate · Mega signs off".
- **VO:** "In Jira, the run shows up as the agent's own claim: status, gates, files and pull requests. A claim is never a sign-off. The person who started the run can't approve it. A teammate has to."

### 11 · Landed — 3:24–3:40 (real, Dawid) · strip: Landed (all ticked)
- **Screen:** Board → **Agent work**. TD-11 sits in *Landed (last 14 days)*, followed by *reworked before landing* and *Oldest hand-off*.
- **Layer:** `Zoom` on each number. The last step ticks and the whole strip is lit (blue, like every overlay).
- **VO:** "Agent work answers one question: who acts next? This item has landed. The waiting column is your review queue, and the rework count is the cost of a bad hand-off. Over a few weeks, every lane builds a track record."

### 12 · JQL — 3:40–3:47 (real, Dawid)
- **Screen:** Jira search, JQL `project = TD AND nextTpDecision = agent AND nextAdlDelivered > 0`. TD-11 is in the results. Rehearse the query first.
- **Layer:** `ModuleTag` "issue properties + JQL aliases".
- **VO:** "Every decision and outcome is a Jira field you can search and report on."

### 13 · Rovo — 3:47–4:05 (real, Dawid)
- **Screen:** **Ask Rovo → Delegation advisor (Next)**. Prompt: *"Which work items in TD can we hand to an agent, and what should we fix first?"*
- **Layer:** `ModuleTag` `rovo:agent · 5 actions`. Thinking at 4×. `Zoom` on the grouped answer (Ready / Quick wins / Needs refinement, with scores).
- **VO:** "And the same answers are in Rovo, for anyone on the team: what's ready, what's a quick win, and what to fix first, with the scores behind it."

### 14 · Architecture — 4:05–4:20 (motion)
- **Screen:** three columns, built left to right.
  - **Any agent:** Claude Code, GitHub Copilot, Rovo Dev, any MCP client.
  - **Atlassian Forge:** Jira triggers + async queue · `rovo:agent` · 5 actions · `rovo:mcp` server · Forge storage.
  - **Jira:** issue properties · JQL aliases · permissions checked as the user · background jobs as the app.
- **Chips under the columns:** *Stored in Jira: scores, decisions, runs, outcomes* and *Never leaves Atlassian: no external egress, no LLM calls, descriptions never logged*.
- **VO:** "It's built entirely on Forge, with four moving parts: Jira triggers, an async queue, a Rovo agent and an MCP server. People act as themselves, with their own permissions. Nothing leaves Atlassian."

### 15 · End — 4:20–4:29 (motion)
- **Screen:** logo, "Know what to delegate. Decide it together. Prove it landed." Chips: *Runs on Atlassian · No egress · Any agent via MCP · Built on Forge*.
- **VO:** "Agent Delivery Loop. Know what to delegate, decide it together, and prove it landed."
- Hold 2 s after the VO, then end.

## Report back for TD-11 (paste in scene 9)

```text
- Status: completed
- Summary: Webhook deliveries now retry a 503 or a timeout up to 5 times with exponential backoff from 1 second. After the last failure the delivery is marked failed and logged with the event id; 4xx responses are not retried.
- Gates:
  - Unit tests pass: pass (npm test, 31 passed)
  - Type check passes: pass (npm run typecheck, 0 errors)
  - Human code review: not run (waiting for a person in Jira)
- Files touched: services/webhooks/sender.ts, services/webhooks/retry.ts, test/webhooks/retry.test.ts
- Pull request: none (demo run)
- Open questions: none
```

## Before recording

- Create TD-11, TD-12 and TD-13 as described above, wait for their scores, and check each one's starting state with `list-delegation-candidates`.
- **MCP tools enabled** for the app on the site (*Connected apps → Agent Delivery Loop (Next) → Tools*).
- Both browser profiles on TD. Rovo closed, notifications off, bookmarks hidden, no other tabs, zoom 125 %.
- The Figma link `https://www.figma.com/design/TallyDev/Password-strength-meter` in the clipboard.
- Rehearse the JQL and the Rovo prompt. Both must return a readable, non-empty answer.

## If time is short

Cut in this order:
1. The Dawid half of the review (scene 10, the first 3 s).
2. The JQL scene (12). Move its line into the architecture VO.
3. Shorten the board (4) to the Risky hover.

Never cut: the cold open, the lane guard, Run (MCP), Review, or Rovo.

## Retakes

- Something went wrong on a hero item: make another fresh copy rather than undoing. Never delete work items without asking.
- A stale panel: reload the page. A visible reload is fine.

## Upload

- **YouTube:** *Public*.
- **Title:** "Agent Delivery Loop: decide what AI coding agents may take, in Jira (Forge, Codegeist 2026)".
- **Thumbnail:** the loop diagram plus a crop of the real AI-Fit panel, without "(Next)".
- **Description:** chapter timestamps (Score, Decide, Hand off, Run, Review, Landed) and links to Devpost and the install link.
