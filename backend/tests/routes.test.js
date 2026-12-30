import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, createStaff, createStudent, prisma, request, resetDatabase, signInStaff, signInStudent } from "./helpers.js";
import { openApiDocument } from "../src/app.js";
import { disconnectDB } from "../src/db/index.js";
import { createRoutes } from "../src/lib/route.js";

// Everything a visitor can call without signing in. Adding to this list is a decision: say why in SECURITY.md.
const PUBLIC = [
  "get /users/get-announcements",
  "post /admin/confirm-registration",
  "post /admin/login",
  "post /admin/refresh-token",
  "post /admin/register",
  "post /users/forgot-password",
  "post /users/login",
  "post /users/refresh-token",
  "post /users/register",
  "post /users/resend-verification-email",
  "post /users/reset-password",
  "post /users/verify-email",
  "post /users/verify-reset-token",
];

const routes = Object.entries(openApiDocument.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, operation]) => ({ name: `${method} ${path}`, method, path: `/api/v1${path.replace(/\{\w+\}/g, "x")}`, ...operation }))
);
const isProtected = (route) => Boolean(route.security);

let student, staff;
beforeAll(async () => {
  await resetDatabase();
  student = await signInStudent(await createStudent());
  staff = await signInStaff(await createStaff());
});
afterAll(disconnectDB);

describe("who may call each route", () => {
  it("is public only for the routes on the list", () => {
    expect(routes.filter((r) => !isProtected(r)).map((r) => r.name).sort()).toEqual(PUBLIC);
    expect(routes.length).toBeGreaterThan(60);
  });

  it("has to be said, or the server doesn't start", () => {
    const { get } = createRoutes({ prefix: "/users", tag: "Test" });
    expect(() => get("/forgot-to-say", { summary: "x" }, () => {})).toThrow(/auth/);
    expect(() => get("/typo", { summary: "x", auth: "amdin" }, () => {})).toThrow(/auth/);
  });

  it.each(routes.filter(isProtected).map((r) => [r.name, r]))("%s refuses visitors and the other role", async (name, { method, path }) => {
    expect((await request(app)[method](path)).status).toBe(401);
    if (path.startsWith("/api/v1/admin")) expect((await student[method](path)).status).toBe(401);
    if (path.startsWith("/api/v1/users")) expect((await staff[method](path)).status).toBe(401);
  });
});

describe("request bodies", () => {
  it("are refused by every route when they have a field it doesn't know", async () => {
    for (const { name, method, path, requestBody } of routes) {
      if (!requestBody) continue;
      const agent = path.startsWith("/api/v1/admin") ? staff : student;
      const res = await agent[method](path).send({ isVerified: true });
      expect([name, res.status, res.body.errors.some((e) => /isVerified/.test(e.message))]).toEqual([name, 400, true]);
    }
  });

  it("can't book a room or open a ticket as someone else", async () => {
    const victim = await createStudent();
    const room = await prisma.room.create({ data: { name: "Table Tennis Room", capacity: 4 } });
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const booking = await student.post("/api/v1/users/book-room").send({ roomId: room.id, startsAt: tomorrow, hours: 1, userId: victim.id });
    const ticket = await student.post("/api/v1/users/create-ticket").send({ equipmentId: "x", heading: "a", content: "b", user: { id: victim.id } });
    expect([booking.status, ticket.status]).toEqual([400, 400]);
    expect(await prisma.roomBooking.count()).toBe(0);
  });
});
