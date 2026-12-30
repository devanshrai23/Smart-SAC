import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, createItem, createStaff, createStudent, nextCode, prisma, request, resetDatabase, settle, unreadCodes, signInStaff, signInStudent } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { LIST_PAGE_SIZE } from "../src/config/policy.js";
import { zonedParts, zonedTimeToDate } from "../src/lib/time.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

const tomorrowAt = (hour) => {
  const t = zonedParts(new Date(Date.now() + 24 * 60 * 60 * 1000));
  return zonedTimeToDate({ year: t.year, month: t.month, day: t.day, hour }).toISOString();
};

describe("reservations", () => {
  it("lets the holder cancel their own hold, and nobody else", async () => {
    const [holder, other] = [await createStudent(), await createStudent()];
    const item = await createItem();
    const holderAgent = await signInStudent(holder);
    await holderAgent.post("/api/v1/users/reserve-equipment").send({ equipmentId: item.id });

    expect((await (await signInStudent(other)).post("/api/v1/users/cancel-reservation").send({ equipmentId: item.id })).status).toBe(404);
    expect((await holderAgent.post("/api/v1/users/cancel-reservation").send({ equipmentId: item.id })).status).toBe(200);
    expect((await prisma.equipment.findUnique({ where: { id: item.id } })).reservedById).toBeNull();
  });
});

describe("players and games", () => {
  it("lists other confirmed students with their games", async () => {
    const me = await createStudent();
    const friend = await createStudent({ fullname: "Aarav Mehta" });
    await createStudent({ isVerified: false });
    const chess = await prisma.game.create({ data: { name: "chess" } });
    await prisma.userGameRating.create({ data: { userId: friend.id, gameId: chess.id, rating: 4 } });
    const agent = await signInStudent(me);

    const players = (await agent.get("/api/v1/users/get-all-players")).body.data;
    expect(players).toEqual([expect.objectContaining({ id: friend.id, fullname: "Aarav Mehta", games: [expect.objectContaining({ rating: 4, game: { id: chess.id, name: "chess" } })] })]);
    expect((await agent.get("/api/v1/users/get-games")).body.data.map((g) => g.name)).toEqual(["chess"]);
  });

  it("saves profile details and game ratings, checking games and phone numbers", async () => {
    const student = await createStudent();
    const taken = await createStudent();
    const chess = await prisma.game.create({ data: { name: "chess" } });
    const agent = await signInStudent(student);

    const saved = await agent
      .post("/api/v1/users/update-account-details")
      .send({ achievements: ["Inter-IIIT chess, 2nd"], games: [{ game: chess.id, rating: 5 }] });
    expect(saved.status).toBe(200);
    expect(saved.body.data.achievements).toEqual(["Inter-IIIT chess, 2nd"]);
    expect(saved.body.data.games).toEqual([expect.objectContaining({ rating: 5, game: expect.objectContaining({ name: "chess" }) })]);

    expect((await agent.post("/api/v1/users/update-account-details").send({ games: [{ game: "missing", rating: 3 }] })).status).toBe(400);
    const phone = await agent.post("/api/v1/users/update-account-details").send({ phone_number: taken.phone_number });
    expect(phone.status).toBe(409);
    expect(phone.body.errors[0].path).toBe("phone_number");
    expect((await agent.post("/api/v1/users/update-account-details").send({})).status).toBe(400);
  });
});

describe("my bookings and tickets", () => {
  it("lists upcoming room bookings, leaving out cancelled ones", async () => {
    const room = await prisma.room.create({ data: { name: "Music Room", capacity: 10 } });
    const agent = await signInStudent(await createStudent());
    const keep = await agent.post("/api/v1/users/book-room").send({ roomId: room.id, startsAt: tomorrowAt(9), hours: 1, purpose: "Practice" });
    const drop = await agent.post("/api/v1/users/book-room").send({ roomId: room.id, startsAt: tomorrowAt(12), hours: 1 });
    await agent.post(`/api/v1/users/cancel-room-booking/${drop.body.data.id}`);

    const mine = (await agent.get("/api/v1/users/get-my-room-bookings")).body.data;
    expect(mine).toEqual([expect.objectContaining({ id: keep.body.data.id, purpose: "Practice", room: { id: room.id, name: "Music Room" } })]);
  });

  it("lists only the student's own tickets, with reply counts", async () => {
    const owner = await createStudent();
    const agent = await signInStudent(owner);
    const other = await signInStudent(await createStudent());
    const desk = await signInStaff(await createStaff());
    const mine = (await agent.post("/api/v1/users/request-new-equipment").send({ game: "chess", equipment: "clock", heading: "Mine", details: "x" })).body.data;
    await other.post("/api/v1/users/request-new-equipment").send({ game: "chess", equipment: "board", heading: "Theirs", details: "y" });
    await desk.post(`/api/v1/admin/add-ticket-comment/${mine.id}`).send({ body: "Ordered" });

    const tickets = (await agent.get("/api/v1/users/get-my-tickets")).body.data;
    expect(tickets).toEqual([expect.objectContaining({ heading: "Mine", replies: 1 })]);
  });
});

