import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { answer, renderPage } from "@/test/render";
import StudentDashboard from "@/pages/student/Dashboard";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "riya", fullname: "Riya Sharma" }, admin: null, authType: "user", isLoading: false, login: vi.fn(), logout: vi.fn(), reload: vi.fn() }),
}));

/** Open the dashboard with one free item, at a UTC time (the SAC is 5:30 ahead) */
const openAt = async (utc: string) => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(utc) });
  vi.mocked(api.get).mockImplementation(
    answer({
      "/users/dashboard": {
        unreadMessages: 0,
        openTickets: 0,
        unreadNotifications: 0,
        equipment: [{ id: "cue", name: "snooker cue 1", status: "available", games: [], dueAt: null, borrowedByMe: false, reservation: null }],
        announcements: [],
        standing: { blocked: false, message: null },
      },
      "/users/current-user": { userDetails: {}, loans: [], standing: {}, reservation: null, roomBookings: [] },
      "/users/get-all-players?limit=5": [],
      "/users/get-conversations": [],
      "/notifications": { notifications: [], unread: 0 },
    }) as typeof api.get
  );
  renderPage(<StudentDashboard />);
  return screen.findByRole("button", { name: "Reserve snooker cue 1" });
};

describe("Reserving around closing time", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.useRealTimers());

  it("says the SAC is closed and doesn't offer a hold", async () => {
    // 10 PM
    const reserve = await openAt("2026-10-12T16:30:00Z");
    expect(screen.getByText("The SAC is closed")).toBeInTheDocument();
    expect(screen.getByText("You can reserve between 6 AM and 10 PM.")).toBeInTheDocument();
    expect(reserve).toBeDisabled();
  });

  it("says when the hold really ends", async () => {
    // 9:50 PM: a hold is 15 minutes, but the desk shuts in 10
    const reserve = await openAt("2026-10-12T16:20:00Z");
    expect(screen.queryByText("The SAC is closed")).not.toBeInTheDocument();
    const success = vi.spyOn(toast, "success");
    vi.mocked(api.post).mockResolvedValue({ equipmentId: "cue", reservedUntil: "2026-10-12T16:30:00Z" });
    await userEvent.click(reserve);
    await waitFor(() => expect(success).toHaveBeenCalledWith("Held until 10:00 PM", expect.anything()));
  });
});
