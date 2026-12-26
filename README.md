# PatchGuard

PatchGuard follows GitHub pull requests and investigates each new commit for bugs, security problems and regressions.

Built so far:

- **Phase 1**, the full-stack foundation: accounts, GitHub App connection, signed webhooks, pull request ingestion and the dashboard.
- **Phase 2**, the AI investigation engine: five LangGraph.js agents that use Google Gemini and Tree-sitter, with live progress and findings in the dashboard.

Running tests in Docker and publishing reviews to GitHub are not part of it yet.

| Directory | Contents |
| --- | --- |
| `frontend/` | Next.js dashboard (TypeScript, Tailwind CSS, shadcn/ui, TanStack Query) |
| `backend/` | NestJS REST API, webhook worker and AI engine (Prisma, PostgreSQL, Redis, BullMQ, LangGraph.js, Gemini, Tree-sitter) |
| `ai-engine/` | Points to the engine in `backend/src/modules/ai/` |
| `infrastructure/` | Docker Compose for local development |
| `docs/` | [Architecture](docs/architecture.md), [AI engine](docs/ai-engine.md) and [GitHub App setup](docs/github-app.md) |

## Run everything with Docker

```bash
cd infrastructure
cp .env.example .env
# Fill in POSTGRES_PASSWORD, REDIS_PASSWORD and JWT_SECRET. The file says how.
docker compose up --build
```

- Dashboard: <http://localhost:3000>
- API documentation (Swagger): <http://localhost:4000/api/docs>

Migrations run automatically before the backend starts. To follow real pull requests, [set up the GitHub App](docs/github-app.md). To review them, [configure Gemini](#configure-gemini).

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
```

| Agent | Responsibility |
| --- | --- |
| Diff & Context Planner | Reads the diff and decides what to check |
| Code & Symbol Explorer | Collects callers, callees, imports and tests with Tree-sitter |
| Risk Classifier | Rates each check and dismisses low-risk ones |
| AI Finding Generator | Investigates and writes findings with quoted evidence |
| Finding Critic | Verifies the evidence, removes duplicates and tries to disprove each finding |

The state is stored in PostgreSQL after each step, so a review continues after a crash. Results are in `Finding`, `InvestigationTask`, `AgentExecutionLog` and `InvestigationHistory`; LangGraph checkpoints are in a schema of their own. [docs/ai-engine.md](docs/ai-engine.md) explains the graph, the database design, the safeguards and the limits.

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

`npm run lint` and `npm run typecheck` work in both apps.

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
