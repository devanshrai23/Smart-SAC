import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app, createItem, createStaff, createStudent, nextCode, PASSWORD, prisma, request, resetDatabase, settle, signInStaff, signInStudent, unreadCodes } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { runCleanup } from "../src/jobs/index.js";
import { MAX_CODE_ATTEMPTS, MAX_CODES_PER_DAY } from "../src/config/policy.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

const registration = {
  fullname: "Riya Sharma",
  username: "riya",
  email: "iit2023001@iiita.ac.in",
  phone_number: "9876543210",
  roll_no: "IIT2023001",
  password: "Strong@123",
};

const register = (overrides = {}) => request(app).post("/api/v1/users/register").send({ ...registration, ...overrides });

/** Any 6-digit code that isn't `code` */
const wrongCode = (code) => String((Number(code) % 899999) + 100001);

describe("roll numbers", () => {
  it("must match a student email at sign-up", async () => {
    const res = await register({ roll_no: "IIT2023002" });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([expect.objectContaining({ path: "roll_no", message: expect.stringContaining("IIT2023001") })]);
  });

  it("come only from a roll-number email, so nobody can sign up as another student", async () => {
    const res = await register({ email: "riya.sharma@iiita.ac.in", roll_no: "IIT2023001" });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([expect.objectContaining({ path: "email" })]);
  });

  it("belongs to one account", async () => {
    await createStudent({ roll_no: "IIT2023001", email: "someone@iiita.ac.in" });
    const res = await register();
    expect(res.status).toBe(409);
    expect(res.body.errors[0].path).toBe("roll_no");
  });

  it("can't be changed from the profile, so a blocked student can't dodge their record", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    const res = await agent.post("/api/v1/users/update-account-details").send({ fullname: "New Name", roll_no: "IIT2099999" });
    expect(res.status).toBe(200);
    const after = await prisma.user.findUnique({ where: { id: student.id } });
    expect(after.fullname).toBe("New Name");
    expect(after.roll_no).toBe(student.roll_no);
  });
});

describe("unconfirmed sign-ups", () => {
  it("don't hold an email: signing up again replaces the pending account and its code", async () => {
    expect((await register({ username: "impostor", phone_number: "9000000001" })).status).toBe(201);
    const first = await prisma.user.findUnique({ where: { email: registration.email } });

    expect((await register()).status).toBe(201);
    const second = await prisma.user.findUnique({ where: { email: registration.email } });
    expect(await prisma.user.count()).toBe(1);
    expect(second.id).not.toBe(first.id);
    expect(second.username).toBe("riya");
  });

  it("don't hold a phone number, username or roll number either", async () => {
    // Someone signs up with Riya's phone and username under another address and never confirms
    expect((await register({ email: "iit2023999@iiita.ac.in", roll_no: "IIT2023999" })).status).toBe(201);
    const res = await register();
    expect(res.status).toBe(201);
    expect(await prisma.user.findUnique({ where: { email: "iit2023999@iiita.ac.in" } })).toBeNull();
  });

  it("still lose to a confirmed account", async () => {
    await createStudent({ phone_number: registration.phone_number });
    const res = await register();
    expect(res.status).toBe(409);
    expect(res.body.errors[0].path).toBe("phone_number");
  });

  it("are deleted once their code expires", async () => {
    await register();
    await prisma.user.update({ where: { email: registration.email }, data: { emailVerificationExpires: new Date(Date.now() - 1000) } });
    const confirmed = await createStudent();
    const result = await runCleanup();
    expect(result.unconfirmedAccounts).toBe(1);
    expect(await prisma.user.findMany({ select: { id: true } })).toEqual([{ id: confirmed.id }]);
  });
});

