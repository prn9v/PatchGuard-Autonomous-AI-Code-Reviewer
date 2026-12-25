# PatchGuard

PatchGuard follows GitHub pull requests and prepares them for autonomous review of bugs, security problems and regressions.

This is **Phase 1**, the full-stack foundation: accounts, GitHub App connection, signed webhooks, pull request ingestion and the dashboard. The AI review engine arrives in Phase 2, so reviews stay "Pending" for now.

| Directory | Contents |
| --- | --- |
| `frontend/` | Next.js dashboard (TypeScript, Tailwind CSS, shadcn/ui, TanStack Query) |
| `backend/` | NestJS REST API and webhook worker (Prisma, PostgreSQL, Redis, BullMQ) |
| `ai-engine/` | Reserved for Phase 2 |
| `infrastructure/` | Docker Compose for local development |
| `docs/` | [Architecture](docs/architecture.md) and [GitHub App setup](docs/github-app.md) |

## Run everything with Docker

```bash
cd infrastructure
cp .env.example .env
# Fill in POSTGRES_PASSWORD, REDIS_PASSWORD and JWT_SECRET. The file says how.
docker compose up --build
```

- Dashboard: <http://localhost:3000>
- API documentation (Swagger): <http://localhost:4000/api/docs>

Migrations run automatically before the backend starts. To follow real pull requests, [set up the GitHub App](docs/github-app.md).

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

`npm run lint` and `npm run typecheck` work in both apps.

## API

| Area | Endpoints |
| --- | --- |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Users | `PATCH /api/users/me`, `GET /api/users` (admin) |
| GitHub | `GET /api/github/status`, `POST /api/github/connect-urls`, `POST /api/github/connect` |
| Repositories | `GET /api/repositories`, `GET /api/repositories/:id`, `DELETE /api/repositories/:id`, `POST /api/repositories/:id/reconnect` |
| Pull requests | `GET /api/pull-requests`, `GET /api/pull-requests/:id`, `GET /api/pull-requests/:id/files` |
| Reviews | `GET /api/reviews`, `GET /api/reviews/:id` |
| Webhooks | `POST /api/webhooks/github`, `GET /api/webhooks/events` (admin), `POST /api/webhooks/events/:id/retry` (admin) |
| Health | `GET /api/health` |

Successful responses are `{ "data": … }`, lists add `meta` with paging details, and errors are `{ "error": { "statusCode", "code", "message", "details" } }`.

`DELETE /api/repositories/:id` disconnects a repository. Its history is kept.

## Known limits of Phase 1

- Pull requests appear when they are next opened, updated, closed or reopened. Existing ones are not imported.
- There is no email verification, password reset or token refresh. A session lasts 8 hours.
- Webhook payloads are kept without a time limit.
- Rate limits are counted per backend process. In production, put a load balancer in front that sets `X-Forwarded-For`.
