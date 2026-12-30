import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createItem, createStaff, createStudent, prisma, resetDatabase, signInStudent } from "./helpers.js";
import { DAY, LOAN_RETENTION_DAYS, RECORD_RETENTION_DAYS } from "../src/config/policy.js";
import { disconnectDB } from "../src/db/index.js";
import { runCleanup } from "../src/jobs/index.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

const daysAgo = (days) => new Date(Date.now() - days * DAY);

describe("how long personal data is kept", () => {
  it("deletes old chat, closed tickets, room bookings and returned loans, and nothing still open or newer", async () => {
    const [a, b] = [await createStudent(), await createStudent()];
    const item = await createItem();
    const room = await prisma.room.create({ data: { name: "Table Tennis Room", capacity: 4 } });
    const around = (limit) => [["old", daysAgo(limit + 1)], ["kept", daysAgo(limit - 1)]];

    for (const [name, at] of around(RECORD_RETENTION_DAYS)) {
      await prisma.message.create({ data: { senderId: a.id, receiverId: b.id, content: name, status: "read", createdAt: at } });
      await prisma.ticket.create({ data: { senderId: a.id, heading: name, content: "x", status: "closed", updatedAt: at, events: { create: { type: "created" } } } });
      await prisma.roomBooking.create({ data: { userId: a.id, roomId: room.id, purpose: name, startsAt: at, endsAt: at } });
    }
    await prisma.ticket.create({ data: { senderId: a.id, heading: "still open", content: "x", updatedAt: daysAgo(RECORD_RETENTION_DAYS + 1) } });
    const loan = { equipmentId: item.id, userId: a.id };
    for (const [name, at] of around(LOAN_RETENTION_DAYS)) await prisma.loan.create({ data: { ...loan, roll_no: name, dueAt: at, returnedAt: at } });
    await prisma.loan.create({ data: { ...loan, roll_no: "still out", issuedAt: daysAgo(LOAN_RETENTION_DAYS + 9), dueAt: daysAgo(LOAN_RETENTION_DAYS + 9) } });

    expect(await runCleanup()).toMatchObject({ messages: 1, tickets: 1, roomBookings: 1, loans: 1 });
    expect((await prisma.message.findMany()).map((m) => m.content)).toEqual(["kept"]);
    expect((await prisma.ticket.findMany()).map((t) => t.heading).sort()).toEqual(["kept", "still open"]);
    expect((await prisma.roomBooking.findMany()).map((r) => r.purpose)).toEqual(["kept"]);
    expect((await prisma.loan.findMany()).map((l) => l.roll_no).sort()).toEqual(["kept", "still out"]);
  });
});

describe("a copy of your own data", () => {
  it("has everything kept about the student, and nothing secret or about anyone else", async () => {
    const [me, friend, stranger] = [await createStudent({ fullname: "Me" }), await createStudent({ fullname: "Friend" }), await createStudent({ fullname: "Stranger" })];
    const desk = await createStaff();
    const item = await createItem("chess set 1", "chess");
    const say = (from, to, content) => prisma.message.create({ data: { senderId: from.id, receiverId: to.id, content, status: "sent" } });
    await say(me, friend, "from me");
    await say(friend, me, "to me");
    await say(friend, stranger, "not mine");
    await prisma.loan.create({ data: { equipmentId: item.id, roll_no: me.roll_no, dueAt: new Date(), issuedById: desk.id } });
    await prisma.loan.create({ data: { equipmentId: item.id, roll_no: stranger.roll_no, dueAt: new Date(0) } });
    const events = { create: { type: "comment", body: "We'll fix it", authorAdminId: desk.id } };
    await prisma.ticket.create({ data: { senderId: me.id, heading: "Broken clock", content: "x", events } });
    await prisma.ticket.create({ data: { senderId: stranger.id, heading: "Not mine", content: "x" } });
    await prisma.notification.create({ data: { userId: me.id, type: "announcement", title: "Hello", body: "x" } });
    await prisma.studentBlock.create({ data: { blockerId: me.id, blockedId: stranger.id } });
    await prisma.studentBlock.create({ data: { blockerId: friend.id, blockedId: me.id } });

    const agent = await signInStudent(me);
    const res = await agent.get("/api/v1/users/export-my-data");
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.account).toMatchObject({ email: me.email, roll_no: me.roll_no, phone_number: me.phone_number });
    expect(data.messages.map((m) => [m.from, m.to, m.content])).toEqual([["Me", "Friend", "from me"], ["Friend", "Me", "to me"]]);
    expect(data.loans).toEqual([expect.objectContaining({ item: "chess set 1", returnedAt: null })]);
    expect(data.tickets).toEqual([expect.objectContaining({ heading: "Broken clock", replies: [expect.objectContaining({ from: "SAC desk", text: "We'll fix it" })] })]);
    expect(data.notifications.map((n) => n.title)).toEqual(["Hello"]);
    expect(data.blockedStudents).toEqual(["Stranger"]);
    expect(data.complete).toBe(true);

    // No hashes or codes, no staff email, and no word of who blocked this student
    expect(res.text).not.toMatch(/\$2[aby]\$|passwordReset|emailVerification|desk@iiita|Desk Staff|not mine/i);
    expect(res.text).not.toContain("blocksReceived");
  });

  it("can be asked for five times an hour", async () => {
    const agent = await signInStudent(await createStudent());
    for (let i = 0; i < 5; i += 1) expect((await agent.get("/api/v1/users/export-my-data")).status).toBe(200);
    expect((await agent.get("/api/v1/users/export-my-data")).status).toBe(429);
  });
});
