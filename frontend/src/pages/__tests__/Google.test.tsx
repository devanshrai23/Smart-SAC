import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { renderPage } from "@/test/render";
import { AuthProvider } from "@/context/AuthContext";
import EmailVerification from "@/pages/student/EmailVerification";
import GoogleCallback from "@/pages/student/GoogleCallback";
import GoogleSignUp from "@/pages/student/GoogleSignUp";
import StudentLogin from "@/pages/student/StudentLogin";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  refreshSession: vi.fn(async () => false),
}));

let signedIn: boolean;
beforeEach(() => {
  signedIn = false;
  vi.mocked(api.post).mockReset();
  vi.mocked(api.get).mockImplementation((async (path: string) => {
    if (signedIn && path === "/users/current-user") return { userDetails: { id: "me" } };
    throw new ApiError(401, "Sign in first.");
  }) as typeof api.get);
});
afterEach(() => vi.unstubAllGlobals());

const open = (route: string) =>
  renderPage(
    <StrictMode>
      <AuthProvider>
        <Routes>
          <Route path="/google-callback" element={<GoogleCallback />} />
          <Route path="/google-sign-up" element={<GoogleSignUp />} />
          <Route path="/verify-email" element={<EmailVerification />} />
          <Route path="/student-login" element={<StudentLogin />} />
          <Route path="/student/dashboard" element={<p>The dashboard</p>} />
          <Route path="/student/profile" element={<p>The profile</p>} />
        </Routes>
      </AuthProvider>
    </StrictMode>,
    { route }
  );

describe("the Google button on the sign-in page", () => {
  it("goes to the address the server gives", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    vi.mocked(api.post).mockResolvedValue({ url: "https://accounts.google.com/o/oauth2/v2/auth?x=1" });
    open("/student-login");
    await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(api.post).toHaveBeenCalledWith("/users/start-google-login", undefined);
    expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?x=1");
  });

  it("says so when Google sign-in isn't set up", async () => {
    vi.mocked(api.post).mockRejectedValue(new ApiError(503, "Google sign-in isn't set up on this server."));
    open("/student-login");
    await userEvent.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't set up");
  });
});

describe("coming back from Google", () => {
  it("signs in, and sends the code only once", async () => {
    vi.mocked(api.post).mockImplementation((async () => {
      signedIn = true;
      return {};
    }) as typeof api.post);
    open("/google-callback?code=c-1&state=s-1");
    expect(await screen.findByText("The dashboard")).toBeInTheDocument();
    expect(vi.mocked(api.post).mock.calls).toEqual([["/users/google-login", { code: "c-1", state: "s-1" }]]);
  });

  it("connects the account when the student is signed in already", async () => {
    signedIn = true;
    vi.mocked(api.post).mockResolvedValue({});
    open("/google-callback?code=c-1&state=s-1");
    expect(await screen.findByText("The profile")).toBeInTheDocument();
    expect(vi.mocked(api.post).mock.calls).toEqual([["/users/connect-google", { code: "c-1", state: "s-1" }]]);
  });

  it("asks a new person for their details, then for the code from the college email, and signs them in", async () => {
    vi.mocked(api.post).mockImplementation((async (path: string) => {
      if (path === "/users/google-login") throw new ApiError(404, "No account yet.", [{ message: "", code: "GOOGLE_NOT_CONNECTED" }]);
      if (path === "/users/google-verify-email") signedIn = true;
      return { emailDelivered: true };
    }) as typeof api.post);
    open("/google-callback?code=c-1&state=s-1");

    await userEvent.type(await screen.findByLabelText("Full name"), "Asha Verma");
    await userEvent.type(screen.getByLabelText("Username"), "asha");
    await userEvent.type(screen.getByLabelText("Phone number"), "9000000009");
    await userEvent.type(screen.getByLabelText("College email"), "asha@gmail.com");
    await userEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(await screen.findByText("Use your @iiita.ac.in email address")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledTimes(1);

    await userEvent.clear(screen.getByLabelText("College email"));
    await userEvent.type(screen.getByLabelText("College email"), "iit2024001@iiita.ac.in");
    await userEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(api.post).toHaveBeenLastCalledWith("/users/google-register", { fullname: "Asha Verma", username: "asha", phone_number: "9000000009", email: "iit2024001@iiita.ac.in" });

    await userEvent.type(await screen.findByLabelText("Code"), "123456");
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Confirm email" }));
    expect(api.post).toHaveBeenLastCalledWith("/users/google-verify-email", { email: "iit2024001@iiita.ac.in", token: "123456" });
    expect(await screen.findByText("The dashboard")).toBeInTheDocument();
  });

  it("shows why it failed, with a way back", async () => {
    vi.mocked(api.post).mockRejectedValue(new ApiError(400, "Google didn't confirm the sign-in. Try again."));
    open("/google-callback?code=c-1&state=s-1");
    expect(await screen.findByRole("alert")).toHaveTextContent("didn't confirm");
    await userEvent.click(screen.getByRole("link", { name: "Back to sign in" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
  });

  it("doesn't say cancelled when Google sent no code for another reason", async () => {
    open("/google-callback?error=interaction_required&state=s-1");
    expect(await screen.findByRole("alert")).toHaveTextContent("Google didn’t finish the sign-in");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("sends nothing when the person cancelled at Google", async () => {
    open("/google-callback?error=access_denied&state=s-1");
    expect(await screen.findByRole("alert")).toHaveTextContent("cancelled");
    expect(api.post).not.toHaveBeenCalled();
  });
});
