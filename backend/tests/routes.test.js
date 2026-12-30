import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, createStaff, createStudent, prisma, request, resetDatabase, signInStaff, signInStudent } from "./helpers.js";
import { openApiDocument } from "../src/app.js";
import { disconnectDB } from "../src/db/index.js";
import { createRoutes } from "../src/lib/route.js";
import { WRITES_PER_MINUTE } from "../src/config/policy.js";

// Everything a visitor can call without signing in. Adding to this list is a decision: say why in SECURITY.md.
const PUBLIC = [
  "get /users/get-announcements",
  "post /admin/confirm-registration",
  "post /admin/login",
  "post /admin/refresh-token",
  "post /admin/register",
  "post /users/forgot-password",
  "post /users/google-login",
  "post /users/google-register",
  "post /users/google-verify-email",
  "post /users/login",
  "post /users/refresh-token",
  "post /users/register",
  "post /users/resend-verification-email",
  "post /users/reset-password",
  "post /users/start-google-login",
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

  it("don't take unknown fields inside a list or a group either", () => {
    const open = (schema) => (schema.type === "object" && schema.additionalProperties !== false) || [...Object.values(schema.properties ?? {}), ...(schema.items ? [schema.items] : [])].some(open);
    expect(routes.filter((r) => r.requestBody && open(r.requestBody.content["application/json"].schema)).map((r) => r.name)).toEqual([]);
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

describe("invalid input", () => {
  const agentFor = async (path) => (path.startsWith("/api/v1/admin") ? staff : signInStudent(await createStudent()));

  it("in a body is refused by every route: a list, an operator object in each field, or nothing", async () => {
    for (const { name, method, path, requestBody } of routes) {
      if (!requestBody) continue;
      const fields = Object.keys(requestBody.content["application/json"].schema.properties);
      const agent = await agentFor(path);
      for (const body of [[], Object.fromEntries(fields.map((field) => [field, { $ne: null }]))]) {
        expect([name, (await agent[method](path).send(body)).status]).toEqual([name, 400]);
      }
    }
  });

  it("in the address is refused by every route: an id that's too long, or a setting given twice", async () => {
    for (const { name, method, path, parameters = [] } of routes) {
      const agent = await agentFor(path);
      if (parameters.some((p) => p.in === "path")) {
        expect([name, (await agent[method](path.replace(/x$/, "x".repeat(65)))).status]).toEqual([name, 400]);
      }
      for (const { name: setting } of parameters.filter((p) => p.in === "query")) {
        expect([name, setting, (await agent[method](`${path}?${setting}=1&${setting}=2`)).status]).toEqual([name, setting, 400]);
      }
    }
  });
});

// Last in this file, because it uses up what the staff account may do in a minute
describe("too many requests", () => {
  it("are refused by every route that changes something, once an account used up its writes", async () => {
    const busy = await signInStudent(await createStudent());
    await Promise.all(Array.from({ length: WRITES_PER_MINUTE }, () => busy.post("/api/v1/users/cancel-reservation").send({})));
    await Promise.all(Array.from({ length: WRITES_PER_MINUTE }, () => staff.post("/api/v1/admin/return-equipment").send({})));
    for (const { name, method, path } of routes.filter((r) => isProtected(r) && r.method !== "get")) {
      const agent = path.startsWith("/api/v1/admin") ? staff : busy;
      expect([name, (await agent[method](path).send({})).status]).toEqual([name, 429]);
    }
  });

  it("are refused by every public route that takes a password, a code or an email", () => {
    const unlimited = routes.filter((r) => !isProtected(r) && r.requestBody && !r.responses[429]);
    expect(unlimited.map((r) => r.name)).toEqual([]);
  });
});
