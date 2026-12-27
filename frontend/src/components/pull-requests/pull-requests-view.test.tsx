import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PullRequestsView } from "@/components/pull-requests/pull-requests-view";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, pageOf, pullRequest, repositoriesHandler, server } from "@/test/server";

describe("PullRequestsView", () => {
  const list = (respond: (params: URLSearchParams) => Response) =>
    server.use(
      http.get(`${API}/pull-requests`, ({ request }) => respond(new URL(request.url).searchParams)),
    );

  beforeEach(() => {
    navigation.go("/pull-requests");
    server.use(repositoriesHandler);
  });

  it("shows a loading state, then the pull requests", async () => {
    list(() => HttpResponse.json(pageOf([pullRequest])));
    renderWithProviders(<PullRequestsView />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    const link = await screen.findByRole("link", { name: "Add role check" });
    expect(link).toHaveAttribute("href", "/pull-requests/pr-1");
    expect(screen.getByText("acme/api #7")).toBeVisible();
    expect(screen.getByText("Pending")).toBeVisible();
  });

  it("explains an empty list differently with and without filters", async () => {
    list(() => HttpResponse.json(pageOf([])));
    renderWithProviders(<PullRequestsView />);
    expect(await screen.findByText("No pull requests yet")).toBeVisible();
    navigation.go("/pull-requests?status=MERGED");
    expect(await screen.findByText("No pull requests match")).toBeVisible();
  });

  it("shows an error and recovers when asked to try again", async () => {
    let healthy = false;
    list(() => (healthy ? HttpResponse.json(pageOf([pullRequest])) : failure(500, "Internal server error")));
    renderWithProviders(<PullRequestsView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Internal server error");
    healthy = true;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Add role check")).toBeVisible();
  });

  it("reports an expired session", async () => {
    list(() => failure(401, "Unauthorized"));
    const onUnauthorized = vi.fn();
    renderWithProviders(<PullRequestsView />, onUnauthorized);
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled());
  });

  it("searches through the URL, starts at page 1 and drops invalid filters", async () => {
    navigation.go("/pull-requests?page=3&status=NONSENSE");
    const seen: string[] = [];
    list((params) => {
      seen.push(params.toString());
      return HttpResponse.json(pageOf([pullRequest], 60));
    });
    renderWithProviders(<PullRequestsView />);
    await screen.findByText("Add role check");
    expect(seen[0]).toBe("page=3&pageSize=20");

    await userEvent.type(screen.getByRole("searchbox"), "role");
    await waitFor(() => expect(seen.at(-1)).toBe("page=1&pageSize=20&search=role"));
    expect(navigation.url.searchParams.get("search")).toBe("role");
  });

  it("moves between pages", async () => {
    list((params) => {
      const page = Number(params.get("page"));
      return HttpResponse.json({
        data: [{ ...pullRequest, title: `On page ${page}` }],
        meta: { page, pageSize: 20, total: 21, totalPages: 2 },
      });
    });
    renderWithProviders(<PullRequestsView />);
    await screen.findByText("1–20 of 21");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("On page 2")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("reads open pull requests from GitHub on request", async () => {
    let imported = false;
    list(() => HttpResponse.json(pageOf(imported ? [pullRequest] : [])));
    server.use(
      http.post(`${API}/pull-requests/import`, () => {
        imported = true;
        return HttpResponse.json({ data: { finished: true, repositories: 1, updated: 1, failed: [] } });
      }),
    );
    renderWithProviders(<PullRequestsView />);
    await screen.findByText("No pull requests yet");
    await userEvent.click(screen.getByRole("button", { name: "Check GitHub now" }));
    expect(await screen.findByText("Add role check")).toBeVisible();
    expect(await screen.findByText("1 pull request updated.")).toBeVisible();
  });

  it.each([
    [{ finished: true, repositories: 0, updated: 0, failed: [] }, /No repository is connected/],
    [{ finished: true, repositories: 1, updated: 0, failed: ["acme/api"] }, /read everything: acme\/api/],
    [{ finished: false, repositories: 0, updated: 0, failed: [] }, /takes a while/],
  ])("explains the import result %o", async (data, message) => {
    list(() => HttpResponse.json(pageOf([])));
    server.use(http.post(`${API}/pull-requests/import`, () => HttpResponse.json({ data })));
    renderWithProviders(<PullRequestsView />);
    await userEvent.click(screen.getByRole("button", { name: "Check GitHub now" }));
    expect(await screen.findByText(message)).toBeVisible();
  });
});
