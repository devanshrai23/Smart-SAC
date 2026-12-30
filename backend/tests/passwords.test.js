import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcrypt";
import { app, createStaff, createStudent, PASSWORD, prisma, request, resetDatabase } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";
import { isPasswordCorrect } from "../src/utils/auth.js";

// The real hash cost, which the other tests lower
vi.unmock("../src/config/policy.js");

beforeEach(resetDatabase);
afterAll(disconnectDB);

describe("stored passwords", () => {
  const signUp = (password) =>
    request(app)
      .post("/api/v1/users/register")
      .send({ fullname: "Asha Verma", email: "iit2024001@iiita.ac.in", username: "asha", roll_no: "IIT2024001", phone_number: "9000000009", password });

  it("can't be longer than the 72 characters bcrypt reads, and are hashed at cost 12", async () => {
    const longest = "Aa1@" + "x".repeat(68);
    expect((await signUp(longest + "y")).status).toBe(400);
    expect((await signUp(longest)).status).toBe(201);
    expect(bcrypt.getRounds((await prisma.user.findFirst()).password)).toBe(12);
  });

  it("are checked off the main thread, so many sign-ins at once don't stop the API for everyone", async () => {
    let longest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 10);
    await Promise.all(Array.from({ length: 16 }, () => isPasswordCorrect("Wrong@1234", undefined)));
    clearInterval(beat);
    // On the main thread this was over 1,500 ms
    expect(longest).toBeLessThan(500);
  });

  it.each([
    ["student", createStudent, "user", "users"],
    ["staff", createStaff, "admin", "admin"],
  ])("hashed at an older, lower cost are replaced when that %s signs in", async (_who, create, model, path) => {
    const { id, email } = await create({ password: await bcrypt.hash(PASSWORD, 10) });
    const signIn = async (password) => (await request(app).post(`/api/v1/${path}/login`).send({ email, password })).status;
    const cost = async () => bcrypt.getRounds((await prisma[model].findUnique({ where: { id } })).password);

    expect([await signIn("Wrong@1234"), await cost()]).toEqual([401, 10]);
    expect([await signIn(PASSWORD), await cost()]).toEqual([200, 12]);
    expect(await signIn(PASSWORD)).toBe(200);
  });
});
