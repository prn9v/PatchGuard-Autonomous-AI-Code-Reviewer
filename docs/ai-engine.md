# AI investigation engine

The engine reviews the head commit of every open pull request with LangGraph.js, Google Gemini and Tree-sitter. It is part of the NestJS backend, in `backend/src/modules/ai/`.

## From push to findings

1. A webhook stores the pull request and a `ReviewRun` with status `PENDING` (Phase 1).
2. The run is added to the BullMQ queue `ai-reviews`. Nothing is investigated inside an HTTP request.
3. The worker claims the run, loads its LangGraph checkpoint if there is one, and runs the graph.
4. Each agent stores its results, log and events in one transaction, and Redis tells the live streams to read them.
5. If there are findings, the run waits as `AWAITING_APPROVAL` until a person decides.
6. The run ends as `COMPLETED`, `FAILED` or `CANCELLED`.

## Graph

```mermaid
flowchart LR
  start([start]) --> planner[Diff & Context Planner]
  planner -->|tasks| explorer[Code & Symbol Explorer]
  planner -->|no code changed, or nothing to check| finalize[Finalize]
  explorer --> classifier[Risk Classifier]
  classifier -->|tasks to investigate| generator[AI Finding Generator]
  classifier -->|only findings to re-check| critic[Finding Critic]
  classifier -->|all dismissed| finalize
  generator -->|tasks left| generator
  generator -->|done| critic
  critic -->|more code needed, rounds left| explorer
  critic -->|findings| verifier[Sandboxed Verifier]
  critic -->|no findings| finalize
  verifier --> approval{{Approval by a person}}
  approval --> publisher[Review Publisher]
  publisher --> finalize
  finalize --> finish([end])
```

The steps after the critic are in [sandbox.md](sandbox.md) and [approval-and-publishing.md](approval-and-publishing.md), which also shows the ways back into the graph.

A review has at most `AI_MAX_ITERATIONS` rounds. A finding that is still undecided in the last round is rejected for insufficient evidence.

| Agent | Responsibility | Uses Gemini |
| --- | --- | --- |
| Diff & Context Planner | Parses the diff, finds changed functions, classes, methods, imports and routes, runs static risk rules, and writes investigation tasks | Yes |
| Code & Symbol Explorer | Follows imports, callers, callees and related tests with Tree-sitter, and collects only the sections each task needs | No |
| Risk Classifier | Rates each task, dismisses low-risk ones, and sets the risk areas of the pull request | Yes |
| AI Finding Generator | Investigates each remaining task and writes concrete findings with quoted evidence, or asks for more code | Yes |
| Finding Critic | Checks each finding against the real code, removes duplicates, then has Gemini try to disprove what is left | Yes |

## What stops a wrong finding

The critic runs these checks in code, before Gemini gives its verdict:

- The file exists at the reviewed commit, and the lines exist in it.
- The quoted evidence is really there.
- The finding relates to the changed code, and is not vague or a matter of style.
- It is not a duplicate of another finding.

An accepted finding is `CONFIRMED` only when a static rule supports it too. Otherwise it is `POTENTIAL`. Rejected findings are kept with the reason.

## Gemini

`gemini/gemini.service.ts` is the only code that talks to Gemini, through `@langchain/google-genai`. There is no other provider and no fallback to one.

- Answers are requested as JSON with a schema and validated with Zod. A malformed answer is sent back with the reason, at most twice.
- Rate limits, timeouts and server errors are retried with backoff. A longer outage goes back to the queue, which tries a review up to 3 times. A rejected key fails at once.
- Tokens are counted for every request, including thinking tokens and failed attempts.

