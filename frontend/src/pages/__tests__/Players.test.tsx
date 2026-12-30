import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "@/lib/api";
import { LIST_PAGE_SIZE } from "@/lib/policy";
import { answer, renderPage } from "@/test/render";
import type { Player } from "@/lib/types";
import FindPlayers from "@/pages/student/Players";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/components/Navbar", () => ({ default: () => null }));

const player = (fullname: string): Player => ({ id: fullname, fullname, games: [], blockedByMe: false });

describe("Find players", () => {
  it("loads a page at a time, and searches and filters on the server", async () => {
    vi.mocked(api.get).mockImplementation(
      answer({
        "/users/get-games": [{ id: "g1", name: "chess" }],
        "/users/get-all-players?page=1": Array.from({ length: LIST_PAGE_SIZE }, (_, i) => player(`Student ${i}`)),
        "/users/get-all-players?page=2": [player("Zoya Khan")],
        "/users/get-all-players?game=chess&page=1": [player("Chess Player")],
        "/users/get-all-players?q=nobody&game=chess&page=1": [],
      }) as typeof api.get
    );
    renderPage(<FindPlayers />);

    expect(await screen.findByText("Student 0")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Zoya Khan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "chess" }));
    expect(await screen.findByText("Chess Player")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "nobody");
    expect(await screen.findByText("No players match that search.")).toBeInTheDocument();
  });
});
