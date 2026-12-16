import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "../hooks/AuthContext";
import { LoginPage } from "../pages/LoginPage";
import { RegisterPage } from "../pages/RegisterPage";
import { ApiError } from "../services/api-client";
import { authApi } from "../services/auth-api";
import type { User } from "../types/auth";
import { deferred } from "./render";

vi.mock("../services/auth-api", () => ({
  authApi: {
    login: vi.fn(),
    logout: vi.fn(),
    me: vi.fn(),
    register: vi.fn(),
  },
}));

const userRecord: User = {
  id: "user-1",
  name: "Alex Morgan",
  email: "alex@example.com",
  createdAt: "2026-01-15T12:00:00.000Z",
};

function RouteState() {
  const location = useLocation();
  return (
    <div data-testid="route-state">
      {location.pathname}
      {location.state === null ? "" : ` ${JSON.stringify(location.state)}`}
    </div>
  );
}

function renderAuthPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <RouteState />
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/dashboard" element={<p>Dashboard destination</p>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(authApi.me).mockRejectedValue(new ApiError("Unauthenticated", 401));
  vi.mocked(authApi.login).mockReset();
  vi.mocked(authApi.register).mockReset();
});

describe("login form", () => {
  it("shows a validation error without calling the API for an invalid email", async () => {
    const user = userEvent.setup();
    renderAuthPage("/login");

    await user.type(screen.getByLabelText("Email address"), "not-an-email");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Enter a valid email address.",
    );
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it("shows a loading state and navigates after a successful login", async () => {
    const user = userEvent.setup();
    const request = deferred<User>();
    vi.mocked(authApi.login).mockReturnValue(request.promise);
    renderAuthPage("/login");

    await user.type(screen.getByLabelText("Email address"), " alex@example.com ");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      screen.getByRole("button", { name: /Signing in/ }),
    ).toBeDisabled();
    await act(async () => request.resolve(userRecord));

    expect(await screen.findByText("Dashboard destination")).toBeInTheDocument();
    expect(authApi.login).toHaveBeenCalledWith(
      { email: "alex@example.com", password: "correct-password" },
    );
  });

  it("toggles password visibility without changing successful login submission", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.login).mockResolvedValue(userRecord);
    renderAuthPage("/login");

    await user.type(screen.getByLabelText("Email address"), "alex@example.com");
    const password = screen.getByLabelText("Password");
    await user.type(password, "correct-password");

    await user.tab();
    expect(screen.getByRole("button", { name: "Show password" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByText("Dashboard destination")).toBeInTheDocument();
    expect(authApi.login).toHaveBeenCalledWith({
      email: "alex@example.com",
      password: "correct-password",
    });
  });

  it("renders API errors", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.login).mockRejectedValue(
      new Error("Email or password is incorrect."),
    );
    renderAuthPage("/login");

    await user.type(screen.getByLabelText("Email address"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Email or password is incorrect.",
    );
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
});

describe("registration form", () => {
  it("validates password length and matching passwords", async () => {
    const user = userEvent.setup();
    renderAuthPage("/register");

    await user.type(screen.getByLabelText("Full name"), "Alex Morgan");
    await user.type(screen.getByLabelText("Email address"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.type(screen.getByLabelText("Confirm password"), "short");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "long-enough-password");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it("shows a loading state and confirmation after successful registration", async () => {
    const user = userEvent.setup();
    const request = deferred<User>();
    vi.mocked(authApi.register).mockReturnValue(request.promise);
    renderAuthPage("/register");

    await user.type(screen.getByLabelText("Full name"), " Alex Morgan ");
    await user.type(screen.getByLabelText("Email address"), " alex@example.com ");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.type(
      screen.getByLabelText("Confirm password"),
      "correct-password",
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      screen.getByRole("button", { name: /Creating account/ }),
    ).toBeDisabled();
    await act(async () => request.resolve(userRecord));

    expect(
      await screen.findByText("Your account is ready. Sign in to continue."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("route-state")).toHaveTextContent("/login");
    expect(authApi.register).toHaveBeenCalledWith(
      {
        name: "Alex Morgan",
        email: "alex@example.com",
        password: "correct-password",
      },
    );
  });

  it("toggles both password fields and preserves registration validation and submission", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockResolvedValue(userRecord);
    renderAuthPage("/register");

    await user.type(screen.getByLabelText("Full name"), "Alex Morgan");
    await user.type(screen.getByLabelText("Email address"), "alex@example.com");
    const password = screen.getByLabelText("Password");
    const confirmPassword = screen.getByLabelText("Confirm password");
    await user.type(password, "correct-password");
    await user.type(confirmPassword, "correct-password");

    const showButtons = screen.getAllByRole("button", { name: "Show password" });
    await user.click(showButtons[0]);
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    expect(confirmPassword).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(
      await screen.findByText("Your account is ready. Sign in to continue."),
    ).toBeInTheDocument();
    expect(authApi.register).toHaveBeenCalledWith({
      name: "Alex Morgan",
      email: "alex@example.com",
      password: "correct-password",
    });
  });

  it("renders API errors", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockRejectedValue(
      new Error("Registration is temporarily unavailable."),
    );
    renderAuthPage("/register");

    await user.type(screen.getByLabelText("Full name"), "Alex Morgan");
    await user.type(screen.getByLabelText("Email address"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "correct-password");
    await user.type(
      screen.getByLabelText("Confirm password"),
      "correct-password",
    );
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Registration is temporarily unavailable.",
    );
  });
});
