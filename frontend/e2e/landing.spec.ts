import { expect, test } from "@playwright/test";
import { signIn, watchForErrors } from "./support";

test("the landing page leads visitors to an account and people with a session to the dashboard", async ({ page }) => {
  const problems = watchForErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Create account" }).first().click();
  await expect(page).toHaveURL(/\/register$/);

  await signIn(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Open dashboard" }).first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(problems).toEqual([]);
});

test("a commit always draws the same cloth", async ({ page }) => {
  await page.goto("/");
  const input = page.getByLabel("Try one of your commits");
  const cloth = page.locator("section", { has: input }).locator("svg path");
  const before = await cloth.getAttribute("d");
  await input.fill("58002a2");
  await expect(cloth).not.toHaveAttribute("d", before ?? "");
  await input.fill("e1edf3a");
  await expect(cloth).toHaveAttribute("d", before ?? "");
});
