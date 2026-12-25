import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { PullRequestDetailView } from "@/components/pull-requests/pull-request-detail-view";
import { renderWithProviders } from "@/test/render";
import { API, failure, finding, pageOf, pullRequest, review, server } from "@/test/server";
import type { PullRequestDetail, PullRequestFile } from "@/types/api";

const detail: PullRequestDetail = {
  ...pullRequest,
  description: "Only admins may pay out.",
  commitSha: "a".repeat(40),
  baseCommitSha: "b".repeat(40),
  additions: 12,
  deletions: 3,
  changedFiles: 2,
  commitCount: 1,
  commits: [
    { sha: "a".repeat(40), message: "Check role\n\nbody", authorName: "octo-dev", committedAt: null },
  ],
  reviews: [],
};
const file: PullRequestFile = {
  id: "f1",
  filename: "src/payouts.ts",
  previousFilename: null,
  status: "modified",
  additions: 12,
  deletions: 3,
  changes: 15,
  patch: "@@ -1 +1 @@\n-old\n+new",
};

it("shows files, commits and the place for findings", async () => {
  server.use(
    http.get(`${API}/pull-requests/pr-1`, () => HttpResponse.json({ data: detail })),
    http.get(`${API}/pull-requests/pr-1/files`, () =>
      HttpResponse.json(pageOf([file, { ...file, id: "f2", filename: "logo.png", patch: null }])),
    ),
  );
  renderWithProviders(<PullRequestDetailView id="pr-1" />);
  expect(await screen.findByRole("heading", { name: "Add role check" })).toBeVisible();
  expect(await screen.findByText("src/payouts.ts")).toBeVisible();
  expect(screen.getByText("+new")).toBeInTheDocument();
  expect(screen.getByText(/does not provide a text diff/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "Commits 1" }));
  expect(screen.getByText("Check role")).toBeVisible();
  await userEvent.click(screen.getByRole("tab", { name: "Findings" }));
  expect(screen.getByText("No findings to show")).toBeVisible();
});

it("shows the findings of the current commit and links to the investigation", async () => {
  const reviews = [review, { ...review, id: "old", commitSha: "c".repeat(40) }];
  server.use(
    http.get(`${API}/pull-requests/pr-1`, () => HttpResponse.json({ data: { ...detail, reviews } })),
    http.get(`${API}/pull-requests/pr-1/files`, () => HttpResponse.json(pageOf([file]))),
    http.get(`${API}/reviews/rev-1/findings`, () => HttpResponse.json(pageOf([finding]))),
  );
  renderWithProviders(<PullRequestDetailView id="pr-1" />);
  await userEvent.click(await screen.findByRole("tab", { name: "Findings" }));
  expect(await screen.findByRole("heading", { name: finding.title })).toBeVisible();
  expect(screen.getByRole("link", { name: "Open the investigation" })).toHaveAttribute("href", "/reviews/rev-1");
});

it("explains a pull request that cannot be seen", async () => {
  server.use(http.get(`${API}/pull-requests/nope`, () => failure(404, "Pull request not found")));
  renderWithProviders(<PullRequestDetailView id="nope" />);
  expect(await screen.findByText("Pull request not found")).toBeVisible();
});
