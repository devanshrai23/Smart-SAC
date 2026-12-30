import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createItem, createStaff, createStudent, PASSWORD, resetDatabase, signInStaff, signInStudent } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { HOLD_AGAIN_MINUTES, READS_PER_MINUTE, TICKETS_PER_HOUR, WRITES_PER_MINUTE } from "../src/config/policy.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

const statuses = async (n, send) => (await Promise.all(Array.from({ length: n }, send))).map((res) => res.status);
const count = (list, status) => list.filter((s) => s === status).length;

describe("limits per signed-in account", () => {
  it("cover every write, however many routes share the work, and don't touch classmates", async () => {
    const busy = await signInStudent(await createStudent());
    const classmate = await signInStudent(await createStudent());
    const marks = await statuses(WRITES_PER_MINUTE - 10, () => busy.post("/api/v1/users/mark-notifications-read").send({}));
    expect(count(marks, 200)).toBe(WRITES_PER_MINUTE - 10);
    const profile = await statuses(20, () => busy.post("/api/v1/users/update-account-details").send({ fullname: "New Name" }));
    expect(count(profile, 429)).toBe(10);
    expect((await classmate.post("/api/v1/users/mark-notifications-read").send({})).status).toBe(200);
  });

  it("cover staff writes and everyone's reads", async () => {
    const desk = await signInStaff(await createStaff());
    const writes = await statuses(WRITES_PER_MINUTE + 5, () => desk.post("/api/v1/admin/return-equipment").send({ equipmentId: "none" }));
    expect(count(writes, 429)).toBe(5);
    const reads = await statuses(READS_PER_MINUTE + 5, () => desk.get("/api/v1/admin/current-admin"));
    expect(count(reads, 429)).toBe(5);
  });

  it("are lower for tickets, because each one emails the sports head", async () => {
    const item = await createItem();
    const agent = await signInStudent(await createStudent());
    const broken = await statuses(TICKETS_PER_HOUR - 1, () => agent.post("/api/v1/users/create-ticket").send({ equipmentId: item.id, heading: "Broken", content: "String" }));
    const wanted = await statuses(3, () => agent.post("/api/v1/users/request-new-equipment").send({ game: "chess", equipment: "board", heading: "More", details: "Please" }));
    expect(count([...broken, ...wanted], 201)).toBe(TICKETS_PER_HOUR);
    expect(count(wanted, 429)).toBe(2);
  });

  it("stop guesses at the current password from a session someone else got hold of", async () => {
    const agent = await signInStudent(await createStudent());
    const guesses = await statuses(12, () => agent.post("/api/v1/users/change-password").send({ oldPassword: "Wrong@123", newPassword: "Another@1" }));
    expect([count(guesses, 400), count(guesses, 429)]).toEqual([10, 2]);
    expect((await agent.post("/api/v1/users/delete-account").send({ password: PASSWORD })).status).toBe(429);
  });
});

describe("holding the same item again", () => {
  const start = Date.now();
  afterEach(() => vi.setSystemTime(start));
  const reserve = (agent, item) => agent.post("/api/v1/users/reserve-equipment").send({ equipmentId: item.id });
  const cancel = (agent, item) => agent.post("/api/v1/users/cancel-reservation").send({ equipmentId: item.id });

  it(`has to wait ${HOLD_AGAIN_MINUTES} minutes, so nobody can keep an item for themselves without collecting it`, async () => {
    const [racket, board] = [await createItem(), await createItem("chess board 1", "chess")];
    const student = await createStudent();
    const agent = await signInStudent(student);
    const classmate = await signInStudent(await createStudent());
    expect((await reserve(agent, racket)).status).toBe(200);
    await cancel(agent, racket);

    const again = await reserve(agent, racket);
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/again at/);
    // Anything else is fine, and so is the same item for someone else
    expect((await reserve(agent, board)).status).toBe(200);
    expect((await reserve(classmate, racket)).status).toBe(200);

    await cancel(classmate, racket);
    await cancel(agent, board);
    vi.setSystemTime(start + (HOLD_AGAIN_MINUTES + 1) * 60 * 1000);
    expect((await reserve(await signInStudent(student), racket)).status).toBe(200);
  });

  it("is fine when the desk released the hold", async () => {
    const racket = await createItem();
    const agent = await signInStudent(await createStudent());
    const desk = await signInStaff(await createStaff());
    await reserve(agent, racket);
    expect((await desk.post("/api/v1/admin/release-reservation").send({ equipmentId: racket.id })).status).toBe(200);
    expect((await reserve(agent, racket)).status).toBe(200);
  });

  it("is fine right after collecting and returning it", async () => {
    const racket = await createItem();
    const student = await createStudent();
    const agent = await signInStudent(student);
    const desk = await signInStaff(await createStaff());
    await reserve(agent, racket);
    await desk.post("/api/v1/admin/lend-equipment").send({ equipmentId: racket.id, rollNo: student.roll_no, durationMinutes: 60 });
    await desk.post("/api/v1/admin/return-equipment").send({ equipmentId: racket.id });
    expect((await reserve(agent, racket)).status).toBe(200);
  });
});
