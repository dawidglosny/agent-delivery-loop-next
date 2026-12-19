# Privacy Policy — Agent Delivery Loop

_Last updated: 18 December 2026_

Agent Delivery Loop is an Atlassian Forge app for Jira. It scores how ready a work item is for an AI coding agent (AI-Fit) and lets a team vote on who should deliver it (Task Poker). This policy explains what data the app handles.

## Where data lives

The app runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It has no servers of its own and sends no data outside Atlassian. Nothing is shared with third parties, and nothing is used for advertising or analytics.

## What the app stores

| Data | Where | Why |
|---|---|---|
| AI-Fit score, criteria results and gap list for each work item, and up to 5 file paths named in its summary or description with their class (test, docs, UI or code); never the description text | Jira issue property `next.aifit.result` | To show readiness in the panel, the board and JQL, and to warn when a work item may not fit its lane |
| Task Poker sessions: state, round, facilitator and participant **Atlassian account IDs** | Forge storage | To run a voting session |
| Task Poker votes: voter **Atlassian account ID**, chosen option and parameters | Forge storage | To count and reveal votes |
| Task Poker decision: option, parameters, consensus, note, **account ID of the person who finalised it**, timestamp | Jira issue property `next.taskpoker.decision` | To record the team's decision on the work item |
| Agent run results: status, summary, files touched, pull request link, gate results, open questions, **account ID of the person who recorded it**, timestamp, and when the form was filled from a delegate-relay `result.json`, its source (kind, version and the implementer's name, such as `codex`) (up to 10 runs per work item). Nothing else from `result.json` is stored: not the working folder, artifact paths, session ID, model, token usage, cost or stderr | Jira issue property `next.adl.runs` | To show what the agent reported back, next to the decision |
| Review verdicts: verdict (approved or changes requested), note, the reviewed run and its pull request link, **account ID of the reviewer**, timestamp (up to 20 per work item) | Jira issue property `next.adl.reviews` | To record who signed off on an agent run, and to count rework found in review |
| Dispatch marker: the decision it belongs to, lane, how it was handed off (brief comment or marked), **account ID of the person**, timestamp | Jira issue property `next.adl.dispatch` | To show handed-off work as Dispatched on the board |
| App settings (thresholds, weights, field choices) | Forge storage | To configure scoring |

The app does **not** store names, email addresses or avatars. Atlassian renders those from the account ID. The app reads work item text (summary, description, labels and links) only to compute the score. It does not copy that text into storage or write it to logs. Run results are text a person enters or pastes; they are stored only in the work item property and never logged. The app does not open or fetch the pull request link.

## What the app changes in Jira

The app edits a work item only when a user asks it to. Adding acceptance criteria appends them to the description. Linking a design adds a remote link. The admin "Create demo work items" button creates six example items. These actions run with the permissions of the user who performs them.

## Retention and deletion

- Data is kept while the app is installed.
- Deleting a work item deletes its Task Poker session and votes.
- "Cancel and clear decision" in Task Poker removes the decision property.
- Uninstalling the app removes all Forge storage data, as the Forge platform does for every app.
- Jira issue properties stay on the work item until the item is deleted.

To request access to, or deletion of, data linked to your account ID, use the support contact listed on the app's installation page.

## Changes

If this policy changes, the date at the top will be updated.
