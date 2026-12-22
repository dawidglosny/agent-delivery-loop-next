# Privacy Policy — Agent Delivery Loop

_Last updated: 22 December 2026_

Agent Delivery Loop is an Atlassian Forge app for Jira. It scores how ready a work item is for an AI coding agent (AI-Fit), lets a team vote on who should deliver it (Task Poker), hands the work off with an agent brief, and tracks the agent's run, its review and the delivery outcome. This policy explains what data the app handles.

## Where data lives

The app runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It has no servers of its own and sends no data outside Atlassian. Nothing is shared with third parties, and nothing is used for advertising or analytics.

## Work item properties

Every property the app writes to a work item is listed here. All of them start with `next.`.

"A person, then the app" means the person's own Jira permissions are checked first: Browse to read, Edit to change. Only then does the app write the property.

| Property | What it stores | Who writes it |
|---|---|---|
| `next.aifit.result` | AI-Fit score, band, criteria results, gap list, rubric version, a hash of the scored inputs, and up to 5 file paths named in the summary or description with their class (test, docs, UI or code). Never the description text. | The app: when a person who can see the work item opens the AI-Fit panel, at the hand-off gates, or in a background job after the work item changes |
| `next.taskpoker.decision` | The team's decision: option, lane, model tier, token budget, iteration limit, reviewer, story points, consensus, note, **account ID of the person who finalised it**, timestamp | A person, then the app (finalize, reopen, cancel) |
| `next.adl.dispatch` | The hand-off marker: the decision it belongs to, lane, how it was handed off (brief comment or marked), **account ID of the person**, timestamp | A person, then the app (*Add to work item* or *Mark as dispatched*) |
| `next.adl.runs` | Agent run results, up to 10 per work item. Each run stores:<ul><li>status, summary, files touched, pull request link, gate results and open questions;</li><li>**account ID of the person who recorded it**, and a timestamp;</li><li>when the form was filled from a delegate-relay `result.json`, its source: kind, version and the implementer's name, such as `codex`.</li></ul>Nothing else from `result.json` is stored: not the working folder, artifact paths, session ID, model, token usage, cost or stderr. Local file paths in pasted text are replaced with `<path>`. | A person, then the app (*Record run result*) |
| `next.adl.reviews` | Review verdicts, up to 20 per work item: verdict (approved or changes requested), note, the reviewed run and its pull request link, **account ID of the reviewer**, timestamp | A person, then the app (*Approve* or *Request changes*) |
| `next.adl.outcome` | Delivery outcome of the current decision: the decision's time, option, lane and its mode, model tier, reviewer, the AI-Fit score and band when tracking started, state (open or done), times it reached Done and was reopened, first and last Done time. No account IDs. | The app, in a background job, when the work item's status changes |

## Forge storage

| Data | Why | Kept |
|---|---|---|
| Task Poker sessions: state, round, facilitator and participant **Atlassian account IDs** | To run a voting session | Until the session is cancelled or the work item is deleted |
| Task Poker votes: voter **Atlassian account ID**, chosen option and parameters | To count and reveal votes | As above |
| App settings: thresholds, weights, issue types, field choices, design domains and agent lanes (implementer, mode, kind, model, verification gates, scope) | To configure scoring and lanes | While the app is installed |
| The app's own copy of agent runs, review verdicts and the hand-off marker (the same fields as `next.adl.runs`, `next.adl.reviews` and `next.adl.dispatch` above, including the **account IDs** of the people who recorded, reviewed or handed off), keyed by the work item ID | The trusted record: work item properties can be written by anyone with Edit permission, so the app reads this copy and keeps the properties only as the JQL index | While the app is installed |
| Board introduction: whether a person hid it and has seen it, under a key made of a **hash** of the account ID (never the ID itself) | To show the introduction's steps expanded only on the first visit | While the app is installed |
| Rate-limit marks: a key made of the work item or project and a **hash** of the account ID (never the ID itself), with the time of the last action | To stop repeated writes from one person in a few seconds | One hour |

## Never stored or logged

- Work item text: summary, description, labels and links. The app reads them only to compute the score.
- The agent brief text, beyond the comment a person chooses to add to the work item.
- Agent output: run summaries and review notes live only in the work item properties above and the app's own copy in Forge storage, and are never logged.
- Names, email addresses and avatars. Atlassian renders those from the account ID.
- From a pasted `result.json`: local paths, the working folder, session ID, model, token usage, cost and stderr.

Logs carry only a function name, a result code, an HTTP status, a field name, counts and Jira IDs. The app does not open or fetch pull request links.

## What the app changes in Jira

The app edits a work item only when a user asks it to, and these actions run with that user's permissions:
- **Add criteria** appends acceptance criteria to the description.
- **Link design** adds a remote link.
- **Add to work item** posts the agent brief as a comment.
- **Create demo work items** (Jira admins, in the app's settings) and **Create 6 demo work items** (project admins, in the board's introduction) create six example items labelled `demo-adl`.

## Retention and deletion

- Data is kept while the app is installed.
- Deleting a work item deletes its Task Poker session and votes. The app's copy of its runs, verdicts and hand-off marker stays until the app is uninstalled.
- "Cancel and clear decision" in Task Poker removes the decision property.
- Uninstalling the app removes all Forge storage data, as the Forge platform does for every app.
- Jira issue properties stay on the work item until the item is deleted.
- Rate-limit marks expire one hour after they are written; Forge deletes expired marks within 48 hours. They hold no account ID, only a hash.

To request access to, or deletion of, data linked to your account ID, use the support contact listed on the app's installation page.

## Changes

If this policy changes, the date at the top will be updated.
