import { createHmac, randomUUID } from "node:crypto";
import { type APIRequestContext, expect, type Page } from "@playwright/test";

// The same values as in backend/test/support.
const WEBHOOK_SECRET = "integration-webhook-secret";
const GITHUB_URL = "http://localhost:4710";
export const ADMIN = { email: "admin@example.com", password: "end-to-end-admin" };

const event = {
  action: "opened",
  number: 7,
  installation: { id: 501 },
  repository: { id: 82, name: "payments", full_name: "acme/payments", default_branch: "main", owner: { login: "acme" } },
};

/** What GitHub sends when a pull request is opened. */
export function deliver(request: APIRequestContext, options: { id?: string; secret?: string } = {}) {
  const body = JSON.stringify(event);
  return request.post("/api/webhooks/github", {
    data: body,
    headers: {
      "Content-Type": "application/json",
      "X-GitHub-Event": "pull_request",
      "X-GitHub-Delivery": options.id ?? randomUUID(),
      "X-Hub-Signature-256": `sha256=${createHmac("sha256", options.secret ?? WEBHOOK_SECRET).update(body).digest("hex")}`,
    },
  });
}

/** The reviews on the pull request, from the stand-in for GitHub. */
export async function reviewsOnGithub(request: APIRequestContext): Promise<{ body: string }[]> {
  const response = await request.get(`${GITHUB_URL}/repos/acme/payments/pulls/7/reviews`, { headers: { Authorization: "Bearer installation:501" } });
  return response.json();
}

export async function signUp(page: Page, name: string): Promise<void> {
  await page.goto("/register");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}-${randomUUID()}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("a long enough password");
  await page.getByLabel("Repeat password").fill("a long enough password");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

export async function signIn(page: Page, { email, password } = ADMIN): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** The tests do not depend on the internet. */
export const withoutAvatars = (page: Page) => page.route("https://avatars.githubusercontent.com/**", (route) => route.fulfill({ status: 404 }));

/** Collects everything that the Content-Security-Policy blocks and every script error. */
export function watchForErrors(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    if (/Content.Security.Policy|hydrat/i.test(message.text())) problems.push(message.text());
  });
  page.on("dialog", (dialog) => {
    problems.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  return problems;
}