describe("verification emails", () => {
  it("send a new code only to an unconfirmed account, with the same answer for everyone", async () => {
    const confirmed = await createStudent();
    const pending = await createStudent({ isVerified: false, emailVerificationToken: "111111", emailVerificationExpires: new Date(Date.now() + 60 * 60 * 1000) });
    const ask = (email) => request(app).post("/api/v1/users/resend-verification-email").send({ email });

    const answers = await Promise.all([ask(confirmed.email), ask("nobody@iiita.ac.in"), ask(pending.email)]);
    expect(new Set(answers.map((r) => `${r.status} ${r.body.message}`)).size).toBe(1);

    // The pending account's last code went out over a minute ago (it expires in an hour of a 24-hour life)
    await nextCode(pending.email);
    await settle();
    expect([confirmed.email, "nobody@iiita.ac.in", pending.email].map(unreadCodes)).toEqual([0, 0, 0]);
  });
});

describe("oversized input", () => {
  it("gets a short answer, however many mistakes it has", async () => {
    const agent = await signInStudent(await createStudent());
    const res = await agent.post("/api/v1/users/update-account-details").send({ achievements: Array(9000).fill("") });
    expect(res.status).toBe(400);
    expect(res.body.errors.length).toBeLessThanOrEqual(20);
    expect(res.text.length).toBeLessThan(5000);
  });

  it("is refused before it's read when it's larger than any form sends", async () => {
    const res = await request(app).post("/api/v1/users/login").send({ email: "a@iiita.ac.in", password: "x".repeat(70_000) });
    expect(res.status).toBe(413);
  });
});

describe("long lists", () => {
  const names = (res) => res.body.data.map((p) => p.fullname);

  it("give players a page at a time, and find them by name or game", async () => {
    const chess = await prisma.game.create({ data: { name: "chess" } });
    const rows = Array.from({ length: LIST_PAGE_SIZE + 5 }, (_, i) => ({
      fullname: `Player ${String(i).padStart(3, "0")}`,
      username: `player${i}`,
      email: `iit20240${100 + i}@iiita.ac.in`,
      roll_no: `IIT20240${100 + i}`,
      phone_number: String(8000000000 + i),
      password: "x",
      isVerified: true,
    }));
    await prisma.user.createMany({ data: rows });
    const last = await prisma.user.findUnique({ where: { username: `player${LIST_PAGE_SIZE + 4}` } });
    await prisma.userGameRating.create({ data: { userId: last.id, gameId: chess.id, rating: 4 } });
    const agent = await signInStudent(await createStudent());
    const list = (query) => agent.get("/api/v1/users/get-all-players").query(query);

    expect(names(await list({}))).toEqual(rows.slice(0, LIST_PAGE_SIZE).map((r) => r.fullname));
    expect(names(await list({ page: 2 }))).toEqual(rows.slice(LIST_PAGE_SIZE).map((r) => r.fullname));
    expect(names(await list({ q: "PLAYER 05" }))).toEqual(["Player 050", "Player 051", "Player 052", "Player 053", "Player 054"]);
    expect(names(await list({ game: "chess" }))).toEqual([last.fullname]);
    expect(names(await list({ limit: 5 }))).toHaveLength(5);
    expect((await list({ limit: 5000 })).status).toBe(400);
  });

  it("give a student's tickets a page at a time, latest first", async () => {
    const student = await createStudent();
    await prisma.ticket.createMany({
      data: Array.from({ length: LIST_PAGE_SIZE + 2 }, (_, i) => ({ kind: "request", heading: `T${i}`, content: "x", senderId: student.id, updatedAt: new Date(Date.now() + i * 1000) })),
    });
    const agent = await signInStudent(student);
    const first = (await agent.get("/api/v1/users/get-my-tickets")).body.data;
    expect([first.length, first[0].heading]).toEqual([LIST_PAGE_SIZE, `T${LIST_PAGE_SIZE + 1}`]);
    expect((await agent.get("/api/v1/users/get-my-tickets?page=2")).body.data.map((t) => t.heading)).toEqual(["T1", "T0"]);
  });
});
