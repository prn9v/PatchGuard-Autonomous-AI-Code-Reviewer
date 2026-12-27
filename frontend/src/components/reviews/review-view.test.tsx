import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";
import { ReviewView } from "@/components/reviews/review-view";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, finding, investigation, pageOf, review, server } from "@/test/server";
import type { AgentLog, Investigation, Review } from "@/types/api";

/** jsdom has no EventSource. This one is driven by the test. */
class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static opened: FakeEventSource[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
  emit(event: string) {
    this.dispatchEvent(new MessageEvent(event, { data: "{}" }));
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

const log: AgentLog = {
  id: "log-1",
  agentName: "Finding Critic",
  inputSummary: "2 findings",
  outputSummary: "1 accepted, 1 rejected",
  executionTime: 2500,
  inputTokens: 900,
  outputTokens: 100,
  model: "gemini-test",
  status: "SUCCEEDED",
  createdAt: "2026-12-01T10:01:00.000Z",
};

/** What the server has now. A test changes it and lets the stream report it. */
let current: { review: Review; investigation: Investigation; findings: (typeof finding)[] };

beforeEach(() => {
  FakeEventSource.opened = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  current = { review, investigation, findings: [finding] };
  server.use(
    http.get(`${API}/reviews/rev-1`, () => HttpResponse.json({ data: current.review })),
    http.get(`${API}/reviews/rev-1/investigation`, () => HttpResponse.json({ data: current.investigation })),
    http.get(`${API}/reviews/rev-1/logs`, () => HttpResponse.json(pageOf([log]))),
    http.get(`${API}/reviews/rev-1/findings`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      const matches = current.findings.filter(
        (item) =>
          item.status === query.get("status") &&
          (!query.get("severity") || item.severity === query.get("severity")) &&
          (!query.get("category") || item.category === query.get("category")),
      );
      return HttpResponse.json(pageOf(matches));
    }),
  );
});

const running = () => {
  current = {
    review: { ...review, status: "RUNNING", summary: null, completedAt: null },
    investigation: {
      ...investigation,
      status: "RUNNING",
      progress: { ...investigation.progress!, stage: "INVESTIGATING" },
      findings: { candidates: 0, accepted: 0, rejected: 0 },
    },
    findings: [],
  };
};

it("shows a finding with its evidence, impact, fix and confidence", async () => {
  renderWithProviders(<ReviewView id="rev-1" />);
  expect(await screen.findByRole("heading", { name: finding.title })).toBeVisible();
  for (const text of [
    "src/payments.ts:10–12",
    finding.description,
    "WHERE id = '${id}'",
    finding.impact,
    "Use a bound parameter.",
    "90% confidence",
    "Confirmed",
    "SQL injection",
  ]) {
    expect(screen.getByText(text)).toBeVisible();
  }
  expect(await screen.findByText("12,345")).toBeVisible();
  expect(screen.getByText("Payments")).toBeVisible();
  expect(screen.getByText("1 min 30 s")).toBeVisible();
  // A finished review has no live connection.
  expect(FakeEventSource.opened).toHaveLength(0);
});

it("filters findings by severity and category through the address", async () => {
  renderWithProviders(<ReviewView id="rev-1" />);
  await screen.findByRole("heading", { name: finding.title });
  await userEvent.click(screen.getByRole("combobox", { name: "Severity" }));
  await userEvent.click(await screen.findByRole("option", { name: "Low" }));
  expect(await screen.findByText("No findings match")).toBeVisible();
  expect(navigation.url.search).toBe("?severity=LOW");

  act(() => navigation.go("/?category=SQL_INJECTION"));
  expect(await screen.findByRole("heading", { name: finding.title })).toBeVisible();
});

it("shows rejected findings with the reason, the checks, files and agent history", async () => {
  current.findings = [
    finding,
    {
      ...finding,
      id: "find-2",
      title: "Imagined problem",
      status: "REJECTED",
      rejectionReason: "UNKNOWN_FILE",
      criticNotes: "src/none.ts cannot be read.",
    },
  ];
  renderWithProviders(<ReviewView id="rev-1" />);
  await userEvent.click(await screen.findByRole("tab", { name: "Rejected 1" }));
  expect(await screen.findByRole("heading", { name: "Imagined problem" })).toBeVisible();
  expect(screen.getByText("The file does not exist.")).toBeVisible();
  expect(screen.queryByRole("heading", { name: finding.title })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: "Checks 1" }));
  expect(screen.getByText("A payment can be charged twice")).toBeVisible();
  await userEvent.click(screen.getByRole("tab", { name: "Changed files 2" }));
  expect(screen.getByText("POST /payments/:id/pay")).toBeVisible();
  expect(screen.getByText("Not investigated: Not source code")).toBeVisible();
  await userEvent.click(screen.getByRole("tab", { name: "Agent history" }));
  expect(await screen.findByText("1 accepted, 1 rejected")).toBeVisible();
  expect(screen.getByText("2.5 s, 1,000 tokens (900 in, 100 out), gemini-test")).toBeVisible();
});

