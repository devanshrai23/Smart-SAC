import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { invalidationsFor } from "@/lib/queryKeys";
import { answer, renderPage } from "@/test/render";
import type { ChatMessage, Conversation } from "@/lib/types";
import Chat from "@/pages/student/Chat";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "me" }, admin: null, authType: "student", isLoading: false, login: vi.fn(), logout: vi.fn(), reload: vi.fn() }),
}));

const message = (n: number): ChatMessage => ({
  id: `m${n}`,
  sender: n % 2 ? "kabir" : "me",
  content: `message ${n}`,
  createdAt: new Date(Date.now() - (10 - n) * 60_000).toISOString(),
  status: "read",
});

const conversation: Conversation = {
  otherUser: { id: "kabir", fullname: "Kabir Rao", sport: "chess" },
  lastMessage: "message 4",
  lastMessageStatus: "read",
  lastMessageSender: "me",
  lastMessageCreatedAt: message(4).createdAt,
  unreadCount: 0,
};

const withUnread = () =>
  vi.mocked(api.get).mockImplementation(
    answer({
      "/users/get-conversations": [{ ...conversation, lastMessageSender: "kabir", unreadCount: 2 }],
      "/users/get-all-players": [],
      "/users/get-notifications?limit=30": { notifications: [], unread: 0 },
      "/users/get-messages/kabir": { messages: [message(3), message(4)], hasMore: false },
    }) as typeof api.get
  );
/** Loading a chat marks it read on the server, so each of these requests means "read" */
const timesRead = () => vi.mocked(api.get).mock.calls.filter(([endpoint]) => endpoint.startsWith("/users/get-messages/")).length;
type Client = ReturnType<typeof renderPage>["client"];
/** What LiveUpdates does when a message arrives */
const messageArrives = (client: Client) =>
  act(async () => {
    await Promise.all(invalidationsFor["message.new"].map((queryKey) => client.invalidateQueries({ queryKey })));
  });
const showTab = (visibilityState: DocumentVisibilityState) =>
  act(async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibilityState);
    window.dispatchEvent(new Event("visibilitychange"));
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(api.get).mockReset();
});

describe("Chat", () => {
  it("on a phone, reads a chat only while it's open", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((media) => ({ media, matches: false }) as MediaQueryList);
    withUnread();
    const { client } = renderPage(<Chat />);

    const row = await screen.findByRole("button", { name: /kabir rao.*2 unread/i });
    await messageArrives(client);
    expect(timesRead()).toBe(0);

    await userEvent.click(row);
    expect(await screen.findByText("message 3")).toBeInTheDocument();
    expect(timesRead()).toBe(1);

    await userEvent.click(screen.getByRole("button", { name: "Back to chats" }));
    await messageArrives(client);
    expect(timesRead()).toBe(1);
  });

  it("doesn't read new messages while the browser tab is hidden, and catches up when it's shown", async () => {
    withUnread();
    const { client } = renderPage(<Chat />);
    expect(await screen.findByText("message 3")).toBeInTheDocument();
    const before = timesRead();

    await showTab("hidden");
    await messageArrives(client);
    expect(timesRead()).toBe(before);

    await showTab("visible");
    await waitFor(() => expect(timesRead()).toBe(before + 1));
  });

  it("shows the latest messages and loads earlier ones above them", async () => {
    vi.mocked(api.get).mockImplementation(
      answer({
        "/users/get-conversations": [conversation],
        "/users/get-all-players": [],
        "/users/get-notifications?limit=30": { notifications: [], unread: 0 },
        "/users/get-messages/kabir": { messages: [message(3), message(4)], hasMore: true },
        "/users/get-messages/kabir?before=m3": { messages: [message(1), message(2)], hasMore: false },
      }) as typeof api.get
    );
    renderPage(<Chat />);

    expect(await screen.findByText("message 4")).toBeInTheDocument();
    expect(screen.queryByText("message 1")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /load earlier messages/i }));
    const first = await screen.findByText("message 1");
    expect(first.compareDocumentPosition(screen.getByText("message 3")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: /load earlier messages/i })).not.toBeInTheDocument();
  });
});
