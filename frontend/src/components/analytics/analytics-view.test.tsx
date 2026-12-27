import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it } from "vitest";
import { AnalyticsView } from "@/components/analytics/analytics-view";
import { latency, overview, summary } from "@/test/analytics";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, pageOf, repositoriesHandler, server } from "@/test/server";

const user = (role: "ADMIN" | "MEMBER") =>
  http.get(`${API}/auth/me`, () => HttpResponse.json({ data: { id: "u1", name: "Ada", email: "ada@example.com", avatarUrl: null, role } }));
const tile = (label: string) => screen.getByText(label, { selector: "dt" }).parentElement as HTMLElement;

/** Every query of the overview, to check what the filters send. */
let asked: URLSearchParams[];

beforeEach(() => {
  asked = [];
  navigation.go("/analytics");
  server.use(
    user("MEMBER"),
    repositoriesHandler,
    http.get(`${API}/analytics/overview`, ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json({ data: overview });
    }),
    http.get(`${API}/analytics/latency`, () => HttpResponse.json({ data: latency })),
  );
});

it("shows the numbers of the server, and says when accuracy was not measured", async () => {
  renderWithProviders(<AnalyticsView />);
  expect(await screen.findByText("Pull requests reviewed")).toBeVisible();
  expect(tile("Pull requests reviewed")).toHaveTextContent("12");
  expect(tile("Findings")).toHaveTextContent("23");
  expect(tile("Critical vulnerabilities")).toHaveTextContent("3");
  expect(tile("Verified findings")).toHaveTextContent("5");
  expect(tile("Average review time")).toHaveTextContent("1 min 35 s");
  expect(tile("False positive rate")).toHaveTextContent("Not measured");
});

it("links the false positive rate to the benchmark run that it comes from", async () => {
  server.use(http.get(`${API}/analytics/overview`, () => HttpResponse.json({ data: { ...overview, benchmark: summary } })));
  renderWithProviders(<AnalyticsView />);
  expect(await screen.findByRole("link", { name: "Last benchmark" })).toHaveAttribute("href", "/evaluations/eval-1");
  expect(tile("False positive rate")).toHaveTextContent("9.1%");
});

it("asks for the chosen period and repository", async () => {
  navigation.go("/analytics?period=7&repository=repo-1");
  renderWithProviders(<AnalyticsView />);
  await screen.findByText("Pull requests reviewed");
  const query = asked[0];
  expect(query?.get("repositoryId")).toBe("repo-1");
  const days = (Date.now() - Date.parse(query?.get("from") ?? "")) / 86_400_000;
  expect(days).toBeGreaterThanOrEqual(6);
  expect(days).toBeLessThan(7);
});

it("offers every chart as a table, without days that had no review", async () => {
  renderWithProviders(<AnalyticsView />);
  const chart = (await screen.findByText("Review time")).closest("[data-slot=card]") as HTMLElement;
  await userEvent.click(within(chart).getByRole("button", { name: /table/i }));
  const rows = within(chart).getAllByRole("row");
  expect(rows).toHaveLength(2);
  expect(rows[1]).toHaveTextContent("Dec 26");
  expect(rows[1]).toHaveTextContent("2 min 0 s");
});

it("shows an empty chart as a sentence", async () => {
  renderWithProviders(<AnalyticsView />);
  expect(await screen.findByText("The sandbox did not run in this period.")).toBeVisible();
});

it("shows an error and loads again on request", async () => {
  let broken = true;
  server.use(http.get(`${API}/analytics/overview`, () => (broken ? failure(500, "Database is away") : HttpResponse.json({ data: overview }))));
  renderWithProviders(<AnalyticsView />);
  const retry = await screen.findByRole("button", { name: /try again/i });
  broken = false;
  await userEvent.click(retry);
  expect(await screen.findByText("Pull requests reviewed")).toBeVisible();
});

it("invites to run the benchmark instead of showing an accuracy of zero", async () => {
  navigation.go("/analytics?tab=accuracy");
  server.use(http.get(`${API}/analytics/accuracy`, () => HttpResponse.json({ data: { period: overview.period, engine: "GEMINI", latest: null, history: [], categories: [] } })));
  renderWithProviders(<AnalyticsView />);
  expect(await screen.findByText("Accuracy was not measured yet")).toBeVisible();
});

it("lists past reviews with their numbers", async () => {
  navigation.go("/analytics?tab=history");
  server.use(
    http.get(`${API}/analytics/review-history`, () =>
      HttpResponse.json(
        pageOf([
          { reviewId: "rev-1", status: "COMPLETED", pullRequestId: "pr-1", prNumber: 7, title: "Add role check", repositoryFullName: "acme/api", startedAt: "2026-12-26T10:00:00.000Z", duration: 90_000, findings: 2, criticalFindings: 1, verifiedFindings: 0, tokens: 12_345, estimatedCost: null, sandboxTime: null },
        ]),
      ),
    ),
  );
  renderWithProviders(<AnalyticsView />);
  const row = (await screen.findByRole("link", { name: "Add role check" })).closest("tr") as HTMLElement;
  expect(row).toHaveTextContent("1 min 30 s");
  expect(row).toHaveTextContent("12.3K");
  expect(row).toHaveTextContent("Price unknown");
});

it("shows the state of the workers only to admins", async () => {
  navigation.go("/analytics?tab=system");
  const { unmount } = renderWithProviders(<AnalyticsView />);
  await screen.findByText("Review time");
  expect(screen.queryByRole("tab", { name: "System" })).toBeNull();
  unmount();

  server.use(
    user("ADMIN"),
    http.get(`${API}/analytics/system`, () =>
      HttpResponse.json({ data: { queues: [{ name: "ai-reviews", workers: 0, waiting: 4, active: 0, delayed: 0, failed: 0 }], history: [] } }),
    ),
  );
  renderWithProviders(<AnalyticsView />);
  expect(await screen.findByText("Worker missing")).toBeVisible();
});