it("follows a running review live until it ends", async () => {
  running();
  renderWithProviders(<ReviewView id="rev-1" />);
  expect(await screen.findByText("Connecting")).toBeVisible();
  expect(await screen.findByText("No findings yet")).toBeVisible();
  expect((await screen.findByText("Look for defects")).closest("li")).toHaveAttribute("aria-current", "step");
  const [source] = FakeEventSource.opened;
  expect(source?.url).toBe("/api/reviews/rev-1/stream");
  act(() => source?.open());
  expect(screen.getByText("Live")).toBeVisible();

  current.findings = [finding];
  act(() => source?.emit("finding_accepted"));
  expect(await screen.findByRole("heading", { name: finding.title })).toBeVisible();

  current = { review, investigation, findings: [finding] };
  act(() => source?.emit("stream_end"));
  expect(await screen.findByText("Completed")).toBeVisible();
  expect(screen.queryByText("Live")).not.toBeInTheDocument();
  expect(source?.readyState).toBe(FakeEventSource.CLOSED);
  expect(FakeEventSource.opened).toHaveLength(1);
});

it("says when the live connection is lost, and connects again", async () => {
  running();
  renderWithProviders(<ReviewView id="rev-1" />);
  await screen.findByText("Connecting");
  const [source] = FakeEventSource.opened;
  act(() => source?.fail(0));
  expect(screen.getByText("Connection lost, reconnecting")).toBeVisible();
  act(() => source?.open());
  expect(screen.getByText("Live")).toBeVisible();

  // After an HTTP error the browser gives up, so the page opens a new connection.
  vi.useFakeTimers();
  try {
    act(() => source?.fail(FakeEventSource.CLOSED));
    act(() => vi.advanceTimersByTime(5_000));
  } finally {
    vi.useRealTimers();
  }
  expect(FakeEventSource.opened).toHaveLength(2);
});

it("explains a failure and continues the review on request", async () => {
  current.review = { ...review, status: "FAILED", summary: null, failureReason: "Gemini did not answer in time." };
  let body: unknown;
  server.use(
    http.post(`${API}/reviews/pr-1/start`, async ({ request }) => {
      body = await request.json();
      running();
      return HttpResponse.json({ data: current.review }, { status: 202 });
    }),
  );
  renderWithProviders(<ReviewView id="rev-1" />);
  expect(within(await screen.findByRole("alert")).getByText(/Gemini did not answer in time/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Continue review" }));
  expect(await screen.findByText("Running")).toBeVisible();
  expect(body).toEqual({ restart: false });
  await waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));
});

it("asks before it discards results, and shows why a start was refused", async () => {
  let body: unknown;
  server.use(
    http.post(`${API}/reviews/pr-1/start`, async ({ request }) => {
      body = await request.json();
      return failure(503, "Gemini is not configured on this server");
    }),
  );
  renderWithProviders(<ReviewView id="rev-1" />);
  await userEvent.click(await screen.findByRole("button", { name: "Review again" }));
  expect(body).toBeUndefined();
  await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Review again" }));
  expect(await screen.findByText("Gemini is not configured on this server")).toBeVisible();
  expect(body).toEqual({ restart: true });
});

it("cancels a running review", async () => {
  running();
  server.use(
    http.post(`${API}/reviews/rev-1/cancel`, () => {
      current.review = { ...current.review, status: "CANCELLED" };
      return HttpResponse.json({ data: current.review });
    }),
  );
  renderWithProviders(<ReviewView id="rev-1" />);
  await userEvent.click(await screen.findByRole("button", { name: "Cancel review" }));
  expect(await screen.findByText("Cancelled")).toBeVisible();
});

it("explains a review that cannot be seen", async () => {
  server.use(http.get(`${API}/reviews/rev-1`, () => failure(404, "Review not found")));
  renderWithProviders(<ReviewView id="rev-1" />);
  expect(await screen.findByText("Review not found")).toBeVisible();
});
