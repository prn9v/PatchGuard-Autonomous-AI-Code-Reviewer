# Engineering report

State on 2026-12-27, after Phase 4. Each result below was produced on that day, in a Linux container with PostgreSQL 16 or 17, Redis 7 and Docker 29.

**In short:** every feature of the four phases is built, and all automated tests pass. Two things are not proven: how accurate the Gemini agents are, and that PatchGuard works with the real GitHub and Gemini. Both need credentials that were not available here. This is not a statement that PatchGuard is ready for production.

## Contents of each phase

| Phase | Delivered |
| --- | --- |
| 1 | Accounts, GitHub App, signed webhooks, import of pull requests, dashboard |
| 2 | LangGraph agents with Gemini and Tree-sitter, checkpoints, live progress |
| 3 | Docker sandbox, approval by a person, publishing on GitHub, suggested fixes |
| 4 | Benchmark and evaluation, analytics, protection against hidden instructions, reliability, tests, documentation |

Architecture, technology, database and workflow are in the [README](../README.md#architecture). The implementation follows [ai-engine.md](ai-engine.md), [sandbox.md](sandbox.md) and [approval-and-publishing.md](approval-and-publishing.md).

## Tests

| Suite | Result |
| --- | --- |
| Backend, unit | 340 passed |
| Backend, integration with PostgreSQL and Redis | 105 passed, 1 skipped (real Gemini, no key) |
| Frontend, components, API client, loading and error states | 93 passed |
| Frontend, end to end in Chromium | 12 passed |
| Sandbox, unit | 29 passed |
| Sandbox, real containers | 14 passed, 4 skipped (need package registries, which are not reachable from containers here) |
| Type checks and lint | No findings in all three folders |
| Production builds, Docker images of backend and frontend | Built. Docker Compose started them with PostgreSQL and Redis, and a benchmark run completed in them. |

The images of the sandbox service and for Java could not be built here, because this environment replaces certificates. For the same reason the Python image was built with one extra certificate.

## Benchmark

| Reviewer | Precision | Recall | F1 | False positive rate | Passed |
| --- | --- | --- | --- | --- | --- |
| Gemini agents | Not measured | | | | |
| Static rules, without AI | 37.5% | 14.3% | 20.7% | 36.4% | 10 of 32 |

Benchmark version `2215d616a1e1`, 32 pull requests, median 2 ms each. Three runs in different environments gave the same result. The static rules are a lower bound to compare with, not the quality of PatchGuard. [evaluation.md](evaluation.md) says how to measure Gemini.

## Acceptance checklist

"Stand-in" means a local server that answers like GitHub or Gemini.

| Item | Result | How it was checked |
| --- | --- | --- |
| Backend and frontend run | Yes | Docker Compose, end to end tests |
| PostgreSQL, migrations | Yes | Empty database in Compose; no difference between schema and migrations |
| Redis, BullMQ | Yes | Integration tests, workers visible in `/api/health` |
| GitHub webhooks | Yes, stand-in | Integration and end to end tests with real signatures |
| Protection against repeated webhooks | Yes | Same delivery twice, and two deliveries for one commit: one review |
| Pull requests are stored | Yes | Integration tests |
| Gemini | **Stand-in only** | Requests, schemas, retries and token counts are tested. The real API was not called. |
| LangGraph, Tree-sitter, findings | Yes, stand-in for Gemini | Unit and integration tests |
| Continue after a crash | Yes | Integration tests with an interrupted worker |
| Live events | Yes | End to end test; reconnect in component tests |
| Docker sandbox | Yes | Tests with real containers |
| Approval by a person | Yes | Integration and end to end tests |
| Publishing on GitHub | Yes, stand-in | Exactly one review, also when an answer is lost |
| Suggested fixes | Yes, stand-in | Integration tests |
| Benchmark runs | Yes | Static rules completely; the Gemini path with a stand-in |
| Analytics use real data | Yes | Values are compared with stored rows |
| Security tests | Yes | [security.md](security.md) |
| Frontend production build | Yes | `npm run build` |
| Documentation | Yes | Every internal link and diagram was checked |

## Not finished, on purpose or for lack of access

- Accuracy, latency and cost with the real Gemini
- A test with a real GitHub App. The stand-in follows GitHub's documentation, but it is not GitHub.
- Alerts, deleting old data, email verification, password reset
- An independent security test, and a test under load

The other [known limits](../README.md#known-limits) are in the README.

## Set it up

1. `cd infrastructure && cp .env.example .env`, and fill in the three values at the top and `SANDBOX_TOKEN`.
2. `docker compose up --build`, then open <http://localhost:3000> and create an account.
3. Follow [github-app.md](github-app.md), and set `GEMINI_API_KEY`.
4. Make yourself an admin: `docker compose exec backend npm run user:role -- you@example.com ADMIN`.
5. Open Evaluations and choose **Run evaluation** to measure the accuracy with your model.

## Next steps

1. Run the benchmark with Gemini, at least twice, and write the numbers into [evaluation.md](evaluation.md).
2. Review a few real pull requests, and compare the findings with your own judgement.
3. Add the bugs that PatchGuard misses there as new fixtures.
