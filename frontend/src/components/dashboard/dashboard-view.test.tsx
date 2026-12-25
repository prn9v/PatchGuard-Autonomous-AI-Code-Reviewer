import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { renderWithProviders } from "@/test/render";
import { API, failure, pageOf, pullRequest, repositoriesHandler, server } from "@/test/server";

it("shows totals from the API and marks a failed one", async () => {
  server.use(
    repositoriesHandler,
    http.get(`${API}/pull-requests`, () => HttpResponse.json(pageOf([pullRequest], 42))),
    http.get(`${API}/reviews`, ({ request }) =>
      new URL(request.url).searchParams.get("status") === "COMPLETED"
        ? failure(500, "Internal server error")
        : HttpResponse.json(pageOf([], 0)),
    ),
  );
  renderWithProviders(<DashboardView />);
  expect(await screen.findByRole("link", { name: "Pull requests 42" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "Repositories 1" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "Reviews completed Unavailable" })).toBeVisible();
  expect(await screen.findByRole("link", { name: "Add role check" })).toBeVisible();
  expect(screen.queryByText("Connect your first repository")).not.toBeInTheDocument();
});
