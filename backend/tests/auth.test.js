import bcrypt from "bcryptjs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app, cookieValue, createStaff, createStudent, nextCode, prisma, request, resetDatabase, settle, signInStaff, signInStudent, unreadCodes, PASSWORD } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { hashPassword } from "../src/utils/auth.js";

const registration = {
  fullname: "Riya Sharma",
  username: "riya",
  email: "iit2023001@iiita.ac.in",
  phone_number: "9876543210",
  roll_no: "iit2023001",
  password: "Strong@123",
};

const hashOfNewPassword = await hashPassword(PASSWORD);

beforeEach(resetDatabase);
afterAll(disconnectDB);

describe("student sign-up", () => {
  it("creates an unverified account, refuses sign-in until the email is confirmed, then signs in", async () => {
    const created = await request(app).post("/api/v1/users/register").send(registration);
    expect(created.status).toBe(201);
    expect(created.body.data.emailDelivered).toBe(false);

    const early = await request(app).post("/api/v1/users/login").send({ email: registration.email, password: registration.password });
    expect(early.status).toBe(403);
    expect(early.body.errors[0].code).toBe("EMAIL_NOT_VERIFIED");

    const verified = await request(app)
      .post("/api/v1/users/verify-email")
      .send({ email: registration.email, token: await nextCode(registration.email), password: registration.password });
    expect(verified.status).toBe(200);

    const agent = request.agent(app);
    const login = await agent.post("/api/v1/users/login").send({ email: "riya", password: registration.password });
    expect(login.status).toBe(200);
    expect(login.headers["set-cookie"].join(";")).toContain("accessToken=");

    const me = await agent.get("/api/v1/users/current-user");
    expect(me.status).toBe(200);
    expect(me.body.data.userDetails.email).toBe(registration.email);
    expect(me.body.data.userDetails).not.toHaveProperty("password");
  });

  it("explains every invalid field", async () => {
    const res = await request(app)
      .post("/api/v1/users/register")
      .send({ ...registration, email: "riya@gmail.com", phone_number: "123", password: "weak" });
    expect(res.status).toBe(400);
    const paths = res.body.errors.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["email", "phone_number", "password"]));
    expect(res.body.errors.find((e) => e.path === "email").message).toMatch(/@iiita\.ac\.in/);
  });

  it("answers the same when the email already has an account, and leaves that account alone", async () => {
    const fresh = await request(app)
      .post("/api/v1/users/register")
      .send({ ...registration, email: "iit2023002@iiita.ac.in", roll_no: "IIT2023002", username: "other", phone_number: "9876543211" });
    const owner = await createStudent({ email: registration.email, roll_no: "IIT2023001" });
    const again = await request(app).post("/api/v1/users/register").send(registration);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(fresh.body);

    await settle();
    expect(unreadCodes(registration.email)).toBe(0);
    expect(await prisma.user.findUnique({ where: { email: registration.email } })).toEqual(owner);
  });

  it("checks a password even when there's no such account, so the time taken doesn't tell", async () => {
    await createStaff({ password: null });
    const compare = vi.spyOn(bcrypt, "compare");
    const attempts = [
      ["users/login", { email: "nobody@iiita.ac.in", password: "Wrong@123" }],
      ["admin/login", { email: "nobody@iiita.ac.in", password: "Wrong@123" }],
      ["admin/login", { email: "desk@iiita.ac.in", password: "Wrong@123" }],
      ["users/verify-email", { email: "nobody@iiita.ac.in", token: "123456", password: "Wrong@123" }],
    ];
    for (const [path, body] of attempts) await request(app).post(`/api/v1/${path}`).send(body);
    const costs = compare.mock.calls.map(([, hash]) => bcrypt.getRounds(hash));
    compare.mockRestore();
    expect(costs).toEqual(attempts.map(() => bcrypt.getRounds(hashOfNewPassword)));
  });

  it("refuses an email longer than an address can be", async () => {
    const email = `${"a".repeat(260)}@iiita.ac.in`;
    for (const path of ["users/login", "users/forgot-password", "admin/login", "admin/register"]) {
      const res = await request(app).post(`/api/v1/${path}`).send({ email, password: PASSWORD });
      expect([path, res.status]).toEqual([path, 400]);
    }
  });

  it("uses one message for an unknown account and a wrong password", async () => {
    const student = await createStudent();
    const wrong = await request(app).post("/api/v1/users/login").send({ email: student.email, password: "Wrong@123" });
    const unknown = await request(app).post("/api/v1/users/login").send({ email: "nobody@iiita.ac.in", password: "Wrong@123" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });
});

