import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app, cookieValue, createStaff, createStudent, PASSWORD, request, resetDatabase } from "./helpers.js";
import jwt from "jsonwebtoken";
import { disconnectDB } from "../src/db/index.js";
import { env } from "../src/config/env.js";
import { closeAllStreams, publish } from "../src/lib/events.js";
import { MAX_STREAMS_PER_ACCOUNT } from "../src/config/policy.js";

let server;
beforeAll(async () => {
  server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
});
beforeEach(async () => {
  closeAllStreams();
  await resetDatabase();
});
afterAll(async () => {
  closeAllStreams();
  server.close();
  await disconnectDB();
});

const signIn = async (path, email) => {
  const res = await request(app).post(`/api/v1/${path}/login`).send({ email, password: PASSWORD });
  return `accessToken=${cookieValue(res, "accessToken")}`;
};

/** Open the stream like a browser tab; `text()` is what arrived so far, `ended()` waits for the server to close it */
const open = async (cookie) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/events`, { headers: { cookie } });
  let text = "";
  const done = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of res.body) text += decoder.decode(chunk);
    return true;
  })().catch(() => true);
  const ended = (within = 500) => Promise.race([done, new Promise((resolve) => setTimeout(() => resolve(false), within))]);
  return { status: res.status, text: () => text, ended };
};

describe("the live events stream", () => {
  it("closes when its session signs out, and only that session's", async () => {
    const student = await createStudent();
    const [thief, phone] = [await signIn("users", student.email), await signIn("users", student.email)];
    const [stolen, own] = [await open(thief), await open(phone)];
    expect((await request(app).post("/api/v1/users/logout").set("Cookie", thief)).status).toBe(200);
    expect(await stolen.ended()).toBe(true);

    publish("message.new", { senderId: "someone" }, { users: [student.id] });
    expect(await own.ended()).toBe(false);
    expect(own.text()).toContain("message.new");
    expect(stolen.text()).not.toContain("message.new");
  });

  it("closes on other devices when the password changes, and everywhere when the account is deleted", async () => {
    const student = await createStudent();
    const [laptop, phone] = [await signIn("users", student.email), await signIn("users", student.email)];
    const [onLaptop, onPhone] = [await open(laptop), await open(phone)];
    await request(app).post("/api/v1/users/change-password").set("Cookie", laptop).send({ oldPassword: PASSWORD, newPassword: "Another@1" });
    expect(await onPhone.ended()).toBe(true);
    expect(await onLaptop.ended()).toBe(false);

    await request(app).post("/api/v1/users/delete-account").set("Cookie", laptop).send({ password: "Another@1" });
    expect(await onLaptop.ended()).toBe(true);
  });

  it("closes for staff who sign out", async () => {
    const staff = await createStaff();
    const cookie = await signIn("admin", staff.email);
    const desk = await open(cookie);
    await request(app).post("/api/v1/admin/logout").set("Cookie", cookie);
    expect(await desk.ended()).toBe(true);
  });

  it("doesn't outlive the access token that opened it, so the browser has to prove its session again", async () => {
    const { accessToken } = Object.fromEntries([(await signIn("users", (await createStudent()).email)).split("=")]);
    const { exp, ...claims } = jwt.decode(accessToken);
    expect(exp).toBeGreaterThan(Date.now() / 1000 + 60);
    const almostOver = jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) + 2 }, env.ACCESS_TOKEN_SECRET);
    const stream = await open(`accessToken=${almostOver}`);
    expect(stream.status).toBe(200);
    expect(await stream.ended(2500)).toBe(true);
  });

  it(`opens at most ${MAX_STREAMS_PER_ACCOUNT} times per account`, async () => {
    const [student, classmate] = [await createStudent(), await createStudent()];
    const cookie = await signIn("users", student.email);
    const tabs = await Promise.all(Array.from({ length: MAX_STREAMS_PER_ACCOUNT + 2 }, () => open(cookie)));
    expect(tabs.map((t) => t.status).sort()).toEqual([...Array(MAX_STREAMS_PER_ACCOUNT).fill(200), 429, 429]);
    expect((await open(await signIn("users", classmate.email))).status).toBe(200);
  });
});