describe("confirming an email", () => {
  const confirm = (body) => request(app).post("/api/v1/users/verify-email").send({ email: registration.email, ...body });

  it("needs the password chosen at sign-up, so a stranger's sign-up can't be confirmed by the inbox's owner", async () => {
    expect((await register()).status).toBe(201);
    // Someone else signs up with Riya's email after her, with a password they know
    expect((await register({ username: "impostor", phone_number: "9000000001", password: "Attacker@1" })).status).toBe(201);
    await nextCode(registration.email);
    const newest = await nextCode(registration.email);

    // Riya enters the newest code from her inbox, with the password she chose
    const res = await confirm({ token: newest, password: registration.password });
    expect(res.status).toBe(400);
    expect(await prisma.user.count({ where: { isVerified: true } })).toBe(0);
    const attacker = await request(app).post("/api/v1/users/login").send({ email: registration.email, password: "Attacker@1" });
    expect(attacker.status).toBe(403);
  });

  it("says the same for a wrong code and a wrong password", async () => {
    await register();
    const code = await nextCode(registration.email);
    const wrongToken = await confirm({ token: wrongCode(code), password: registration.password });
    const wrongPassword = await confirm({ token: code, password: "Another@1" });
    expect([wrongToken.status, wrongPassword.status]).toEqual([400, 400]);
    expect(wrongPassword.body).toEqual(wrongToken.body);
    expect((await confirm({ token: code, password: registration.password })).status).toBe(200);
  });

  it("asks for the password", async () => {
    await register();
    const res = await confirm({ token: await nextCode(registration.email) });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("password");
  });
});

