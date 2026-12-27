import { expect, test } from "@playwright/test";
import { signIn, signUp, watchForErrors } from "./support";

test("an admin runs the benchmark and inspects a result", async ({ page }) => {
  const problems = watchForErrors(page);
  await signIn(page);
  await page.goto("/evaluations");
  await page.getByRole("button", { name: "Run evaluation" }).click();
  await page.getByLabel("Reviewer").click();
  await page.getByRole("option", { name: "Static rules" }).click();
  await page.getByRole("button", { name: "Start" }).click();

  await expect(page).toHaveURL(/\/evaluations\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Completed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^\d+ of 21 bugs were found$/)).toBeVisible();
  await expect(page.getByText(/^\d+ of 11 correct pull requests had a finding$/)).toBeVisible();

  const first = page.locator("details").first();
  await first.locator("summary").click();
  await expect(first.getByText(/^(Known bug|Reported): |Nothing was reported/).first()).toBeVisible();

  await page.goto("/analytics?tab=accuracy");
  await page.getByLabel("Reviewer").click();
  await page.getByRole("option", { name: "Static rules" }).click();
  await expect(page.getByText("Bugs found by group")).toBeVisible();
  expect(problems).toEqual([]);
});

test("the charts of every tab show stored reviews", async ({ page }) => {
  const problems = watchForErrors(page);
  await signIn(page);
  await page.goto("/analytics");
  await expect(page.locator(".recharts-line").first()).toBeVisible();
  await page.getByRole("tab", { name: "Tokens and cost" }).click();
  await expect(page.locator(".recharts-bar").first()).toBeVisible();
  await page.getByRole("tab", { name: "Rejected findings" }).click();
  await expect(page.getByText("Quoted code does not exist")).toBeVisible();
  await page.getByRole("tab", { name: "System" }).click();
  await expect(page.getByText("All workers connected")).toBeVisible();
  expect(problems).toEqual([]);
});

test("members cannot start an evaluation, not even through the API", async ({ page }) => {
  await signUp(page, "Member");
  await page.goto("/evaluations");
  await expect(page.getByText("Pull requests in the benchmark")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run evaluation" })).toHaveCount(0);
  expect((await page.request.post("/api/evaluations/run", { data: { engine: "STATIC_RULES" } })).status()).toBe(403);
});

test("shows loading, then the error, then the data", async ({ page }) => {
  await signIn(page);
  let broken = true;
  await page.route("**/api/analytics/overview*", async (route) => {
    if (!broken) return route.continue();
    await new Promise((resolve) => setTimeout(resolve, 300));
    return route.fulfill({ status: 503, json: { error: { statusCode: 503, code: "SERVICE_UNAVAILABLE", message: "The database is not available" } } });
  });
  await page.goto("/analytics");
  await expect(page.getByText("Loading the overview")).toBeAttached();
  await expect(page.getByText("The database is not available")).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: /try again/i }).click();
  await expect(page.getByText("Pull requests reviewed")).toBeVisible();
});
