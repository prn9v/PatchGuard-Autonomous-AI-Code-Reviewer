import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { deliver, reviewsOnGithub, signUp, watchForErrors, withoutAvatars } from "./support";

const TITLE = "Simplify <img src=x onerror=alert(1)> payments";

test.describe.configure({ mode: "serial" });

let page: Page;
let problems: string[];
let reviewUrl: string;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  problems = watchForErrors(page);
  await withoutAvatars(page);
});
test.afterAll(() => page.close());

test("sends visitors to sign in and back", async () => {
  await page.goto("/evaluations");
  await expect(page).toHaveURL(/\/login\?next=%2Fevaluations$/);
});

test("a new user connects GitHub and sees only their repositories", async () => {
  await signUp(page, "Dev");
  await page.goto("/settings");
  await page.getByRole("button", { name: "The app is already installed" }).click();
  await expect(page).toHaveURL(/\/settings\/github\/callback/);
  await page.getByRole("link", { name: "View repositories" }).click();
  const rows = page.locator("tbody").getByRole("row");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("payments");
});

test("a webhook starts exactly one review, however often it arrives", async ({ request }) => {
  expect((await deliver(request, { secret: "wrong" })).status()).toBe(401);
  const id = randomUUID();
  expect((await deliver(request, { id })).status()).toBe(202);
  expect((await deliver(request, { id })).ok()).toBe(true);
  expect((await deliver(request)).ok()).toBe(true);

  await expect(async () => {
    await page.goto("/pull-requests");
    await expect(page.getByRole("link", { name: TITLE })).toBeVisible({ timeout: 1_000 });
  }).toPass();
  const reviews = await page.request.get("/api/analytics/review-history");
  expect((await reviews.json()).meta.total).toBe(1);
});

test("the review runs, is verified in the sandbox and waits for a person", async ({ request }) => {
  const history = await page.request.get("/api/analytics/review-history");
  reviewUrl = `/reviews/${(await history.json()).data[0].reviewId}`;
  await page.goto(reviewUrl);
  await expect(page.getByText("This review waits for your decision")).toBeVisible();
  await expect(page.getByText("A payment can be charged twice").first()).toBeVisible();
  // The title of a pull request is text, never HTML.
  await expect(page.getByText(TITLE).first()).toBeVisible();
  expect(await reviewsOnGithub(request)).toHaveLength(0);

  await page.getByRole("tab", { name: "Verification" }).click();
  await expect(page.getByText("Jest").first()).toBeVisible();
});

test("people without access to the repository cannot see the review", async ({ browser }) => {
  const other = await browser.newPage();
  await signUp(other, "Stranger");
  await other.goto(reviewUrl);
  await expect(other.getByText(/not found/i)).toBeVisible();
  const id = reviewUrl.split("/").at(-1);
  const decision = await other.request.post(`/api/reviews/${id}/approval`, { data: { approvalId: randomUUID(), action: "APPROVE" } });
  expect(decision.status()).toBe(404);
  await other.close();
});

test("the review is published once after approval, and the page follows live", async ({ request }) => {
  await page.goto(reviewUrl);
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await page.getByRole("button", { name: "Publish review" }).click();
  await expect(page.getByText("This review waits for your decision")).toBeHidden();
  await page.getByRole("tab", { name: "Publication" }).click();
  await expect(page.getByRole("link", { name: /GitHub/ }).last()).toBeVisible();
  const reviews = await reviewsOnGithub(request);
  expect(reviews).toHaveLength(1);
  expect(reviews[0]?.body).toContain("PatchGuard");
});

test("analytics count the review", async () => {
  await expect(async () => {
    await page.goto("/analytics");
    const tile = page.locator("div", { has: page.locator("> dt", { hasText: "Pull requests reviewed" }) });
    await expect(tile.locator("dd").first()).toHaveText("1", { timeout: 2_000 });
  }).toPass({ timeout: 45_000 });
  await page.getByRole("tab", { name: "Review history" }).click();
  await expect(page.getByRole("link", { name: TITLE })).toBeVisible();
});

test("no page broke the Content-Security-Policy or ran a foreign script", () => {
  expect(problems).toEqual([]);
});
