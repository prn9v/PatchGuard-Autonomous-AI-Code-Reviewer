# PatchGuard

PatchGuard follows GitHub pull requests and investigates each new commit for bugs, security problems and regressions. It tests its findings in a sandbox, and publishes a review after a person has approved it.

Built so far:

- **Phase 1**, the full-stack foundation: accounts, GitHub App connection, signed webhooks, pull request ingestion and the dashboard.
- **Phase 2**, the AI investigation engine: five LangGraph.js agents that use Google Gemini and Tree-sitter, with live progress and findings in the dashboard.
- **Phase 3**, verification and actions: a Docker sandbox for untrusted code, approval by a person, reviews published on GitHub, and optional fixes.

| Directory | Contents |
| --- | --- |
| `frontend/` | Next.js dashboard (TypeScript, Tailwind CSS, shadcn/ui, TanStack Query) |
| `backend/` | NestJS REST API, webhook worker and AI engine (Prisma, PostgreSQL, Redis, BullMQ, LangGraph.js, Gemini, Tree-sitter) |
| `sandbox/` | Separate service that runs the tests of pull requests in locked-down containers |
| `ai-engine/` | Points to the engine in `backend/src/modules/ai/` |
| `infrastructure/` | Docker Compose for local development |
| `docs/` | [Architecture](docs/architecture.md), [AI engine](docs/ai-engine.md), [sandbox](docs/sandbox.md), [approval and publishing](docs/approval-and-publishing.md) and [GitHub App setup](docs/github-app.md) |

## Run everything with Docker

```bash
cd infrastructure
cp .env.example .env
# Fill in POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_SECRET and SANDBOX_TOKEN. The file says how.
docker compose up --build
```

- Dashboard: <http://localhost:3000>
- API documentation (Swagger): <http://localhost:4000/api/docs>

