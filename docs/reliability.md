# Reliability and monitoring

| If this happens | PatchGuard does this |
| --- | --- |
| A webhook arrives twice, late or out of order | One delivery id is processed once, and a commit can have only one review (unique in the database) |
| The process stops during a review | The review continues from its last LangGraph checkpoint |
| A queue job is lost | Jobs that run every minute find unfinished webhooks, reviews and evaluations |
| GitHub or Gemini fails for a moment, or limits requests | Retries with growing pauses, and waits as long as the service asks |
| Redis is down | Webhooks are stored and queued later. Rate limits are counted in memory, and analytics skip the cache. |
| The live stream breaks | The browser reconnects and gets the events it missed |
| The process is told to stop | It ends open connections, gives its jobs back and exits. With an open live stream this took 0.1 seconds. |

Reviews, evaluations and imports run only in BullMQ workers, never inside an HTTP request.

## Health

| Address | Use |
| --- | --- |
| `GET /api/health/live` | The process answers. Restart it if this fails. |
| `GET /api/health` | Database, Redis and workers. 503 if the database or Redis is down; `degraded` if only a worker is missing. |

Admins see the queues and their workers under Analytics, System. The numbers are stored each minute in `SystemMetric` and kept for 14 days.

## Logs

In production each line is one JSON object. `LOG_FORMAT=text` is easier to read. Every request has an id, also in the header `X-Request-Id` and in error answers. The id travels with the queue job, so a search for it shows a webhook, its review and each step in between. Logs contain no request bodies, tokens or keys.

## Limits

- API and workers share one process. Several copies can run next to each other, because queues, locks, rate limits and the cache are in PostgreSQL and Redis.
- Nothing sends an alert. Something outside has to watch `/api/health`.
- Webhook payloads and usage logs are kept without a time limit.
