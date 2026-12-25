import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { navigation } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { API, failure, server } from "@/test/server";

const submitLogin = async () => {
  await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "correct horse battery");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
};

describe("LoginForm", () => {
  it("checks the fields before it sends anything", async () => {
    renderWithProviders(<LoginForm />);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter a valid email address")).toBeVisible();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Enter a valid email address");
    expect(screen.getByText("Enter your password")).toBeVisible();
  });

  it("shows why sign-in failed", async () => {
    server.use(http.post(`${API}/auth/login`, () => failure(401, "Incorrect email or password")));
    renderWithProviders(<LoginForm />);
    await submitLogin();
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password");
  });

  it("returns to the page that asked for sign-in", async () => {
    navigation.go("/login?next=%2Frepositories");
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.json({ data: { user: { id: "u" } } })));
    renderWithProviders(<LoginForm />);
    await submitLogin();
    await waitFor(() => expect(navigation.url.pathname).toBe("/repositories"));
  });
});

describe("RegisterForm", () => {
  it("compares the passwords and never sends the repeated one", async () => {
    let sent: unknown;
    server.use(
      http.post(`${API}/auth/register`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ data: { user: { id: "u" } } }, { status: 201 });
      }),
    );
    renderWithProviders(<RegisterForm />);
    await userEvent.type(screen.getByLabelText("Name"), "Ada");
    await userEvent.type(screen.getByLabelText("Email"), "ada@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct horse battery");
    await userEvent.type(screen.getByLabelText("Repeat password"), "something else");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("The passwords do not match")).toBeVisible();
    expect(sent).toBeUndefined();

    await userEvent.clear(screen.getByLabelText("Repeat password"));
    await userEvent.type(screen.getByLabelText("Repeat password"), "correct horse battery");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(navigation.url.pathname).toBe("/dashboard"));
    expect(sent).toEqual({ name: "Ada", email: "ada@example.com", password: "correct horse battery" });
  });
});
