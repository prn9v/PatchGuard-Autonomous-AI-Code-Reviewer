import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { GithubCallback } from "@/components/settings/github-callback";
import { GithubCard } from "@/components/settings/github-card";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, server } from "@/test/server";

describe("GithubCallback", () => {
  it("sends the one-time code exactly once", async () => {
    navigation.go("/settings/github/callback?code=abc&state=signed&installation_id=1");
    const bodies: unknown[] = [];
    server.use(
      http.post(`${API}/github/connect`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: { githubLogin: "ada", repositoryCount: 2 } });
      }),
      // Importing the open pull requests may fail without hiding the connection.
      http.post(`${API}/pull-requests/import`, () => failure(500, "Internal server error")),
    );
    renderWithProviders(
      <StrictMode>
        <GithubCallback />
      </StrictMode>,
    );
    expect(await screen.findByText("Connected as ada")).toBeVisible();
    expect(bodies).toEqual([{ code: "abc", state: "signed" }]);
  });

  it.each([
    ["?setup_action=request", "Waiting for approval"],
    ["?error=access_denied", "GitHub was not connected"],
    ["?installation_id=1", "GitHub was not connected"],
  ])("explains %s", (query, title) => {
    navigation.go(`/settings/github/callback${query}`);
    renderWithProviders(<GithubCallback />);
    expect(screen.getByText(title)).toBeVisible();
  });

  it("shows why the connection failed", async () => {
    navigation.go("/settings/github/callback?code=abc&state=old");
    server.use(http.post(`${API}/github/connect`, () => failure(400, "This GitHub link has expired.")));
    renderWithProviders(<GithubCallback />);
    expect(await screen.findByText("This GitHub link has expired.")).toBeVisible();
  });
});

it("GithubCard says when the server has no credentials", async () => {
  server.use(
    http.get(`${API}/github/status`, () =>
      HttpResponse.json({ data: { configured: false, connected: false, installations: [] } }),
    ),
  );
  renderWithProviders(<GithubCard />);
  expect(await screen.findByText(/no GitHub App credentials/)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