describe("email codes", () => {
  it(`cancel the verification code after ${MAX_CODE_ATTEMPTS} wrong guesses`, async () => {
    await register();
    const { email, password } = registration;
    const code = await nextCode(email);
    for (let i = 0; i < MAX_CODE_ATTEMPTS; i += 1) {
      const res = await request(app).post("/api/v1/users/verify-email").send({ email, token: wrongCode(code), password });
      expect(res.status).toBe(400);
    }
    const right = await request(app).post("/api/v1/users/verify-email").send({ email, token: code, password });
    expect(right.status).toBe(400);
  });

  it("count guesses sent all at once", async () => {
    const student = await createStudent();
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    const code = await nextCode(student.email);
    await Promise.all(
      Array.from({ length: MAX_CODE_ATTEMPTS + 3 }, () =>
        request(app).post("/api/v1/users/verify-reset-token").send({ email: student.email, token: wrongCode(code) })
      )
    );
    expect((await prisma.user.findUnique({ where: { id: student.id } })).passwordResetAttempts).toBe(MAX_CODE_ATTEMPTS);
    const right = await request(app).post("/api/v1/users/verify-reset-token").send({ email: student.email, token: code });
    expect(right.status).toBe(400);
  });

  it("work again with a fresh code, and the attempt count starts over", async () => {
    const student = await createStudent();
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    const code = await nextCode(student.email);
    const first = await prisma.user.findUnique({ where: { id: student.id } });
    await request(app).post("/api/v1/users/verify-reset-token").send({ email: student.email, token: wrongCode(code) });

    // Pretend the first code went out two minutes ago, past the resend wait
    await prisma.user.update({ where: { id: student.id }, data: { passwordResetExpires: new Date(first.passwordResetExpires.getTime() - 2 * 60 * 1000) } });
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    const fresh = await nextCode(student.email);
    expect((await prisma.user.findUnique({ where: { id: student.id } })).passwordResetAttempts).toBe(0);
    const ok = await request(app).post("/api/v1/users/verify-reset-token").send({ email: student.email, token: fresh });
    expect(ok.status).toBe(200);
  });

  it("aren't resent more than once a minute", async () => {
    const student = await createStudent();
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    await nextCode(student.email);
    const first = await prisma.user.findUnique({ where: { id: student.id } });
    const again = await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    expect(again.status).toBe(200);
    await settle();
    const second = await prisma.user.findUnique({ where: { id: student.id } });
    expect(second.passwordResetToken).toBe(first.passwordResetToken);
    expect(second.passwordResetExpires).toEqual(first.passwordResetExpires);
  });

  it("go out once when many requests arrive at the same moment", async () => {
    const student = await createStudent();
    await Promise.all(Array.from({ length: 15 }, () => request(app).post("/api/v1/users/forgot-password").send({ email: student.email })));
    await nextCode(student.email);
    await settle();
    expect(unreadCodes(student.email)).toBe(0);
  });

  it("are stored only as a hash", async () => {
    const student = await createStudent();
    await register();
    await request(app).post("/api/v1/users/forgot-password").send({ email: student.email });
    await request(app).post("/api/v1/admin/register").send({ email: "desk@iiita.ac.in" });
    await Promise.all([registration.email, student.email, "desk@iiita.ac.in"].map(nextCode));

    const [pending, reset, staff] = await Promise.all([
      prisma.user.findUnique({ where: { email: registration.email } }),
      prisma.user.findUnique({ where: { id: student.id } }),
      prisma.admin.findUnique({ where: { email: "desk@iiita.ac.in" } }),
    ]);
    for (const stored of [pending.emailVerificationToken, reset.passwordResetToken, staff.emailVerificationToken]) {
      expect(stored).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe(`the daily limit of ${MAX_CODES_PER_DAY} codes to one inbox`, () => {
  const start = Date.now();
  const later = (ms) => vi.setSystemTime(Date.now() + ms);
  afterEach(() => vi.setSystemTime(start));

  it("stops new reset codes, keeps the last one working, and starts over a day later", async () => {
    const { email } = await createStudent();
    const forgot = () => request(app).post("/api/v1/users/forgot-password").send({ email });
    let last;
    for (let i = 0; i < MAX_CODES_PER_DAY; i += 1) {
      await forgot();
      last = await nextCode(email);
      later(61_000);
    }
    // Same answer as always, but nothing is sent
    expect((await forgot()).status).toBe(200);
    await settle();
    expect(unreadCodes(email)).toBe(0);
    expect((await request(app).post("/api/v1/users/verify-reset-token").send({ email, token: last })).status).toBe(200);

    later(24 * 60 * 60 * 1000);
    await forgot();
    await nextCode(email);
  });

  it("isn't reset by signing up again, even when another sign-up removed the pending account", async () => {
    // Each new sign-up is a new code with new guesses. A second address with the same phone number
    // replaces the pending account, and would take a count kept on the account with it.
    const other = { email: "iit2023999@iiita.ac.in", roll_no: "IIT2023999", username: "other" };
    for (let i = 0; i < MAX_CODES_PER_DAY; i += 1) {
      expect((await register()).status).toBe(201);
      if (i < 3) expect((await register(other)).status).toBe(201);
    }
    expect((await register()).status).toBe(429);
  });

  it("is forgotten by the cleanup job after a day", async () => {
    await register();
    expect(await prisma.emailCodeCount.count()).toBe(1);
    later(25 * 60 * 60 * 1000);
    await runCleanup();
    expect(await prisma.emailCodeCount.count()).toBe(0);
  });
});

describe("deleting an account", () => {
  it("needs the password, then removes the account and signs out every device", async () => {
    const student = await createStudent();
    const agent = await signInStudent(student);
    const otherDevice = await signInStudent(student);

    const wrong = await agent.post("/api/v1/users/delete-account").send({ password: "Wrong@123" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors[0].path).toBe("password");

    expect((await agent.post("/api/v1/users/delete-account").send({ password: PASSWORD })).status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: student.id } })).toBeNull();
    expect((await otherDevice.get("/api/v1/users/current-user")).status).toBe(401);
  });

  it("waits until nothing is out, and keeps the loan record by roll number", async () => {
    const student = await createStudent();
    const item = await createItem();
    const desk = await signInStaff(await createStaff());
    await desk.post("/api/v1/admin/lend-equipment").send({ equipmentId: item.id, rollNo: student.roll_no, durationMinutes: 60 });
    const agent = await signInStudent(student);

    expect((await agent.post("/api/v1/users/delete-account").send({ password: PASSWORD })).status).toBe(409);
    await desk.post("/api/v1/admin/return-equipment").send({ equipmentId: item.id });
    expect((await agent.post("/api/v1/users/delete-account").send({ password: PASSWORD })).status).toBe(200);
    expect(await prisma.loan.count({ where: { roll_no: student.roll_no } })).toBe(1);
  });

  it("limits password guesses per student, not per shared campus address", async () => {
    const guesser = await signInStudent(await createStudent());
    const classmate = await signInStudent(await createStudent());
    for (let i = 0; i < 10; i += 1) {
      expect((await guesser.post("/api/v1/users/delete-account").send({ password: "Wrong@123" })).status).toBe(400);
    }
    expect((await guesser.post("/api/v1/users/delete-account").send({ password: "Wrong@123" })).status).toBe(429);
    expect((await classmate.post("/api/v1/users/delete-account").send({ password: "Wrong@123" })).status).toBe(400);
  });
});