| Variable | Default | Meaning |
| --- | --- | --- |
| `GEMINI_API_KEY` | none | Without it, reviews stay `PENDING` and starting one returns 503 |
| `GEMINI_MODEL` | none (`gemini-3.8-flash` in the example files) | Required with a key |
| `GEMINI_REQUESTS_PER_MINUTE` | 0 (no limit) | Set it to the quota of your plan |
| `GEMINI_TIMEOUT_MS` | 120000 | Per request |
| `GEMINI_MAX_RETRIES` | 4 | Per request |
| `GEMINI_MAX_OUTPUT_TOKENS` | 16384 | Per request |
| `AI_MAX_ITERATIONS` | 3 | Rounds per review |
| `AI_MAX_TASKS` | 10 | Tasks per review |
| `AI_MAX_EXPLORATION_DEPTH` | 2 | Calls followed away from the change |
| `AI_MAX_EXPLORED_FILES` | 40 | Files read per review |
| `AI_MAX_CHANGED_FILES` | 50 | Changed files investigated |
| `AI_MAX_FILE_BYTES` | 200000 | Larger files are not read |
| `AI_MAX_CONTEXT_TOKENS` | 24000 | Estimated code tokens per request |
| `AI_MAX_TOKENS_PER_REVIEW` | 600000 | Remaining tasks are skipped after this |

`GEMINI_INPUT_PRICE` and `GEMINI_OUTPUT_PRICE` are for [cost estimates](evaluation.md#analytics). Docker Compose passes on only these two and the first three above. Add others to the backend service in `docker-compose.yml` if you change them.

When you add a key to an installation that already has pending reviews, all of them are queued within a minute, and that uses tokens.

## Repository content is untrusted

- Code goes into prompts between markers with a random name, and the instructions say to treat it as data.
- A model answer can never run anything. It only fills a validated structure, and evidence is checked against the repository.
- Files that hold secrets (`.env`, private keys, credential files) are never read. Credentials that look like known tokens are replaced by `[REDACTED]` before code reaches Gemini or a checkpoint. This is a safety net, not a guarantee.
- Hidden characters, such as zero-width ones, are made visible. [security.md](security.md) explains the protection against hidden instructions.
- Only relevant sections are sent, never the whole repository.
- The key stays in the backend, and error messages shown to people contain no internals.

## Data

| Table | Contents |
| --- | --- |
| `ReviewRun` | Status, attempt, summary, failure reason and progress of one commit's review |
| `InvestigationTask` | What to check, why, where, risk category, priority, status and round |
| `Finding` | Severity, category, place, explanation, evidence, impact, fix, confidence, and the critic's decision |
| `AgentExecutionLog` | One row per agent run: summaries, time, tokens, model |
| `LLMUsageLog` | One row per Gemini request: agent, model, tokens, estimated cost and time |
| `InvestigationHistory` | Numbered events. The live stream reads them from here |

LangGraph checkpoints are separate, in the PostgreSQL schema `langgraph`. The backend creates it on first use, so the database user needs the `CREATE` permission on the database. If PostgreSQL is not available, a review fails or is retried; it never falls back to memory. Checkpoints of completed reviews are removed within minutes, others after 7 days.

## Interruptions

- **Crash or restart:** the review continues with the step that was interrupted. Finished agents do not run again.
- **Failure:** `POST /start` continues from the last checkpoint.
- **Cancel or new commit:** the running Gemini request is stopped. Every write checks that the worker still owns the review, so a late answer cannot change it.
- **Lost queue job:** a job that runs every minute finds unfinished reviews and queues them again.

## Live stream

`GET /api/reviews/:reviewId/stream` sends server-sent events. The event id is the number in `InvestigationHistory`, so a browser that reconnects with `Last-Event-ID` gets what it missed.

Events: `review_started`, `review_resumed`, `diff_analysis_started`, `code_exploration_started`, `risk_detected`, `agent_completed`, `finding_generated`, `finding_accepted`, `finding_rejected`, `iteration_started`, `verification_started`, `verification_completed`, `approval_requested`, `approval_decided`, `patches_generated`, `patch_decided`, `review_published`, `investigation_completed`, `review_failed`, `review_cancelled`. In addition, `heartbeat` keeps the connection open, and `stream_end` says that the review is over.

## Limits

- Tree-sitter covers TypeScript, JavaScript, Python and Java. Other languages are reviewed from the diff alone.
- Imports are resolved by path. Dependency injection and dynamic calls are found only by name, so some callers can be missed.
- Callers in unchanged files are found with GitHub code search, which covers only the default branch and has a low rate limit.
