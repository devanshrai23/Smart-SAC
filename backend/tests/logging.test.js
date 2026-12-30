import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, createItem, createStaff, createStudent, prisma, request, resetDatabase, signInStaff, signInStudent } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { withoutPersonalData } from "../src/lib/sentry.js";

// The real log lines, collected here instead of printed
const lines = vi.hoisted(() => []);
vi.mock("../src/lib/logger.js", async (importOriginal) => {
  const { default: pino } = await import("pino");
  return { ...(await importOriginal()), logger: pino({ level: "info" }, { write: (line) => lines.push(JSON.parse(line)) }) };
});

beforeEach(async () => {
  await resetDatabase();
  lines.length = 0;
});
afterAll(disconnectDB);

describe("the log", () => {
  it("shows failed sign-ins with the address and the account, but not what was typed", async () => {
    const student = await createStudent();
    const staff = await createStaff();
    await request(app).post("/api/v1/users/login").send({ email: student.email, password: "Wrong@123" });
    await request(app).post("/api/v1/users/login").send({ email: "MyPassword@1", password: "Wrong@123" });
    await request(app).post("/api/v1/admin/login").send({ email: staff.email, password: "Wrong@123" });

    const failed = lines.filter((l) => l.msg === "sign-in failed");
    expect(failed.map((l) => l.account)).toEqual([`user ${student.id}`, null, `admin ${staff.id}`]);
    expect(failed.every((l) => l.ip)).toBe(true);
    const all = JSON.stringify(lines).toLowerCase();
    for (const typed of [student.email, "mypassword@1", "wrong@123"]) expect(all).not.toContain(typed);
  });

  it("shows who was refused, and from where", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    lines.length = 0;
    await agent.get("/api/v1/admin/dashboard");
    expect(lines).toEqual([expect.objectContaining({ ip: expect.any(String), res: { statusCode: 401 } })]);
  });

  it("shows which staff member changed what", async () => {
    const staff = await createStaff();
    const desk = await signInStaff(staff);
    const item = await createItem();
    lines.length = 0;
    await desk.post("/api/v1/admin/remove-equipment").send({ equipmentId: item.id });
    expect(lines).toEqual([
      expect.objectContaining({
        account: `admin ${staff.id}`,
        ids: { equipmentId: item.id },
        req: expect.objectContaining({ method: "POST", path: "/api/v1/admin/remove-equipment" }),
      }),
    ]);
  });

  it("leaves out roll numbers and search text", async () => {
    const desk = await signInStaff(await createStaff());
    lines.length = 0;
    await desk.get("/api/v1/admin/get-student/IIT2023042");
    await desk.get("/api/v1/admin/search").query({ q: "Riya Sharma" });
    expect(lines.map((l) => l.req.path)).toEqual(["/api/v1/admin/get-student", "/api/v1/admin/search"]);
    expect(JSON.stringify(lines)).not.toMatch(/IIT2023042|Riya/i);
  });
});

it("sends no address, account, typed text or roll number to Sentry", () => {
  const event = {
    message: "boom",
    user: { ip_address: "203.0.113.5" },
    breadcrumbs: [{ category: "http", data: { "http.query": "?q=Riya" } }],
    request: {
      method: "POST",
      url: "http://sac.example.org/api/v1/admin/get-student/IIT2023042?q=Riya",
      query_string: "q=Riya",
      data: '{"password":"Secret@123"}',
      cookies: { accessToken: "token" },
      headers: { "x-forwarded-for": "203.0.113.5" },
    },
    contexts: { trace: { op: "http.server", data: { "http.url": "http://sac.example.org/api/v1/admin/get-student/IIT2023042", "http.route": "/:rollNo" } } },
    spans: [{ op: "db", data: { "url.query": "q=Riya", "db.system": "postgresql" } }],
  };
  expect(withoutPersonalData(event)).toEqual({
    message: "boom",
    request: { method: "POST", url: "/api/v1/admin/get-student" },
    contexts: { trace: { op: "http.server", data: { "http.route": "/:rollNo" } } },
    spans: [{ op: "db", data: { "db.system": "postgresql" } }],
  });
});

it("records on the loan that staff overrode a borrowing block, as the desk screen says", async () => {
  const [staff, student] = [await createStaff(), await createStudent()];
  const [late, wanted] = [await createItem(), await createItem("chess board 1", "chess")];
  const desk = await signInStaff(staff);
  const lend = (equipmentId, extra) => desk.post("/api/v1/admin/lend-equipment").send({ equipmentId, rollNo: student.roll_no, durationMinutes: 60, ...extra });
  expect((await lend(late.id)).status).toBe(200);
  await prisma.loan.updateMany({ data: { dueAt: new Date(Date.now() - 60 * 60 * 1000) } });
  expect((await lend(wanted.id)).status).toBe(409);
  expect((await lend(wanted.id, { overrideBlock: true })).status).toBe(200);
  const loans = await prisma.loan.findMany({ orderBy: { issuedAt: "asc" }, select: { overrodeBlock: true, issuedById: true } });
  expect(loans).toEqual([{ overrodeBlock: false, issuedById: staff.id }, { overrodeBlock: true, issuedById: staff.id }]);
});
