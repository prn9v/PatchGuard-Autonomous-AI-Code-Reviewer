# Approval and publishing

PatchGuard publishes nothing on its own. A review with findings stops and waits until a person decides.

```mermaid
flowchart LR
  critic[Finding Critic] -->|findings| verifier[Sandboxed Verifier]
  verifier --> request[Request approval]
  request --> human{{Person decides}}
  human -->|approve| publisher[Review Publisher]
  human -->|edit| editor[Finding Editor] --> request
  human -->|investigate again| planner[Reinvestigation Planner] --> explorer[Explorer to Verifier] --> request
  human -->|suggest fixes| patches[Patch Generator] --> request
  human -->|reject, or time is up| finalize[Finalize]
  publisher --> finalize
```

The Reinvestigation Planner turns the note into tasks without Gemini. A review without findings completes without a question, and nothing is published for it.

## Who can decide

Everyone who can see a review can read its results. Deciding needs **write access to the repository on GitHub**, which PatchGuard checks with GitHub at each decision. For this, connect your GitHub account under Settings. Admins of PatchGuard can always decide.

## Decisions

| Decision | What happens |
| --- | --- |
| Approve | The review is published on GitHub |
| Edit | A finding is changed or left out. The new text and lines are checked against the reviewed commit, then PatchGuard asks again. |
| Investigate again | All findings, or the ones you choose, are investigated again with your note. At most 5 times for each review. |
| Suggest fixes | Gemini writes fixes, then PatchGuard asks again |
| Reject | The review ends without publishing |

Without a decision, a request expires after `APPROVAL_TIMEOUT_HOURS` (168) and the review ends without publishing. A new commit withdraws the request, because the findings belong to the old commit.

## How the pause works

The LangGraph node `human_approval` calls `interrupt()`. The state is saved as a checkpoint in PostgreSQL under the review's thread id, and the worker is free again. A decision continues the same thread from the same checkpoint. Earlier agents do not run again, also after a restart of the backend.

- Each question is a row in `ApprovalRequest`, with who decided, when, and the note. This is the audit history. A database index allows only one open request for each review.
- A decision names the request that it answers. The first one wins. A second click, or a decision on an outdated page, gets `409`.
- The decision is stored before the graph continues, so it is not lost if the worker stops at that moment.

## Publishing

The review is posted by the GitHub App as a **comment**. It never approves a pull request, requests changes or pushes code.

What is left out, with the reason in the preview:

- findings without sufficient evidence in the code
- speculative findings: their confidence is below `PUBLISH_MIN_CONFIDENCE` (0.5), and no static rule, sandbox result or edit by a person supports them

Right before posting, PatchGuard checks that the pull request is open and still at the reviewed commit. A finding becomes an inline comment only if its file and lines are in the diff. The others are described in the summary, never at an invented place. Text from the model is escaped, so it cannot mention people or add HTML.

**No duplicates.** Each approval can publish one review. Its row in `PublishedReview` is written first, and its id is hidden in the text of the review. Before any attempt after the first, PatchGuard looks for that id on GitHub. If GitHub created the review but the answer was lost, it is found and recorded, not posted again. When GitHub limits requests, PatchGuard waits as long as GitHub asks.

## Suggested fixes

Fixes are optional and are written only when someone asks. Gemini returns replacements for lines, not a finished patch. PatchGuard then checks each one with ordinary code:

- the path is the file of the finding, inside the repository
- the original lines are exactly those of the reviewed commit
- the result has no new syntax errors (TypeScript, JavaScript, Python and Java)
- the unified diff applies to the file and gives the same result

A fix that fails is shown as refused, with the reason. The others need their own approval. An approved fix is published as a GitHub suggestion if its lines are in the diff, and as a diff in the text if not. The author of the pull request decides whether to apply it. PatchGuard asks only for read access to code, so it cannot push.

## Data

| Table | Contents |
| --- | --- |
| `VerificationRun` | One project of one commit in the sandbox: status, environment, time, exit code, steps with their output |
| `VerificationResult` | Verdicts about findings, tests and reported problems |
| `ApprovalRequest` | Every request for a decision and its answer |
| `SuggestedPatch` | Fixes, the checks and the decision |
| `PublishedReview` | What was posted, by whose approval, and its id on GitHub |
