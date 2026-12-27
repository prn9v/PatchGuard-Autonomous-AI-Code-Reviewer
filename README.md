# PatchGuard

PatchGuard reviews GitHub pull requests for bugs, security problems and regressions. AI agents investigate each new commit, a sandbox tests what they find, and nothing is published before a person has approved it.

## Contents

[The problem](#the-problem) · [Features](#features) · [Technology](#technology) · [Architecture](#architecture) · [How a review works](#how-a-review-works) · [Database](#database) · [Backend](#backend-nestjs) · [Agents](#agents-langgraph) · [Gemini](#gemini) · [Tree-sitter](#tree-sitter) · [Sandbox](#sandbox-and-security) · [Approval](#approval-by-a-person) · [GitHub](#github-integration) · [Evaluation](#evaluation) · [Install](#install-locally) · [Settings](#environment-variables) · [Migrations](#database-migrations) · [API](#api) · [Tests](#tests) · [Known limits](#known-limits) · [Ideas](#ideas-for-later)

## The problem

Reviewing code takes time, and the most expensive bugs hide where nobody looks: in the caller of a changed function, in a check that was removed, in two requests that arrive together. AI tools find some of them, but they also report much that is wrong, and after a few false alarms people stop reading.

PatchGuard therefore treats each AI finding as a claim that has to be proven. It must quote code that exists, survive a second agent that tries to disprove it, and, where possible, be confirmed by a failing test.

## Features

- Follows pull requests through signed webhooks and a regular comparison with GitHub
- Agents that plan, explore, rate, investigate, criticize and verify, with live progress
- Understands TypeScript, JavaScript, Python and Java code with Tree-sitter
- Runs the project's tests in Docker containers without network, secrets or rights
- Approval, editing, a new investigation or suggested fixes by people with write access
- One review on GitHub with comments at the right lines, never twice
- Analytics about findings, time, tokens and estimated cost
- A benchmark of 32 pull requests that measures precision, recall and false positives

## Technology

| Part | Built with |
| --- | --- |
| `frontend/` | Next.js, React, TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, Recharts |
| `backend/` | NestJS, Prisma, PostgreSQL, Redis, BullMQ, LangGraph.js, Google Gemini, Tree-sitter |
| `sandbox/` | A separate Node.js service that controls Docker |
| `infrastructure/` | Docker Compose for local development |
| `docs/` | [Architecture](docs/architecture.md), [AI engine](docs/ai-engine.md), [sandbox](docs/sandbox.md), [approval and publishing](docs/approval-and-publishing.md), [evaluation and analytics](docs/evaluation.md), [security](docs/security.md), [reliability](docs/reliability.md), [GitHub App setup](docs/github-app.md), [engineering report](docs/engineering-report.md) |

## Architecture

```mermaid
flowchart LR
  github[GitHub]
  gemini[Google Gemini]
  browser[Browser] --> next[Next.js dashboard]
  next -->|/api| api[NestJS API]
  github -->|signed webhooks| api
  api --> postgres[(PostgreSQL)]
  api --> redis[(Redis)]
  redis -->|BullMQ jobs| worker[Workers]
  worker --> postgres
  worker -->|read code, post reviews| github
  worker --> gemini
  worker -->|HTTP, token| sandbox[Sandbox service]
  sandbox --> containers[One container per command]
```

API and workers are modules of the same NestJS process. The sandbox is a service of its own, because it is the only part that may control Docker. [docs/architecture.md](docs/architecture.md) has the details.

## How a review works

```mermaid
sequenceDiagram
  participant G as GitHub
  participant P as PatchGuard
  participant S as Sandbox
  actor H as Person
  G->>P: Webhook: new commit
  P->>P: Check the signature, store, queue
  P->>G: Read the diff and the code
  P->>P: Agents investigate, the critic checks
  P->>S: Run tests before and after the change
  S-->>P: Results
  P-->>H: Asks for a decision
  H->>P: Approves
  P->>G: One review with comments
```

The state is saved after each step. A review continues after a crash, and it can wait for a decision for days.

## Database

```mermaid
erDiagram
  User ||--o{ RepositoryAccess : has
  Repository ||--o{ RepositoryAccess : grants
  GithubInstallation ||--o{ Repository : contains
  Repository ||--o{ PullRequest : has
  PullRequest ||--o{ ReviewRun : "one per commit"
  ReviewRun ||--o{ InvestigationTask : plans
  ReviewRun ||--o{ Finding : reports
  ReviewRun ||--o{ AgentExecutionLog : logs
  ReviewRun ||--o{ LLMUsageLog : uses
  ReviewRun ||--o{ VerificationRun : tests
  VerificationRun ||--o{ VerificationResult : yields
  ReviewRun ||--o{ ApprovalRequest : asks
  ReviewRun ||--o{ PublishedReview : publishes
  Finding ||--o{ SuggestedPatch : "fixed by"
  EvaluationRun ||--o{ EvaluationResult : has
  EvaluationRun ||--o{ LLMUsageLog : uses
```

Also: `WebhookEvent`, `InvestigationHistory` (events of the live stream), `PullRequestFile`, `PullRequestCommit` and `SystemMetric`. The full schema is [`schema.prisma`](backend/prisma/schema.prisma). LangGraph keeps its checkpoints in a PostgreSQL schema of its own.

## Backend (NestJS)

| Module in `backend/src/modules/` | Responsibility |
| --- | --- |
| `auth`, `users` | Accounts, sessions, roles |
| `github`, `webhooks` | GitHub App, signatures, deliveries |
| `repositories`, `pull-requests`, `reviews` | Data, access rules, import, live stream |
| `ai` | Agents, graph, Gemini, Tree-sitter, prompts |
| `sandbox` | Client of the sandbox service |
| `evaluation` | Benchmark, scoring, evaluation runs |
| `analytics`, `monitoring`, `health` | Numbers, queues and workers, health checks |

Work that takes long runs in BullMQ queues, never inside a request. Requests are validated, limited, and logged with an id that follows the work through the queues. [docs/reliability.md](docs/reliability.md) says what happens when something fails.

## Agents (LangGraph)

```mermaid
flowchart LR
  planner[Planner] --> explorer[Explorer] --> classifier[Risk Classifier] --> generator[Finding Generator] --> critic[Finding Critic]
  critic -->|more code needed| explorer
  critic --> verifier[Sandboxed Verifier] --> approval{{Person}} --> publisher[Review Publisher]
  approval -->|investigate again| explorer
```

| Agent | Responsibility | Uses Gemini |
| --- | --- | --- |
| Diff & Context Planner | Reads the diff and decides what to check | Yes |
| Code & Symbol Explorer | Collects callers, callees, imports and tests | No |
| Risk Classifier | Rates each check and dismisses low-risk ones | Yes |
| AI Finding Generator | Investigates, and writes findings with quoted evidence | Yes |
| Finding Critic | Checks the evidence with code, then tries to disprove each finding | Yes |
| Sandboxed Verifier | Runs the project's tests and compares them with each finding | No |
| Review Publisher | Posts the approved review | No |

[docs/ai-engine.md](docs/ai-engine.md) has the complete graph, the data and the limits.

## Gemini

Gemini is the only AI provider. Only the backend talks to it, and the key never reaches the browser. Answers must fit a schema, failed requests are repeated, and every request is counted with its tokens and estimated cost.

1. Create a key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Set `GEMINI_API_KEY` and `GEMINI_MODEL` in `infrastructure/.env` for Docker, or in `backend/.env`.
3. If your quota is low, set `GEMINI_REQUESTS_PER_MINUTE` too.
4. Restart the backend. Reviews that were waiting start within a minute, and use tokens.

Without a key everything else works, and reviews stay "Pending". Google may use what is sent with a free key to improve its products, so use a paid key for private code.

## Tree-sitter

Tree-sitter parses the code without running it. PatchGuard uses it to find changed functions, classes and routes, follow imports and calls, find related tests, and cut out only the code that a check needs. It also makes sure that a suggested fix has no new syntax errors. For other languages, only the diff is reviewed.

## Sandbox and security

The code of a pull request is untrusted. It never runs in the backend, but in Docker containers:

- no network, no secrets, no Docker socket, not root, read-only system, no capabilities
- limits for CPU, memory, processes and time
- fixed commands only. Nothing that Gemini writes is ever executed.
- dependencies come from package registries only, in a separate step

Set `SANDBOX_TOKEN` to turn it on. [docs/sandbox.md](docs/sandbox.md) explains the restrictions. [docs/security.md](docs/security.md) has the security audit, the protection against instructions hidden in code, and the accepted risks.

## Approval by a person

A review with findings stops with the status "Awaiting approval". Someone with write access to the repository on GitHub checks the findings, the test results and a preview. They approve, reject, edit, ask for another investigation, or ask for fixes. Each fix needs its own approval. Without a decision, the review closes unpublished after 7 days.

## GitHub integration

PatchGuard is a GitHub App: [set it up](docs/github-app.md). It needs to read code, and to read and write pull requests. It posts one comment review, with inline comments where the lines are in the diff. It never approves, blocks or merges a pull request and never changes a branch. People see only repositories that they can read on GitHub.

## Evaluation

The [benchmark](backend/benchmark/README.md) has 21 pull requests with a known bug and 11 correct ones. Ordinary code decides whether a finding describes the bug.

| Reviewer | Precision | Recall | F1 | False positive rate |
| --- | --- | --- | --- | --- |
| Gemini agents | not measured yet | | | |
| Static rules, without AI | 37.5% | 14.3% | 20.7% | 36.4% |

**PatchGuard makes no claim about its accuracy until the benchmark has run with a Gemini key.** The static rules are only a lower bound to compare with. An admin starts a run on the Evaluations page. [docs/evaluation.md](docs/evaluation.md) explains the method, each metric and how far to trust it.

## Install locally

You need [Docker](https://docs.docker.com/get-started/get-docker/).

```bash
cd infrastructure
cp .env.example .env
# Fill in POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET and SANDBOX_TOKEN. The file says how.
docker compose up --build
```

- Dashboard: <http://localhost:3000>
- API documentation (Swagger): <http://localhost:4000/api/docs>

The first build takes several minutes, because the sandbox needs images for Node.js, Python and Java. Migrations run by themselves. Then [set up the GitHub App](docs/github-app.md) and [Gemini](#gemini).

New accounts have the role USER. Admins see every repository, the webhook log and the workers, and start evaluations:

```bash
cd infrastructure && docker compose exec backend npm run user:role -- person@example.com ADMIN
```

### Without rebuilding images

You need Node.js 22.12 or later. Start only the databases, then run both apps:

```bash
(cd infrastructure && docker compose up -d postgres redis)

cd backend
cp .env.example .env        # use the same passwords as infrastructure/.env, and set JWT_SECRET
npm install
npm run db:deploy
npm run start:dev           # http://localhost:4000

cd ../frontend              # in a second terminal
cp .env.example .env.local
npm install
npm run dev                 # http://localhost:3000
```

For the sandbox, run `docker compose up -d --build sandbox`, and set `SANDBOX_URL=http://localhost:4100` and `SANDBOX_TOKEN` in `backend/.env`.

## Environment variables

| Variable | Needed | Meaning |
| --- | --- | --- |
| `DATABASE_URL`, `REDIS_URL` | Yes | Docker Compose sets them from `POSTGRES_PASSWORD` and `REDIS_PASSWORD` |
| `JWT_SECRET` | Yes | At least 32 characters |
| `FRONTEND_URL` | Yes | Address of the dashboard, `http://localhost:3000` |
| `API_URL` | Frontend | Address of the API, `http://localhost:4000` |
| `GITHUB_APP_ID`, `_SLUG`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET` | For GitHub | See [docs/github-app.md](docs/github-app.md) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | For reviews | See [Gemini](#gemini) |
| `GEMINI_REQUESTS_PER_MINUTE` | No | Your quota. 0 means no limit. |
| `GEMINI_INPUT_PRICE`, `GEMINI_OUTPUT_PRICE` | No | US dollars for a million tokens, if the price is not known |
| `SANDBOX_URL`, `SANDBOX_TOKEN` | For tests of findings | See [docs/sandbox.md](docs/sandbox.md) |
| `APPROVAL_TIMEOUT_HOURS`, `PUBLISH_MIN_CONFIDENCE` | No | 168 and 0.5 |
| `DATABASE_POOL_SIZE`, `LOG_FORMAT` | No | 10, and `json` in production |

All others, with their defaults, are in [`backend/.env.example`](backend/.env.example), [`sandbox/.env.example`](sandbox/.env.example) and [`infrastructure/.env.example`](infrastructure/.env.example). Never commit an `.env` file.

## Database migrations

| Task | Command in `backend/` |
| --- | --- |
| Apply all migrations | `npm run db:deploy` |
| Create one after a change to `schema.prisma` | `npm run db:migrate -- --name <what-changed>` |

Commit each new migration. Docker Compose applies them before the backend starts.

## API

The Swagger page describes every field.

| Area | Endpoints |
| --- | --- |
| Authentication | `POST /api/auth/register`, `/login`, `/logout`, `GET /api/auth/me` |
| Users | `PATCH /api/users/me`, `GET /api/users` (admin) |
| GitHub | `GET /api/github/status`, `POST /api/github/connect-urls`, `POST /api/github/connect` |
| Repositories | `GET /api/repositories`, `GET` and `DELETE /api/repositories/:id`, `POST /api/repositories/:id/reconnect` |
| Pull requests | `GET /api/pull-requests`, `POST /api/pull-requests/import`, `GET /api/pull-requests/:id`, `GET /api/pull-requests/:id/files` |
| Reviews | `GET /api/reviews`, `GET /api/reviews/:id`, `POST /api/reviews/:prId/start`, `POST /api/reviews/:reviewId/cancel` |
| Results of a review | `GET /api/reviews/:reviewId/findings`, `/investigation`, `/logs`, `/stream`, `/verification`, `/publication` |
| Decisions | `GET` and `POST /api/reviews/:reviewId/approval`, `POST /api/reviews/:reviewId/reject`, `/reinvestigate` |
| Fixes | `GET` and `POST /api/reviews/:reviewId/patches`, `POST /api/reviews/:reviewId/patches/:patchId/approve`, `/reject` |
| Analytics | `GET /api/analytics/overview`, `/accuracy`, `/false-positives`, `/latency`, `/token-usage`, `/review-history`, `/system` (admin) |
| Evaluations | `POST /api/evaluations/run` (admin), `GET /api/evaluations`, `/dataset`, `/:id`, `/:id/results`, `POST /api/evaluations/:id/cancel` (admin) |
| Webhooks | `POST /api/webhooks/github`, `GET /api/webhooks/events` (admin), `POST /api/webhooks/events/:id/retry` (admin) |
| Health | `GET /api/health`, `GET /api/health/live` |

Answers are `{ "data": … }`. Lists add `meta` with paging details. Errors are `{ "error": { "statusCode", "code", "message", "details", "requestId" } }`. Analytics take `from`, `to` and `repositoryId`.

`start` continues a failed or cancelled review. A completed one is refused with 409, unless the body is `{ "restart": true }`, which deletes its results. `DELETE /api/repositories/:id` disconnects a repository and keeps its history.

## Tests

| What | Command |
| --- | --- |
| Unit tests | `npm test` in `backend/`, `frontend/` and `sandbox/` |
| API with real PostgreSQL and Redis | `npm run test:integration` in `backend/` |
| Whole application in a browser | `npm run test:e2e` in `frontend/` |
| Isolation with real containers | `npm run images && npm run test:docker` in `sandbox/` |
| Real Gemini, costs tokens | see below |

Run `npm install` in all three folders first. The second and third need a database that they may empty, so its name must contain "test":

```bash
(cd infrastructure && docker compose up -d postgres redis && docker compose exec postgres createdb -U patchguard patchguard_test)
export TEST_DATABASE_URL=postgresql://patchguard:<password>@localhost:5432/patchguard_test
export TEST_REDIS_URL=redis://:<password>@localhost:6379/1
cd frontend && npx playwright install chromium    # once
npm run test:e2e
```

These tests use local stand-ins for GitHub and Gemini. One small investigation with the real Gemini API:

```bash
cd backend
export TEST_GEMINI_API_KEY=<your key> TEST_GEMINI_MODEL=gemini-3.8-flash
npm run test:integration -- --testPathPatterns gemini-live
```

`npm run lint` and `npm run typecheck` work in all three folders.

## Known limits

- The accuracy with Gemini is not measured yet, see [Evaluation](#evaluation).
- Automated tests use stand-ins for GitHub and Gemini.
- Code is understood in four languages. Dependency injection and dynamic calls are followed only by name.
- The sandbox needs a `package-lock.json` for npm projects, and cannot run tests that need a database, a browser or the internet.
- There is no email verification, password reset or token refresh. A session lasts 8 hours, and signing out does not end a copied token.
- Pull requests that were already closed when their repository was connected are not imported.
- Webhook payloads and usage logs are kept without a time limit, and nothing sends alerts.
- More: [AI engine](docs/ai-engine.md#limits), [sandbox](docs/sandbox.md#limits), [security](docs/security.md#known-and-accepted), [reliability](docs/reliability.md#limits).

## Ideas for later

- A larger benchmark, with reviews that people labelled
- More languages for Tree-sitter, and pnpm, Yarn and Poetry in the sandbox
- Sign-in with GitHub, password reset, and sessions that can be ended
- Learning from findings that people removed
- Separate processes for API and workers, and deleting old data
