import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { ReviewView } from "@/components/reviews/review-view";
import { renderWithProviders } from "@/test/render";
import { API, failure, finding, investigation, pageOf, review, server } from "@/test/server";
import type { ApprovalRequest, ApprovalState, Publication, Review, SuggestedPatch, VerificationRun } from "@/types/api";

const request: ApprovalRequest = {
  id: "app-1",
  revision: 1,
  status: "PENDING",
  requestedBy: null,
  decidedBy: null,
  note: null,
  createdAt: "2026-12-01T10:02:00.000Z",
  expiresAt: "2026-12-08T10:02:00.000Z",
  decidedAt: null,
};
const comment = { findingId: "find-1", path: "src/payments.ts", line: 12, startLine: 10, body: "[HIGH] SQL injection" };
const patch: SuggestedPatch = {
  id: "patch-1",
  findingId: "find-1",
  findingTitle: "SQL injection in the lookup",
  status: "PROPOSED",
  filePath: "src/payments.ts",
  startLine: 10,
  endLine: 10,
  originalCode: "query(`${id}`)",
  suggestedCode: "query('$1', [id])",
  unifiedDiff: "@@ -10,1 +10,1 @@\n-query(`${id}`)\n+query('$1', [id])\n",
  explanation: "Binds the value.",
  failureReason: null,
  createdAt: "2026-12-01T10:03:00.000Z",
  decidedAt: null,
};
const execution: VerificationRun = {
  id: "ver-1",
  status: "COMPLETED",
  target: "HEAD",
  executionEnvironment: "Node.js",
  projectRoot: "",
  commitSha: "abcdef1234567890",
  startedAt: "2026-12-01T10:01:00.000Z",
  completedAt: "2026-12-01T10:01:10.000Z",
  duration: 10_000,
  exitCode: 1,
  notes: ["ESLint is not configured."],
  steps: [
    { kind: "test", tool: "Jest", command: "jest --ci", outcome: "FAILED", exitCode: 1, durationMs: 4200, testCount: 2, stdout: "1 failed", stderr: "" },
  ],
  results: [
    { id: "res-1", findingId: "find-1", kind: "FINDING", testName: "Lookup", status: "PARTIALLY_VERIFIED", output: "A test of this file fails.", errorOutput: null },
    { id: "res-2", findingId: null, kind: "TEST", testName: "rejects quotes", status: "FAILED", output: null, errorOutput: "Expected 0 rows" },
    { id: "res-3", findingId: null, kind: "TEST", testName: "finds a payment", status: "PASSED", output: null, errorOutput: null },
  ],
};

let current: {
  review: Review;
  approval: ApprovalState;
  publication: Publication;
  patches: SuggestedPatch[];
  verification: VerificationRun[];
};
let sent: { path: string; body: unknown }[];

beforeEach(() => {
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      close() {}
    },
  );
  sent = [];
  current = {
    review: { ...review, status: "AWAITING_APPROVAL" },
    approval: { reviewStatus: "AWAITING_APPROVAL", current: request, history: [request], canDecide: true, reason: null },
    publication: { preview: { body: "PatchGuard Automated Review", comments: [comment], inSummary: [], withheld: [] }, reviews: [] },
    patches: [],
    verification: [execution],
  };
  const get = (path: string, read: () => unknown) =>
    http.get(`${API}/reviews/rev-1${path}`, () => HttpResponse.json({ data: read() }));
  server.use(
    get("", () => current.review),
    get("/investigation", () => investigation),
    get("/approval", () => current.approval),
    get("/publication", () => current.publication),
    get("/patches", () => current.patches),
    get("/verification", () => current.verification),
    http.get(`${API}/reviews/rev-1/findings`, () => HttpResponse.json(pageOf([finding]))),
  );
});

/** Records the request, then lets the server state change. */
const accepts = (path: string, change: () => void = () => {}) =>
  server.use(
    http.post(`${API}/reviews/rev-1/${path}`, async ({ request: incoming }) => {
      const text = await incoming.text();
      sent.push({ path, body: text ? JSON.parse(text) : null });
      change();
      return HttpResponse.json({ data: current.approval }, { status: 202 });
    }),
  );
const show = async (tab?: string) => {
  renderWithProviders(<ReviewView id="rev-1" />);
  if (tab) await userEvent.click(await screen.findByRole("tab", { name: tab }));
};
const click = async (name: string, within_: HTMLElement = document.body) =>
  userEvent.click(await within(within_).findByRole("button", { name }));

it("opens on the decision, and publishes only after a confirmation", async () => {
  accepts("approval", () => {
    current.review = { ...review, status: "COMPLETED" };
    current.approval = {
      ...current.approval,
      current: null,
      history: [{ ...request, status: "APPROVED", decidedBy: { id: "u-1", name: "Dana" }, decidedAt: request.createdAt }],
    };
  });
  await show();
  expect(await screen.findByText("This review waits for your decision")).toBeVisible();
  expect(await screen.findByRole("heading", { name: finding.title })).toBeVisible();
  await click("Approve and publish");
  expect(sent).toEqual([]);
  await click("Publish review", screen.getByRole("alertdialog"));
  expect(await screen.findByText("Completed")).toBeVisible();
  expect(sent).toEqual([{ path: "approval", body: { approvalId: "app-1", action: "APPROVE" } }]);
});