The first build takes several minutes, because the sandbox needs images for Node.js, Python and Java. Migrations run automatically before the backend starts. To follow real pull requests, [set up the GitHub App](docs/github-app.md). To review them, [configure Gemini](#configure-gemini).

## Configure Gemini

1. Create a key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Set it in `infrastructure/.env` for Docker, or in `backend/.env`:

   ```bash
   GEMINI_API_KEY=<your key>
   GEMINI_MODEL=gemini-3.8-flash
   GEMINI_REQUESTS_PER_MINUTE=0   # your quota, if it is low
   ```

3. Restart the backend. Reviews that were waiting start within a minute, and use tokens.

Without a key everything else works, and reviews stay "Pending". The key is never sent to the browser. Any [current text model](https://ai.google.dev/gemini-api/docs/models) works. All limits are listed in [docs/ai-engine.md](docs/ai-engine.md#gemini).

## How a review works

```
webhook ──> queue ──> Planner ──> Explorer ──> Classifier ──> Generator ──> Critic ──> findings
                                     ↑                                        │
                                     └────────── more code needed ────────────┘

findings ──> Sandboxed Verifier ──> a person decides ──> Review Publisher ──> GitHub
```

| Agent | Responsibility |
| --- | --- |
| Diff & Context Planner | Reads the diff and decides what to check |
| Code & Symbol Explorer | Collects callers, callees, imports and tests with Tree-sitter |
| Risk Classifier | Rates each check and dismisses low-risk ones |
| AI Finding Generator | Investigates and writes findings with quoted evidence |
| Finding Critic | Verifies the evidence, removes duplicates and tries to disprove each finding |
| Sandboxed Verifier | Runs the project's tests and compares them with each finding |
| Review Publisher | Posts the approved review on GitHub |

The state is stored in PostgreSQL after each step, so a review continues after a crash. Results are in `Finding`, `InvestigationTask`, `AgentExecutionLog` and `InvestigationHistory`; LangGraph checkpoints are in a schema of their own. [docs/ai-engine.md](docs/ai-engine.md) explains the graph, the database design, the safeguards and the limits.

## Sandbox and security

The code of a pull request is untrusted, so it never runs in the backend. A separate service runs it in Docker, and the backend reaches that service only over HTTP with a token.

- It detects JavaScript, TypeScript, Python and Java projects from their configuration files, and runs fixed commands only. Nothing written by Gemini is ever executed.
- Each command gets its own container: no network, not root, a read-only system and source, limits on CPU, memory, processes and time, no Docker socket and no secrets.
- Dependencies are installed in a separate step that sees only manifests and reaches only package registries.
- If a test fails, it also runs on the code before the change. Only a test that starts to fail at the lines of a finding verifies it, and passing tests never count as proof that a finding is wrong.

Set `SANDBOX_TOKEN` to turn it on. The sandbox service itself needs the Docker socket, which gives control over Docker on that computer. [docs/sandbox.md](docs/sandbox.md) explains this, all restrictions and the limits.

## Approval and publishing

1. A review with findings pauses with the status "Awaiting approval". The state is saved, so it can wait for days and survives restarts.
2. Someone with write access to the repository on GitHub opens the review and checks the findings, the test results and a preview of the text.
3. They approve, reject, edit findings, ask for another investigation, or ask Gemini for fixes. Each fix is checked and needs its own approval.
4. After approval, PatchGuard posts one review as a comment, with inline comments where the lines are in the diff. It never changes a branch, and it checks GitHub before it tries again, so a review does not appear twice.

Publishing needs the permission **Pull requests: read and write**. If you created the GitHub App for an earlier phase, [change it](docs/github-app.md#2-register-the-app). [docs/approval-and-publishing.md](docs/approval-and-publishing.md) has the details.

## Develop without rebuilding images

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

To test findings as well, start the sandbox with `docker compose up -d --build sandbox`, and set `SANDBOX_URL=http://localhost:4100` and `SANDBOX_TOKEN` in `backend/.env`.

After a change to `backend/prisma/schema.prisma`, run `npm run db:migrate -- --name <what-changed>` and commit the new migration.

## Make someone an admin

New accounts have the role USER. Admins see every repository and the webhook log.

```bash
cd infrastructure && docker compose exec backend npm run user:role -- person@example.com ADMIN
# or, without Docker, after npm run build in backend/:
npm run user:role -- person@example.com ADMIN
```

## Tests

```bash
cd frontend && npm test
cd backend && npm test
cd sandbox && npm test
```

The backend integration tests use a real PostgreSQL and Redis and a local stand-in for GitHub. They empty the database they are given, so its name must contain "test":

```bash
cd infrastructure && docker compose exec postgres createdb -U patchguard patchguard_test
cd ../backend
export TEST_DATABASE_URL=postgresql://patchguard:<password>@localhost:5432/patchguard_test
export TEST_REDIS_URL=redis://:<password>@localhost:6379/1
npm run test:integration
```

Tests never call Gemini unless you ask for it. This runs one small investigation with the real API, and costs tokens:

```bash
export TEST_GEMINI_API_KEY=<your key> TEST_GEMINI_MODEL=gemini-3.8-flash
npm run test:integration -- --testPathPatterns gemini-live
```

The tests of the isolation itself need Docker: `cd sandbox && npm run images && npm run test:docker`.

`npm run lint` and `npm run typecheck` work in all three.

## API

| Area | Endpoints |
| --- | --- |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Users | `PATCH /api/users/me`, `GET /api/users` (admin) |
| GitHub | `GET /api/github/status`, `POST /api/github/connect-urls`, `POST /api/github/connect` |
| Repositories | `GET /api/repositories`, `GET /api/repositories/:id`, `DELETE /api/repositories/:id`, `POST /api/repositories/:id/reconnect` |
| Pull requests | `GET /api/pull-requests`, `POST /api/pull-requests/import`, `GET /api/pull-requests/:id`, `GET /api/pull-requests/:id/files` |
| Reviews | `GET /api/reviews`, `GET /api/reviews/:id` |
| Investigations | `POST /api/reviews/:prId/start`, `POST /api/reviews/:reviewId/cancel`, `GET /api/reviews/:reviewId/findings`, `GET /api/reviews/:reviewId/investigation`, `GET /api/reviews/:reviewId/logs`, `GET /api/reviews/:reviewId/stream` |
| Verification | `GET /api/reviews/:reviewId/verification` |
| Approval | `GET` and `POST /api/reviews/:reviewId/approval`, `POST /api/reviews/:reviewId/reject`, `POST /api/reviews/:reviewId/reinvestigate` |
| Fixes and publication | `GET` and `POST /api/reviews/:reviewId/patches`, `POST /api/reviews/:reviewId/patches/:patchId/approve` or `/reject`, `GET /api/reviews/:reviewId/publication` |
| Webhooks | `POST /api/webhooks/github`, `GET /api/webhooks/events` (admin), `POST /api/webhooks/events/:id/retry` (admin) |
| Health | `GET /api/health` |

Successful responses are `{ "data": … }`, lists add `meta` with paging details, and errors are `{ "error": { "statusCode", "code", "message", "details" } }`.

`DELETE /api/repositories/:id` disconnects a repository. Its history is kept.

`start` continues a failed or cancelled review. A completed one is refused with 409, unless the body is `{ "restart": true }`, which deletes its results. `findings` lists accepted findings and takes `severity`, `category` and `status` filters.

## Known limits

- Pull requests that were already closed when their repository was connected are not imported.
- Without a reachable webhook address, a change can take up to 5 minutes to appear. `GITHUB_IMPORT_INTERVAL_MINUTES` changes this.
- There is no email verification, password reset or token refresh. A session lasts 8 hours.
- Webhook payloads are kept without a time limit.
- Rate limits are counted per backend process. In production, put a load balancer in front that sets `X-Forwarded-For`.
