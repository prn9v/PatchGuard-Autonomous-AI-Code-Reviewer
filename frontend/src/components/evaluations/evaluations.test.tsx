import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it } from "vitest";
import { EvaluationView } from "@/components/evaluations/evaluation-view";
import { EvaluationsView } from "@/components/evaluations/evaluations-view";
import { evaluation, evaluationResult } from "@/test/analytics";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, pageOf, server } from "@/test/server";
import type { Benchmark } from "@/types/analytics";

const user = (role: "ADMIN" | "MEMBER") =>
  http.get(`${API}/auth/me`, () => HttpResponse.json({ data: { id: "u1", name: "Ada", email: "ada@example.com", avatarUrl: null, role } }));

const benchmark: Benchmark = {
  name: "patchguard-pull-requests",
  version: "1.0.0",
  geminiConfigured: false,
  model: null,
  fixtures: [
    { fixtureId: "a", group: "SECURITY", isCleanPR: false, source: "SYNTHETIC" },
    { fixtureId: "b", group: "CLEAN", isCleanPR: true, source: "REAL_WORLD" },
  ],
};
const tile = (label: string) => screen.getByText(label, { selector: "dt" }).parentElement as HTMLElement;

beforeEach(() => {
  navigation.go("/evaluations");
  server.use(
    user("ADMIN"),
    http.get(`${API}/evaluations/dataset`, () => HttpResponse.json({ data: benchmark })),
    http.get(`${API}/evaluations`, () => HttpResponse.json(pageOf([evaluation]))),
    http.get(`${API}/evaluations/eval-1`, () => HttpResponse.json({ data: evaluation })),
    http.get(`${API}/evaluations/eval-1/results`, () => HttpResponse.json(pageOf([evaluationResult]))),
  );
});

it("lists the runs and the size of the benchmark", async () => {
  renderWithProviders(<EvaluationsView />);
  const row = (await screen.findByRole("link", { name: "Static rules" })).closest("tr") as HTMLElement;
  expect(row).toHaveTextContent("1 of 2");
  expect(row).toHaveTextContent("50%");
  await waitFor(() => expect(tile("Pull requests in the benchmark")).toHaveTextContent("2"));
});

it("starts a run and opens it, without Gemini while no key is set", async () => {
  let sent: unknown;
  server.use(
    http.post(`${API}/evaluations/run`, async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ data: { ...evaluation, id: "eval-2" } }, { status: 202 });
    }),
  );
  renderWithProviders(<EvaluationsView />);
  await userEvent.click(await screen.findByRole("button", { name: "Run evaluation" }));
  expect(screen.getByText(/set GEMINI_API_KEY and GEMINI_MODEL/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  await waitFor(() => expect(navigation.url.pathname).toBe("/evaluations/eval-2"));
  expect(sent).toEqual({ engine: "STATIC_RULES", groups: [], useJudge: false });
});

it("shows why a run could not start", async () => {
  server.use(http.post(`${API}/evaluations/run`, () => failure(409, "Another evaluation is running")));
  renderWithProviders(<EvaluationsView />);
  await userEvent.click(await screen.findByRole("button", { name: "Run evaluation" }));
  await userEvent.click(screen.getByRole("button", { name: "Start" }));
  expect(await screen.findByText("Another evaluation is running")).toBeVisible();
});

it("does not offer a run to members", async () => {
  server.use(user("MEMBER"), http.get(`${API}/evaluations`, () => HttpResponse.json(pageOf([]))));
  renderWithProviders(<EvaluationsView />);
  expect(await screen.findByText(/An admin can run the benchmark/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Run evaluation" })).toBeNull();
});

it("shows the metrics and what was found in each pull request", async () => {
  renderWithProviders(<EvaluationView id="eval-1" />);
  expect(await screen.findByText("1 of 2 bugs were found")).toBeVisible();
  expect(tile("Precision")).toHaveTextContent("100%");
  expect(tile("False positive rate")).toHaveTextContent("Not measured");
  const result = (await screen.findByText("Show the last page of orders")).closest("details") as HTMLElement;
  expect(result).toHaveTextContent("Missed, wrong finding");
  await userEvent.click(within(result).getByText("Show the last page of orders"));
  expect(within(result).getByText("Known bug: The last page is empty")).toBeVisible();
  expect(within(result).getByText("Reported: Unused import")).toBeVisible();
});

it("shows progress and lets an admin cancel", async () => {
  let cancelled = false;
  const running = { ...evaluation, status: "RUNNING", completedFixtures: 1, completedAt: null };
  server.use(
    http.get(`${API}/evaluations/eval-1`, () => HttpResponse.json({ data: cancelled ? { ...running, status: "CANCELLED" } : running })),
    http.post(`${API}/evaluations/eval-1/cancel`, () => {
      cancelled = true;
      return HttpResponse.json({ data: { ...running, status: "CANCELLED" } });
    }),
  );
  renderWithProviders(<EvaluationView id="eval-1" />);
  expect(await screen.findByText(/1 of 2 pull requests reviewed/)).toBeVisible();
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(await screen.findByText("Cancelled")).toBeVisible();
});

it("says when the run does not exist", async () => {
  server.use(http.get(`${API}/evaluations/eval-1`, () => failure(404, "Evaluation not found")));
  renderWithProviders(<EvaluationView id="eval-1" />);
  expect(await screen.findByText("Evaluation not found")).toBeVisible();
});
