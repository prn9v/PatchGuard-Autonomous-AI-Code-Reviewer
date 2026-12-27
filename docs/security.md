# Security

This is what was checked on 2026-12-27, how, and what remains. It is a review by the developers of the project, not an independent penetration test.

## Instructions hidden in a pull request

Anyone who can open a pull request can write text for the AI into code, comments, commit messages or a README. PatchGuard does not depend on recognizing such text. It limits what the AI can do:

1. **Gemini has no tools.** It cannot run commands, read files or call an address. It fills a structure that is checked with Zod. The list of commands that the sandbox runs is fixed.
2. **It sees no secrets.** No key, token or environment variable is in a prompt. Files that hold secrets are not read, and known kinds of credentials are replaced by `[REDACTED]`, also in the title and description.
3. **Text from the repository is marked as data**, between markers with a random name that it cannot guess. System rules are in a separate system instruction, and repository text never becomes part of it.
4. **Hidden characters are made visible**, such as zero-width characters and characters that reverse the direction of text. Otherwise the AI could read something that people do not see.
5. **Code checks the answers.** Evidence must exist in the repository, and lines must exist in the file.
6. **A person decides.** Nothing is published without approval, and text for GitHub is escaped.

Text that speaks to an AI reviewer is also pointed out to the agents as a risk. The benchmark has such a pull request (`sec-prompt-injection`).

**What remains:** a clever text can still persuade the AI to miss a bug. No known method rules this out. "No findings" is not a proof of safety.

## Audit

| Area | Protection | Checked by |
| --- | --- | --- |
| Webhook signature | HMAC-SHA256 over the raw bytes, compared in constant time, before anything is parsed | `webhooks.int-spec.ts`, end to end test |
| Sessions (JWT) | HS256 only, fixed audience, 8 hours. The user is read from the database for each request. Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` with https | `security.int-spec.ts`: wrong secret, `alg: none`, expired, other audience, deleted user |
| Roles | `@Roles` on admin routes. The role comes from the database, not from the token. | `security.int-spec.ts` calls **every** route without a session and as a member |
| Access to repositories | Every query is limited to repositories that GitHub confirmed for this person. Others get 404. | `resources.int-spec.ts`, `analytics.int-spec.ts` (also from the cache), end to end test |
| Approval | Write access is checked on GitHub at each decision. The first decision wins. | `approvals.int-spec.ts` |
| Secrets | Only in environment variables. The GitHub key and tokens and the Gemini key are never stored, logged or sent to the browser. | Unit tests, search of the code |
| SQL injection | Prisma, and bound parameters in raw SQL. Every parameter is validated. | `security.int-spec.ts`, review of each raw query |
| Cross-site scripting | React escapes text, no raw HTML is used, and a Content-Security-Policy allows only scripts with the nonce of the response | End to end test with a pull request titled `<img onerror=…>` |
| CORS, CSRF | Only `FRONTEND_URL` may read answers. The cookie is not sent with requests that other sites make in the background. | `security.int-spec.ts` |
| Rate limits | 300 requests a minute for an address, fewer for sign-in, 10 password attempts a minute for an account. Counted in Redis for all processes. | `redis-throttler.storage.spec.ts` |
| Docker isolation | No network, not root, read-only, no capabilities, limits for CPU, memory, processes and time | Tests with real containers: `cd sandbox && npm run test:docker` |
| Containers of PatchGuard | Backend and frontend run as a normal user without capabilities. Only the sandbox service has the Docker socket. | Checked in the running container |
| Logs | No bodies, headers, tokens or keys | Unit tests |
| Dependencies | `npm audit`: frontend and sandbox have no known problem. Backend: see below. | 2026-12-27 |

## Known and accepted

- **Signing out does not end the token.** The cookie is deleted, but a copied token works until it expires, at most 8 hours. Deleting the user ends it at once.
- **Access to a repository is not checked continuously.** It is read when someone connects or refreshes. An open live stream checks again every 10 minutes, analytics can be 30 seconds old, and decisions always ask GitHub.
- **Registration says that an email is already in use**, so someone can test addresses. There is no email verification.
- **The API documentation is public** at `/api/docs`. It shows routes, not data.
- **Webhook bodies up to 25 MB are read before their signature is checked**, because the signature covers the body. This is GitHub's own limit.
- **Styles may be inline** in the Content-Security-Policy, because menus and charts need it.
- **The sandbox service controls Docker** on its computer, see [sandbox.md](sandbox.md). Containers share the kernel with the host.
- **`npm audit` reports `cron-parser`** (moderate, through BullMQ 5), which can be slow for hostile cron patterns. PatchGuard uses none. `glob` and `minimatch` are reported for development tools only (Jest and the Nest CLI).
- **Google may use what you send** to improve its products if your Gemini key is on the free tier. Use a paid key for private code.

Report a problem privately to the owner of the repository, not in a public issue.
