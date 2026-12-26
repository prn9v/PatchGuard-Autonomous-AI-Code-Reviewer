# Set up the GitHub App

PatchGuard reads repositories as a GitHub App. You register the app once per environment.

## 1. Make the webhook reachable

Webhooks bring changes in within seconds. Without them PatchGuard still works: it reads open pull requests from GitHub every 5 minutes, and when you choose **Check GitHub now** on the Pull requests page.

GitHub has to reach `POST /api/webhooks/github` on the backend (port 4000). For local development, use a tunnel, for example:

```bash
npx smee-client --url https://smee.io/<your-channel> --target http://localhost:4000/api/webhooks/github
```

Create the channel at <https://smee.io/new>. Anyone who knows the channel address can read what passes through it, so use it only with test repositories. A private tunnel such as `cloudflared` or `ngrok` to port 4000 works too.

## 2. Register the app

Open <https://github.com/settings/apps/new>, or the same page under your organization's settings.

| Field | Value |
| --- | --- |
| Homepage URL | `http://localhost:3000` |
| Callback URL | `http://localhost:3000/settings/github/callback` |
| Request user authorization (OAuth) during installation | **On.** PatchGuard uses it to confirm which repositories each person can read. |
| Webhook URL | Your smee channel, or `https://<tunnel>/api/webhooks/github` |
| Webhook secret | Output of `openssl rand -hex 32` |
| Repository permissions | Contents: read-only. Pull requests: **read and write**, to publish reviews. Metadata: read-only (automatic). |
| Subscribe to events | Pull request |

GitHub always sends the `installation` and `installation_repositories` events, so they are not in the list.

Leave the webhook's content type as `application/json`.

**If you registered the app before reviews could be published:** open the app's **Permissions & events** page, set Pull requests to read and write, and save. Then accept the new permission for each installation: GitHub sends an email, and shows the request under **Settings > Applications > Installed GitHub Apps**. Until then, publishing fails with a message that says so.

## 3. Copy the credentials

Put these in `infrastructure/.env` when you use Docker Compose, or in `backend/.env` when you run the backend directly.

| Variable | Where to find it |
| --- | --- |
| `GITHUB_APP_ID` | "App ID" on the app's page |
| `GITHUB_APP_SLUG` | The last part of the app's public link, `github.com/apps/<slug>` |
| `GITHUB_APP_CLIENT_ID` | "Client ID" on the app's page |
| `GITHUB_APP_CLIENT_SECRET` | "Generate a new client secret" |
| `GITHUB_APP_PRIVATE_KEY` | "Generate a private key", then `base64 -w0 key.pem` (macOS: `base64 -i key.pem`) |
| `GITHUB_WEBHOOK_SECRET` | The secret from step 2 |

Restart the backend. All six are needed before the connect buttons appear.

## 4. Connect

1. Sign in to PatchGuard, open **Settings** and choose **Install the GitHub App**.
2. Pick the repositories. GitHub sends you back and PatchGuard imports the ones you can read.
3. Pull requests that are already open are imported at once. New ones appear a few seconds after you open them, or within 5 minutes if GitHub cannot reach your webhook.

With a Gemini key, every imported open pull request is reviewed, which uses tokens.

After you add repositories to the installation, choose **Refresh my access** in Settings.

## If something does not arrive

- Choose **Check GitHub now** on the Pull requests page. It names each account or repository that GitHub refused.
- On GitHub, the app's **Advanced** page lists each delivery with the response. `401` means that the secrets differ. `503` means that the backend has no webhook secret.
- An admin can list processing results at `GET /api/webhooks/events` and retry a failed event with `POST /api/webhooks/events/:id/retry`. **Redeliver** on GitHub also retries a failed event.