describe("sessions", () => {
  it("rotates the refresh token and rejects the old one", async () => {
    const student = await createStudent();
    const agent = request.agent(app);
    const before = cookieValue(await agent.post("/api/v1/users/login").send({ email: student.email, password: PASSWORD }), "refreshToken");

    const refreshed = await agent.post("/api/v1/users/refresh-token");
    expect(refreshed.status).toBe(200);
    expect(cookieValue(refreshed, "refreshToken")).not.toBe(before);

    const replay = await request(app).post("/api/v1/users/refresh-token").send({ refreshToken: before });
    expect(replay.status).toBe(401);
  });

  it("revokes the session on sign-out", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    expect((await agent.post("/api/v1/users/logout")).status).toBe(200);
    expect((await agent.post("/api/v1/users/refresh-token")).status).toBe(401);
  });

  it("keeps student and staff tokens apart", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    expect((await agent.get("/api/v1/admin/dashboard")).status).toBe(401);
  });
});

describe("passwords", () => {
  it("resets a forgotten password with email + code, then signs in with the new one", async () => {
    const student = await createStudent();
    expect((await request(app).post("/api/v1/users/forgot-password").send({ email: student.email })).status).toBe(200);
    const token = await nextCode(student.email);

    const wrongEmail = await request(app)
      .post("/api/v1/users/verify-reset-token")
      .send({ email: "other@iiita.ac.in", token });
    expect(wrongEmail.status).toBe(400);

    const check = await request(app).post("/api/v1/users/verify-reset-token").send({ email: student.email, token });
    expect(check.status).toBe(200);

    const reset = await request(app)
      .post("/api/v1/users/reset-password")
      .send({ email: student.email, token, newPassword: "Newpass@1", confirmPassword: "Newpass@1" });
    expect(reset.status).toBe(200);

    const login = await request(app).post("/api/v1/users/login").send({ email: student.email, password: "Newpass@1" });
    expect(login.status).toBe(200);
  });

  it("changes the password when the current one is right", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    const wrong = await agent.post("/api/v1/users/change-password").send({ oldPassword: "Nope@1234", newPassword: "Another@1" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors[0].path).toBe("oldPassword");
    const right = await agent.post("/api/v1/users/change-password").send({ oldPassword: PASSWORD, newPassword: "Another@1" });
    expect(right.status).toBe(200);
  });
});

describe("staff accounts", () => {
  it("sends a code only to emails on the staff list, with the same answer for everyone", async () => {
    const outsider = await request(app).post("/api/v1/admin/register").send({ email: "someone@iiita.ac.in" });
    const listed = await request(app).post("/api/v1/admin/register").send({ email: "desk@iiita.ac.in" });
    expect([outsider.status, outsider.body]).toEqual([listed.status, listed.body]);

    await nextCode("desk@iiita.ac.in");
    await settle();
    expect(unreadCodes("someone@iiita.ac.in")).toBe(0);
    expect(await prisma.admin.count()).toBe(1);
  });

  it("sets the password only with the code emailed to the staff address", async () => {
    const credentials = { email: "desk@iiita.ac.in", password: "Strong@123" };
    const details = { name: "Desk Staff", ...credentials };
    expect((await request(app).post("/api/v1/admin/register").send({ email: details.email })).status).toBe(200);

    // Someone who knows the listed email but can't read its inbox gets nowhere
    const guess = await request(app).post("/api/v1/admin/confirm-registration").send({ ...details, token: "000000" });
    expect(guess.status).toBe(400);
    expect((await request(app).post("/api/v1/admin/login").send(credentials)).status).toBe(401);

    const code = await nextCode(details.email);
    const confirmed = await request(app).post("/api/v1/admin/confirm-registration").send({ ...details, token: code });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.name).toBe("Desk Staff");
    expect((await request(app).post("/api/v1/admin/login").send(credentials)).status).toBe(200);
  });

  it("resets a forgotten staff password with the emailed code and signs out every device", async () => {
    const staff = await createStaff();
    const desk = await signInStaff(staff);
    expect((await request(app).post("/api/v1/admin/register").send({ email: staff.email })).status).toBe(200);

    const code = await nextCode(staff.email);
    const reset = await request(app)
      .post("/api/v1/admin/confirm-registration")
      .send({ name: "Desk Staff", email: staff.email, password: "Changed@123", token: code });
    expect(reset.status).toBe(200);

    expect((await desk.get("/api/v1/admin/dashboard")).status).toBe(401);
    expect((await request(app).post("/api/v1/admin/login").send({ email: staff.email, password: PASSWORD })).status).toBe(401);
    expect((await request(app).post("/api/v1/admin/login").send({ email: staff.email, password: "Changed@123" })).status).toBe(200);
  });

  it("signs staff in", async () => {
    const staff = await createStaff();
    const res = await request(app).post("/api/v1/admin/login").send({ email: staff.email, password: PASSWORD });
    expect(res.status).toBe(200);
  });
});
