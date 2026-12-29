import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { api } from "@/lib/api";
import { answer, renderPage } from "@/test/render";
import Navbar from "@/components/Navbar";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ logout: vi.fn() }) }));

const chatsWithUnread = (...counts: number[]) =>
  vi.mocked(api.get).mockImplementation(
    answer({
      "/users/get-conversations": counts.map((unreadCount, i) => ({ otherUser: { id: `s${i}` }, unreadCount })),
      "/users/get-notifications?limit=30": { notifications: [], unread: 0 },
    }) as typeof api.get
  );

afterEach(() => vi.mocked(api.get).mockReset());

describe("Navbar", () => {
  it("shows how many chat messages are unread, on the Chat link and on the closed phone menu", async () => {
    chatsWithUnread(2, 0, 1);
    renderPage(<Navbar />);
    expect(await screen.findByRole("link", { name: "Chat, 3 unread" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open menu, 3 unread chat messages" })).toBeInTheDocument();
  });

  it("shows no badge when everything is read", async () => {
    chatsWithUnread(0);
    renderPage(<Navbar />);
    await vi.waitFor(() => expect(api.get).toHaveBeenCalledWith("/users/get-conversations"));
    expect(screen.getByRole("link", { name: "Chat" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open menu" })).toBeInTheDocument();
  });

  it("doesn't ask for chats on staff pages", () => {
    renderPage(<Navbar role="admin" />);
    expect(api.get).not.toHaveBeenCalled();
  });
});