it("explains why someone may not decide, and offers them nothing to press", async () => {
  current.approval = { ...current.approval, canDecide: false, reason: "You need write access on GitHub." };
  await show();
  expect(await screen.findByText("You need write access on GitHub.")).toBeVisible();
  for (const name of ["Approve and publish", "Suggest fixes", "Reject", "Edit", "Leave out"]) {
    expect(await screen.findByRole("button", { name })).toBeDisabled();
  }
});

it("sends only the fields of a finding that were edited, and shows why an edit was refused", async () => {
  server.use(
    http.post(`${API}/reviews/rev-1/approval`, async ({ request: incoming }) => {
      sent.push({ path: "approval", body: await incoming.json() });
      return failure(422, "Line 99 does not exist");
    }),
  );
  await show();
  await click("Edit");
  const form = screen.getByRole("form");
  await click("Save changes", form);
  expect(within(form).getByRole("alert")).toHaveTextContent("Nothing is changed yet.");
  await userEvent.clear(within(form).getByLabelText("Last line"));
  await userEvent.type(within(form).getByLabelText("Last line"), "99");
  await click("Save changes", form);
  await waitFor(() => expect(within(form).getByRole("alert")).toHaveTextContent("Line 99 does not exist"));
  expect(sent[0]?.body).toEqual({ approvalId: "app-1", action: "EDIT", edits: [{ findingId: "find-1", endLine: 99 }] });
});

it("asks what to look at before it investigates a finding again", async () => {
  accepts("reinvestigate");
  await show();
  await screen.findByRole("heading", { name: finding.title });
  await userEvent.click(screen.getAllByRole("button", { name: "Investigate again" })[1]!);
  const dialog = screen.getByRole("alertdialog");
  const confirm = within(dialog).getByRole("button", { name: "Investigate again" });
  expect(confirm).toBeDisabled();
  await userEvent.type(within(dialog).getByRole("textbox"), "Check the caller");
  await userEvent.click(confirm);
  await waitFor(() =>
    expect(sent).toEqual([
      { path: "reinvestigate", body: { approvalId: "app-1", note: "Check the caller", findingIds: ["find-1"] } },
    ]),
  );
});

it("rejects a review with an optional reason", async () => {
  accepts("reject");
  await show();
  await click("Reject");
  await click("Reject review", screen.getByRole("alertdialog"));
  await waitFor(() => expect(sent).toEqual([{ path: "reject", body: { approvalId: "app-1" } }]));
});

it("shows results, failed tests, verdicts and logs of the sandbox", async () => {
  await show("Verification");
  expect(await screen.findByText("rejects quotes")).toBeVisible();
  expect(screen.getByText("Expected 0 rows")).toBeVisible();
  expect(await screen.findByText("A test of this file fails.")).toBeVisible();
  expect(screen.getByText("Partially verified")).toBeVisible();
  expect(screen.getByText("ESLint is not configured.")).toBeVisible();
  expect(screen.getByText("10.0 s")).toBeVisible();
  await userEvent.click(screen.getByText("Jest"));
  expect(screen.getByText("1 failed")).toBeVisible();
});

it("asks for fixes, then shows original, suggestion and diff, and approves one", async () => {
  accepts("patches", () => {
    current.patches = [patch];
  });
  accepts("patches/patch-1/approve", () => {
    current.patches = [{ ...patch, status: "APPROVED" }];
  });
  await show("Fixes");
  await click("Suggest fixes");
  expect(await screen.findByRole("region", { name: "Original code" })).toHaveTextContent("query(`${id}`)");
  expect(screen.getByRole("region", { name: "Suggested code" })).toHaveTextContent("query('$1', [id])");
  expect(screen.getByText("@@ -10,1 +10,1 @@")).toBeVisible();
  await click("Approve fix");
  expect(await screen.findByText("Approved")).toBeVisible();
  expect(screen.getByRole("button", { name: "Approve fix" })).toBeDisabled();
  expect(sent[0]).toEqual({ path: "patches", body: { approvalId: "app-1" } });
});

it("previews what will be posted, and links to it afterwards", async () => {
  current.publication = {
    preview: null,
    reviews: [
      {
        id: "pub-1",
        githubReviewId: "77",
        reviewStatus: "PUBLISHED",
        htmlUrl: "https://github.com/octo/pay/pull/7#pullrequestreview-77",
        body: "PatchGuard Automated Review",
        comments: [comment],
        failureReason: null,
        publishedBy: { id: "u-1", name: "Dana" },
        publishedAt: "2026-12-01T10:05:00.000Z",
        createdAt: "2026-12-01T10:05:00.000Z",
      },
    ],
  };
  await show("Publication");
  expect(await screen.findByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/octo/pay/pull/7#pullrequestreview-77",
  );
  expect(screen.getByText("src/payments.ts:10–12")).toBeVisible();
  expect(screen.getByText("[HIGH] SQL injection")).toBeVisible();
});
