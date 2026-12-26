# Architecture

```
GitHub ──webhook──> NestJS controller ──> verify signature ──> WebhookEvent (PostgreSQL)
                                                                   │
                                                             BullMQ queue (Redis)
                                                                   │
                       GitHub API <── fetch PR, files, commits ── worker ──> PostgreSQL
                                                                                 │
Browser ──> Next.js (serves pages, forwards /api) ──> NestJS REST API ───────────┘
```

## Webhooks

1. The route receives the raw bytes and checks `X-Hub-Signature-256` in constant time before parsing anything.
2. The delivery is stored under its unique `X-GitHub-Delivery` id and queued, and GitHub gets a `202`. A repeated delivery is reported as a duplicate.
3. The worker reads the current state of the pull request from GitHub instead of trusting the payload. Late, repeated or reordered deliveries therefore end in the same result. A lock per pull request keeps parallel workers apart.
4. Temporary failures are retried up to 8 times with exponential backoff. Permanent ones, such as a 404, fail at once.
5. If Redis is down, the event stays stored as `RECEIVED`. A job that runs every minute queues it later.

A second job compares the open pull requests of every connected repository with GitHub every 5 minutes (`PullRequestImportService`). It finds pull requests that are older than the connection, and changes whose webhook never arrived.

`(pullRequestId, commitSha)` is unique in `ReviewRun`, so a commit cannot get two reviews.

## Reviews

Each `ReviewRun` of an open pull request is queued on a second BullMQ queue and investigated by the [AI engine](ai-engine.md). Its findings are tested in the [sandbox](sandbox.md), a separate service. Then the review waits for a person, and [is published](approval-and-publishing.md) after approval.

## Two kinds of sign-in

- **People** sign in to PatchGuard with email and password and get a JWT. The dashboard keeps it in an httpOnly cookie; API clients can send it as a Bearer token. Every sign-in method ends in `AuthService.issueSession`, so GitHub sign-in can be added as one more Passport strategy.
- **The GitHub App** signs in to GitHub with its private key and short-lived installation tokens. The key comes from the environment and the tokens stay in memory. Neither is stored in the database.

## Who can see what

A user sees a repository only if GitHub confirmed that this person can read it (`RepositoryAccess`). An installation id alone is never enough, because it can be forged in a callback URL. Every read goes through `visibleRepositories()`. Admins see everything. Decisions about a review need write access, which is checked on GitHub each time.

Access is checked when someone connects or chooses **Refresh my access**, not continuously.

## Additions to the Phase 1 data model

| Addition | Reason |
| --- | --- |
| `RepositoryAccess` | Limits private code to people who can read it on GitHub |
| `PullRequestFile`, `PullRequestCommit` | The changed files and commits shown in the dashboard |
| `PullRequest.currentReviewRunId` | Filtering by the review of the head commit |
| `WebhookEvent.attempts`, `lastError`, `action` | Tracking failed jobs |
| `User.role` | USER and ADMIN |
