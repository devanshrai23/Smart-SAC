import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, ApiError } from "@/lib/api";
import { answer, renderPage } from "@/test/render";
import type { CurrentStudent } from "@/lib/types";
import StudentProfile from "@/pages/student/Profile";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const signedOut = vi.fn();
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me" }, admin: null, authType: "student", isLoading: false, login: vi.fn(), logout: vi.fn(), signedOut, reload: vi.fn() }),
}));

const me: CurrentStudent = {
  userDetails: {
    id: "me",
    fullname: "Riya Sharma",
    email: "iit2023042@iiita.ac.in",
    username: "riya",
    roll_no: "IIT2023042",
    phone_number: "9876543210",
    achievements: [],
    games: [],
  },
  loans: [],
  standing: { rollNo: "IIT2023042", lateReturns: 0, windowDays: 30, limit: 3, graceMinutes: 10, blocked: false, reason: null, blockedUntil: null, message: null, overdue: [] },
  reservation: null,
  roomBookings: [],
  googleConnected: false,
  hasPassword: true,
};

describe("StudentProfile", () => {
  it("edits name and phone but not the roll number", async () => {
    vi.mocked(api.get).mockImplementation(
      answer({ "/users/current-user": me, "/users/get-games": [], "/users/get-conversations": [], "/users/get-notifications?limit=30": { notifications: [], unread: 0 } }) as typeof api.get
    );
    vi.mocked(api.post).mockResolvedValue({});
    renderPage(<StudentProfile />);

    await userEvent.click(await screen.findByRole("button", { name: /edit profile/i }));
    expect(screen.queryByRole("textbox", { name: /roll number/i })).not.toBeInTheDocument();
    expect(screen.getByText(/roll number \(IIT2023042\) can't be changed/i)).toBeInTheDocument();

    const name = screen.getByRole("textbox", { name: /full name/i });
    await userEvent.clear(name);
    await userEvent.type(name, "Riya S");
    await userEvent.click(screen.getByRole("button", { name: /save/i }));

    expect(api.post).toHaveBeenCalledWith("/users/update-account-details", expect.objectContaining({ fullname: "Riya S", phone_number: "9876543210" }));
    expect(vi.mocked(api.post).mock.calls[0][1]).not.toHaveProperty("roll_no");
  });

  it("saves a copy of the student's data as a file", async () => {
    vi.mocked(api.get).mockImplementation(
      answer({
        "/users/current-user": me,
        "/users/get-games": [],
        "/users/get-conversations": [],
        "/users/get-notifications?limit=30": { notifications: [], unread: 0 },
        "/users/export-my-data": { account: { fullname: "Riya Sharma" } },
      }) as typeof api.get
    );
    const file = vi.fn((_blob: Blob) => "blob:copy");
    // jsdom has neither
    Object.assign(URL, { createObjectURL: file, revokeObjectURL: vi.fn() });
    const save = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    renderPage(<StudentProfile />);

    await userEvent.click(await screen.findByRole("button", { name: "Download my data" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const text = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(file.mock.calls[0][0]);
    });
    expect(JSON.parse(String(text))).toEqual({ account: { fullname: "Riya Sharma" } });
  });

  it("connects Google only with the password, and disconnects it", async () => {
    const tables = { "/users/get-games": [], "/users/get-conversations": [], "/users/get-notifications?limit=30": { notifications: [], unread: 0 } };
    const show = (googleConnected: boolean) => vi.mocked(api.get).mockImplementation(answer({ ...tables, "/users/current-user": { ...me, googleConnected } }) as typeof api.get);
    const assign = vi.fn();
    vi.stubGlobal("location", { assign });
    show(false);
    vi.mocked(api.post)
      .mockReset()
      .mockRejectedValueOnce(new ApiError(400, "Your password is wrong.", [{ path: "password", message: "Your password is wrong." }]))
      .mockResolvedValueOnce({ url: "https://accounts.google.com/x" });
    const { client } = renderPage(<StudentProfile />);

    const google = within(await screen.findByRole("region", { name: "Google sign-in" }));
    await userEvent.type(google.getByLabelText("Password"), "Wrong@123");
    await userEvent.click(google.getByRole("button", { name: "Continue with Google" }));
    expect(await google.findByText("Your password is wrong.")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();

    await userEvent.click(google.getByRole("button", { name: "Continue with Google" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.com/x"));
    expect(api.post).toHaveBeenLastCalledWith("/users/start-google-connect", { password: "Wrong@123" });
    vi.unstubAllGlobals();

    show(true);
    await client.invalidateQueries();
    const disconnect = await google.findByRole("button", { name: "Disconnect Google" });
    vi.mocked(api.post).mockResolvedValueOnce({});
    show(false);
    await userEvent.click(disconnect);
    expect(api.post).toHaveBeenLastCalledWith("/users/disconnect-google");
    expect(await google.findByLabelText("Password")).toHaveValue("");
  });

  it("shows a student without a password how to set one, and no way to lock themselves out", async () => {
    const data = { ...me, googleConnected: true, hasPassword: false };
    vi.mocked(api.get).mockImplementation(
      answer({ "/users/current-user": data, "/users/get-games": [], "/users/get-conversations": [], "/users/get-notifications?limit=30": { notifications: [], unread: 0 } }) as typeof api.get
    );
    renderPage(<StudentProfile />);
    expect(await screen.findByRole("link", { name: "set one by email" })).toHaveAttribute("href", "/forgot-password");
    expect(screen.queryByRole("button", { name: /disconnect google|delete my account|change password/i })).not.toBeInTheDocument();
  });

  it("deletes the account only with the right password, then signs out here", async () => {
    vi.mocked(api.get).mockImplementation(
      answer({ "/users/current-user": me, "/users/get-games": [], "/users/get-conversations": [], "/users/get-notifications?limit=30": { notifications: [], unread: 0 } }) as typeof api.get
    );
    vi.mocked(api.post)
      .mockReset()
      .mockRejectedValueOnce(new ApiError(400, "Your password is wrong.", [{ path: "password", message: "Your password is wrong." }]))
      .mockResolvedValueOnce({});
    renderPage(<StudentProfile />);

    await userEvent.click(await screen.findByRole("button", { name: /delete my account/i }));
    const dialog = within(screen.getByRole("alertdialog"));
    await userEvent.type(dialog.getByLabelText(/^password$/i), "Wrong@123");
    await userEvent.click(screen.getByRole("button", { name: /^delete account$/i }));
    expect(await screen.findByText("Your password is wrong.")).toBeInTheDocument();
    expect(signedOut).not.toHaveBeenCalled();

    await userEvent.clear(dialog.getByLabelText(/^password$/i));
    await userEvent.type(dialog.getByLabelText(/^password$/i), "Strong@123");
    await userEvent.click(screen.getByRole("button", { name: /^delete account$/i }));
    expect(api.post).toHaveBeenLastCalledWith("/users/delete-account", { password: "Strong@123" });
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalled());
  });
});
