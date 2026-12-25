import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { RepositoriesView } from "@/components/repositories/repositories-view";
import { renderWithProviders } from "@/test/render";
import { API, pageOf, repository, server } from "@/test/server";

it("asks before it disconnects a repository, then shows the new state", async () => {
  let connected = true;
  server.use(
    http.get(`${API}/repositories`, () =>
      HttpResponse.json(
        pageOf([
          connected ? repository : { ...repository, isActive: false, connectionStatus: "DISCONNECTED" },
        ]),
      ),
    ),
    http.delete(`${API}/repositories/repo-1`, () => {
      connected = false;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderWithProviders(<RepositoriesView />);
  expect(await screen.findByText("Connected")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Actions for acme/api" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Disconnect" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(connected).toBe(true);
  await userEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
  expect(await screen.findByText("Disconnected")).toBeVisible();
});

it("points to GitHub setup when nothing is connected", async () => {
  server.use(http.get(`${API}/repositories`, () => HttpResponse.json(pageOf([]))));
  renderWithProviders(<RepositoriesView />);
  expect(await screen.findByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/settings");
});
