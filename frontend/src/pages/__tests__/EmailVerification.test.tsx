import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { renderPage } from "@/test/render";
import EmailVerification from "@/pages/student/EmailVerification";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ enter: vi.fn() }) }));

describe("EmailVerification", () => {
  beforeEach(() => vi.mocked(api.post).mockReset());

  it("asks for the code and the password chosen at sign-up", async () => {
    vi.mocked(api.post).mockResolvedValue({});
    renderPage(<EmailVerification />, { route: "/verify-email?email=iit2023042@iiita.ac.in" });
    await userEvent.type(screen.getByLabelText(/^code$/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /confirm email/i }));
    expect(await screen.findByText("Enter the password you chose")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/^password$/i), "Strong@123");
    await userEvent.click(screen.getByRole("button", { name: /confirm email/i }));
    expect(api.post).toHaveBeenCalledWith("/users/verify-email", { email: "iit2023042@iiita.ac.in", token: "123456", password: "Strong@123" });
  });
});
