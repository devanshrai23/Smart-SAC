import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { answer, renderPage } from "@/test/render";
import type { StaffEquipmentItem, StudentSummary } from "@/lib/types";
import LendPage from "@/pages/admin/Lend";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: null, admin: { id: "desk" }, authType: "admin", isLoading: false, login: vi.fn(), logout: vi.fn(), reload: vi.fn() }),
}));

const ROLL = "IIT2023042";

const free = (id: string, name: string): StaffEquipmentItem => ({
  id,
  name,
  status: "available",
  games: [],
  holder: null,
  issuedAt: null,
  dueAt: null,
  overdue: false,
  reservation: null,
});

const summary = {
  rollNo: ROLL,
  student: { id: "riya", fullname: "Riya Sharma", email: "iit2023042@iiita.ac.in", roll_no: ROLL, phone_number: "9876543210" },
  standing: { rollNo: ROLL, lateReturns: 0, windowDays: 30, limit: 3, graceMinutes: 10, blocked: false, reason: null, blockedUntil: null, message: null, overdue: [] },
  activeLoans: [],
  recentLoans: [],
  reservation: null,
} as StudentSummary;

const openDesk = async (student: StudentSummary = summary, route = "/admin/lend") => {
  vi.mocked(api.get).mockImplementation(
    answer({
      // "racket 1" is first, so it is the one the list highlights by default
      "/admin/get-equipment": [free("racket-1", "badminton racket 1"), free("racket-2", "badminton racket 2"), free("cue", "snooker cue 1")],
      [`/admin/get-student/${ROLL}`]: student,
    }) as typeof api.get
  );
  vi.mocked(api.post).mockResolvedValue({ loan: { dueAt: new Date().toISOString() }, student: { fullname: "Riya Sharma" }, overrodeBlock: false });
  renderPage(<LendPage />, { route });
  await screen.findByRole("option", { name: /snooker cue 1/i });
};

const rollField = () => screen.getByLabelText(/student roll number/i);
const itemSearch = () => screen.getByRole("combobox", { name: /choose an item/i });
const lendButton = () => screen.getByRole("button", { name: /^lend (the|equipment)/i });

describe("Lending with the keyboard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("scan, pick, press a number, press Enter: lends that item for that long", async () => {
    await openDesk();
    await userEvent.type(rollField(), `${ROLL}{Enter}`);
    expect(itemSearch()).toHaveFocus();
    await userEvent.keyboard("snooker{Enter}");
    // The number picks a duration (3 is 90 minutes) and Enter lends
    await userEvent.keyboard("3{Enter}");

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/lend-equipment", { equipmentId: "cue", rollNo: ROLL, durationMinutes: 90, overrideBlock: false });
    // Ready for the next student
    await waitFor(() => expect(rollField()).toHaveFocus());
  });

  it("keeps an item chosen before the roll number was scanned", async () => {
    // The command palette opens the page like this
    await openDesk(summary, "/admin/lend?equipment=cue");
    await userEvent.type(rollField(), `${ROLL}{Enter}`);
    await userEvent.keyboard("{Enter}");

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/lend-equipment", expect.objectContaining({ equipmentId: "cue" }));
  });

  it("goes on to Lend after choosing the item the student is holding", async () => {
    await openDesk({ ...summary, reservation: { equipmentId: "racket-2", equipmentName: "badminton racket 2", until: new Date().toISOString() } });
    await userEvent.type(rollField(), `${ROLL}{Enter}`);
    const chooseIt = await screen.findByRole("button", { name: /choose it/i });
    expect(chooseIt).toHaveAttribute("type", "button"); // or it would submit the form by itself
    await userEvent.click(chooseIt);
    await userEvent.keyboard("1{Enter}");

    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
    expect(api.post).toHaveBeenCalledWith("/admin/lend-equipment", expect.objectContaining({ equipmentId: "racket-2", durationMinutes: 30 }));
  });

  it("sends one request however often Enter is pressed, and keeps the focus so Enter can try again after an error", async () => {
    await openDesk();
    let fail = (_: Error) => {};
    vi.mocked(api.post).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await userEvent.type(rollField(), `${ROLL}{Enter}`);
    await userEvent.keyboard("snooker{Enter}{Enter}");
    await screen.findByRole("button", { name: /lending/i });
    await userEvent.keyboard("{Enter}{Enter}");
    expect(api.post).toHaveBeenCalledTimes(1);

    fail(new Error("offline"));
    await waitFor(() => expect(lendButton()).toHaveAttribute("aria-disabled", "false"));
    expect(lendButton()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2));
  });

  it("doesn't lend while the Enter that picked the item is still held down", async () => {
    await openDesk();
    await userEvent.type(rollField(), `${ROLL}{Enter}`);
    await userEvent.keyboard("snooker{Enter}");
    expect(lendButton()).toHaveFocus();
    // fireEvent returns false when the key's default action (pressing the button) was prevented
    expect(fireEvent.keyDown(lendButton(), { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(lendButton(), { key: "Enter" })).toBe(true);
  });
});

describe("Due time shown before lending", () => {
  afterEach(() => vi.useRealTimers());

  it("stops at closing time and says why", async () => {
    // 9:15 PM at the SAC, which closes at 10 PM
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-12T15:45:00Z") });
    await openDesk();
    expect(screen.getByText(/due back at/i)).toHaveTextContent("Due back at 10:00 PM, when the SAC closes.");
    await userEvent.click(screen.getByRole("button", { name: /^30 min/ }));
    expect(screen.getByText(/due back at/i)).toHaveTextContent("Due back at 9:45 PM. Keys");
  });
});
