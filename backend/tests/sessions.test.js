import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { app, cookieValue, createStaff, createStudent, nextCode, prisma, request, resetDatabase, signInStaff, signInStudent, PASSWORD } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { env } from "../src/config/env.js";
import { STAFF_SESSION_HOURS, STUDENT_SESSION_DAYS } from "../src/config/policy.js";
import { runCleanup } from "../src/jobs/index.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

const me = (agent) => agent.get("/api/v1/users/current-user");
const refresh = (agent) => agent.post("/api/v1/users/refresh-token");

describe("sessions", () => {
  it("keep each device signed in on its own", async () => {
    const student = await createStudent();
    const laptop = await signInStudent(student);
    const phone = await signInStudent(student);
    expect(await prisma.session.count({ where: { userId: student.id } })).toBe(2);

    expect((await refresh(laptop)).status).toBe(200);
    expect((await refresh(phone)).status).toBe(200);
    expect((await me(laptop)).status).toBe(200);
    expect((await me(phone)).status).toBe(200);
  });

  it("store only a hash of the refresh token", async () => {
    const student = await createStudent();
    const agent = request.agent(app);
    const token = cookieValue(await agent.post("/api/v1/users/login").send({ email: student.email, password: PASSWORD }), "refreshToken");
    const session = await prisma.session.findFirst({ where: { userId: student.id } });
    expect(session.tokenHash).not.toContain(token);
    expect(session.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("end when an old refresh token is replayed, for whoever holds it", async () => {
    const student = await createStudent();
    const agent = request.agent(app);
    const stolen = cookieValue(await agent.post("/api/v1/users/login").send({ email: student.email, password: PASSWORD }), "refreshToken");
    expect((await refresh(agent)).status).toBe(200);

    const replay = await request(app).post("/api/v1/users/refresh-token").send({ refreshToken: stolen });
    expect(replay.status).toBe(401);
    // The real owner's newer token and access token stop working too: the session is gone
    expect((await refresh(agent)).status).toBe(401);
    expect((await me(agent)).status).toBe(401);
    expect(await prisma.session.count()).toBe(0);
  });

  it("let only one of two refreshes racing with the same token through", async () => {
    const student = await createStudent();
    const agent = request.agent(app);
    const token = cookieValue(await agent.post("/api/v1/users/login").send({ email: student.email, password: PASSWORD }), "refreshToken");
    const results = await Promise.all([0, 1].map(() => request(app).post("/api/v1/users/refresh-token").send({ refreshToken: token })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it("sign out only the device that signs out", async () => {
    const student = await createStudent();
    const laptop = await signInStudent(student);
    const phone = await signInStudent(student);
    expect((await laptop.post("/api/v1/users/logout")).status).toBe(200);
    expect((await me(laptop)).status).toBe(401);
    expect((await refresh(laptop)).status).toBe(401);
    expect((await me(phone)).status).toBe(200);
  });

  it("on other devices end when the password is changed", async () => {
    const student = await createStudent();
    const laptop = await signInStudent(student);
    const phone = await signInStudent(student);
    const res = await laptop.post("/api/v1/users/change-password").send({ oldPassword: PASSWORD, newPassword: "Another@1" });
    expect(res.status).toBe(200);
    expect((await me(phone)).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
  });

  it("all end when the password is reset", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    const token = await nextCode(student.email);
    const reset = await request(app)
      .post("/api/v1/users/reset-password")
      .send({ email: student.email, token, newPassword: "Newpass@1", confirmPassword: "Newpass@1" });
    expect(reset.status).toBe(200);
    expect((await me(agent)).status).toBe(401);
  });

  it("work the same way for staff", async () => {
    const staff = await createStaff();
    const deskOne = await signInStaff(staff);
    const deskTwo = await signInStaff(staff);
    expect((await deskOne.post("/api/v1/admin/refresh-token")).status).toBe(200);
    expect((await deskOne.post("/api/v1/admin/logout")).status).toBe(200);
    expect((await deskOne.get("/api/v1/admin/current-admin")).status).toBe(401);
    expect((await deskTwo.get("/api/v1/admin/current-admin")).status).toBe(200);
  });

  it("are required: an access token that names no session is refused", async () => {
    const student = await createStudent();
    const token = jwt.sign({ _id: student.id, role: "user" }, env.ACCESS_TOKEN_SECRET, { expiresIn: "15m" });
    const res = await request(app).get("/api/v1/users/current-user").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("are deleted by the cleanup job once they expire", async () => {
    const student = await createStudent();
    await signInStudent(student);
    await signInStudent(student);
    await prisma.session.updateMany({ where: { userId: student.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const live = await signInStudent(student);
    expect((await runCleanup()).sessions).toBe(2);
    expect((await me(live)).status).toBe(200);
  });
});

describe("how long a session can last", () => {
  const start = Date.now();
  afterEach(() => vi.setSystemTime(start));
  const HOURS = 60 * 60 * 1000;

  /** Keep using the app every few hours, refreshing as the browser does, for `hours`; the last refresh's status */
  const stayActive = async (path, email, hours, step) => {
    let res = await request(app).post(`/api/v1/${path}/login`).send({ email, password: PASSWORD });
    for (let passed = 0; passed < hours && res.status === 200; passed += step) {
      vi.setSystemTime(Date.now() + step * HOURS);
      res = await request(app).post(`/api/v1/${path}/refresh-token`).set("Cookie", `refreshToken=${cookieValue(res, "refreshToken")}`);
    }
    return res;
  };

  it(`is ${STAFF_SESSION_HOURS} hours for staff, however active they are`, async () => {
    const { email } = await createStaff();
    expect((await stayActive("admin", email, STAFF_SESSION_HOURS - 1, 1)).status).toBe(200);
    expect((await stayActive("admin", email, STAFF_SESSION_HOURS + 1, 1)).status).toBe(401);
  });

  it(`is ${STUDENT_SESSION_DAYS} days for students`, async () => {
    const { email } = await createStudent();
    expect((await stayActive("users", email, (STUDENT_SESSION_DAYS - 1) * 24, 12)).status).toBe(200);
    expect((await stayActive("users", email, (STUDENT_SESSION_DAYS + 1) * 24, 12)).status).toBe(401);
  });

  it("ends for the access token too, when the session row has expired", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    expect((await agent.get("/api/v1/users/current-user")).status).toBe(200);
    await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent.get("/api/v1/users/current-user")).status).toBe(401);
  });
});

describe("access tokens", () => {
  it("work only when this API signed them, for this use, with the one algorithm it uses", async () => {
    const res = await request(app).post("/api/v1/users/login").send({ email: (await createStudent()).email, password: PASSWORD });
    const { iss, aud, ...claims } = jwt.decode(cookieValue(res, "accessToken"));
    const status = async (payload, options, secret = env.ACCESS_TOKEN_SECRET) =>
      (await request(app).get("/api/v1/users/current-user").set("Cookie", `accessToken=${jwt.sign(payload, secret, options)}`)).status;

    expect([iss, aud]).toEqual([expect.any(String), expect.any(String)]);
    expect(await status({ ...claims, iss, aud })).toBe(200);
    expect(await status({ ...claims, iss, aud }, { algorithm: "HS512" })).toBe(401);
    expect(await status({ ...claims, aud })).toBe(401);
    expect(await status({ ...claims, iss })).toBe(401);
    expect(await status({ ...claims, iss: "another-app", aud })).toBe(401);
    expect(await status({ ...claims, iss, aud }, {}, "another-secret-that-is-long-enough")).toBe(401);
  });

  it("can't be swapped with refresh tokens, even if both secrets were the same", async () => {
    const res = await request(app).post("/api/v1/users/login").send({ email: (await createStudent()).email, password: PASSWORD });
    const [access, refresh] = ["accessToken", "refreshToken"].map((name) => jwt.decode(cookieValue(res, name)));
    expect(access.aud).not.toBe(refresh.aud);
    const forged = jwt.sign(access, env.REFRESH_TOKEN_SECRET);
    expect((await request(app).post("/api/v1/users/refresh-token").set("Cookie", `refreshToken=${forged}`)).status).toBe(401);
  });
});
