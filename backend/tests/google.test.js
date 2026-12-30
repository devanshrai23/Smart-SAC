import jwt from "jsonwebtoken";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app, cookieValue, createStudent, nextCode, PASSWORD, prisma, request, resetDatabase, settle, signInStudent, unreadCodes } from "./helpers.js";
import { env } from "../src/config/env.js";
import { disconnectDB } from "../src/db/index.js";
import { logger } from "../src/lib/logger.js";

const CLIENT = "test-client.apps.googleusercontent.com";
const API = "/api/v1/users";
const ORIGIN = "http://localhost:5173";

beforeEach(async () => {
  await resetDatabase();
  Object.assign(env, { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: "test-google-secret" });
});
afterEach(() => vi.unstubAllGlobals());
afterAll(disconnectDB);

/** Stands in for Google's token address: signs in the account `sub`, with any claim changed */
const google = (sub, claims = {}) => {
  const answer = vi.fn(async () => {
    const token = { iss: "https://accounts.google.com", aud: CLIENT, sub, nonce: answer.nonce, exp: Math.floor(Date.now() / 1000) + 3600, ...claims };
    return Response.json({ id_token: jwt.sign(token, "signed-by-google") });
  });
  vi.stubGlobal("fetch", answer);
  return answer;
};

/** Go to Google and come back: what the web app sends when the person returns */
const visit = async (agent, answer, path = "start-google-login", body = undefined) => {
  const res = await agent.post(`${API}/${path}`).set("Origin", ORIGIN).send(body);
  expect(res.status).toBe(200);
  const sent = Object.fromEntries(new URL(res.body.data.url).searchParams);
  answer.nonce = sent.nonce;
  return { sent, back: { code: "code-from-google", state: sent.state }, res };
};

const connect = async (agent, sub) => {
  const { back } = await visit(agent, google(sub), "start-google-connect", { password: PASSWORD });
  return agent.post(`${API}/connect-google`).send(back);
};

const signIn = async (sub, claims) => {
  const agent = request.agent(app);
  const { back } = await visit(agent, google(sub, claims));
  return { agent, res: await agent.post(`${API}/google-login`).send(back) };
};

describe("going to Google", () => {
  it("sends the person to Google with a one-time state and nonce, and remembers them in a cookie scripts can't read", async () => {
    const { sent, res } = await visit(request.agent(app), google("g-1"));
    expect(res.body.data.url).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(sent).toMatchObject({ client_id: CLIENT, redirect_uri: `${ORIGIN}/google-callback`, response_type: "code", scope: "openid email", prompt: "select_account" });
    expect(sent.state).not.toBe(sent.nonce);
    expect([].concat(res.headers["set-cookie"]).join()).toMatch(/^googleSignIn=[^;]+;.*HttpOnly/i);
    expect(res.text).not.toContain("test-google-secret");
  });

  it("says so when the server has no Google settings", async () => {
    env.GOOGLE_CLIENT_SECRET = "";
    const res = await request(app).post(`${API}/start-google-login`);
    expect([res.status, res.body.message]).toEqual([503, expect.stringMatching(/isn't set up/)]);
  });

  it("asks for the password before it connects an account", async () => {
    const agent = await signInStudent(await createStudent());
    const res = await agent.post(`${API}/start-google-connect`).send({ password: "Wrong@123" });
    expect([res.status, res.body.errors[0].path]).toEqual([400, "password"]);
    expect(cookieValue(res, "googleSignIn")).toBeNull();
  });
});

describe("signing in with Google", () => {
  it("works on any device once the student connected the account, and the student is told about the connection", async () => {
    const student = await createStudent();
    const laptop = await signInStudent(student);
    expect((await laptop.get(`${API}/current-user`)).body.data.googleConnected).toBe(false);

    expect((await connect(laptop, "g-1")).status).toBe(200);
    expect((await laptop.get(`${API}/current-user`)).body.data.googleConnected).toBe(true);
    expect(await prisma.notification.findMany({ where: { userId: student.id }, select: { title: true } })).toEqual([{ title: "Google account connected" }]);

    const { agent: phone, res } = await signIn("g-1");
    expect([res.status, res.body.data.user.id]).toEqual([200, student.id]);
    expect((await phone.get(`${API}/current-user`)).body.data.userDetails.roll_no).toBe(student.roll_no);
    expect(res.text).not.toContain("g-1");
  });

  it("refuses a Google account nobody connected, even one with a student's email", async () => {
    const student = await createStudent();
    const { agent, res } = await signIn("g-stranger", { email: student.email, email_verified: true });
    expect([res.status, res.body.errors[0].code]).toEqual([404, "GOOGLE_NOT_CONNECTED"]);
    expect(cookieValue(res, "accessToken")).toBeNull();
    expect((await agent.get(`${API}/current-user`)).status).toBe(401);
    expect(await prisma.user.count()).toBe(1);
  });

  it("refuses an answer this browser didn't ask for, without asking Google", async () => {
    await createStudent({ googleId: "g-1" });
    const answer = google("g-1");
    const { back } = await visit(request.agent(app), answer);
    const noCookie = await request(app).post(`${API}/google-login`).send(back);
    const other = request.agent(app);
    await visit(other, answer);
    const otherState = await other.post(`${API}/google-login`).send(back);
    expect([noCookie.status, otherState.status]).toEqual([400, 400]);
    expect(answer).not.toHaveBeenCalled();
  });

  it.each([
    ["for another app", { aud: "someone-else" }],
    ["from someone else than Google", { iss: "https://accounts.example.com" }],
    ["that ran out", { exp: 1 }],
    ["for another sign-in", { nonce: "older" }],
    ["without an account", { sub: undefined }],
  ])("refuses a token %s", async (_, claims) => {
    await createStudent({ googleId: "g-1" });
    const { res } = await signIn("g-1", claims);
    expect([res.status, cookieValue(res, "accessToken")]).toEqual([400, null]);
  });

  it.each([
    ["refuses the code", async () => Response.json({ error: "invalid_grant" }, { status: 400 })],
    ["answers without a token", async () => Response.json({})],
    ["answers with something else", async () => new Response("<html>")],
    ["can't be reached", async () => Promise.reject(new TypeError("fetch failed"))],
  ])("refuses the sign-in when Google %s, and keeps the code out of the log", async (_, reply) => {
    const agent = request.agent(app);
    const { back } = await visit(agent, google("g-1"));
    vi.stubGlobal("fetch", reply);
    const res = await agent.post(`${API}/google-login`).send(back);
    expect([res.status, res.body.message]).toEqual([400, expect.stringMatching(/Google didn't confirm/)]);
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toMatch(/code-from-google|test-google-secret/);
  });
});

describe("signing up with Google", () => {
  const asha = { fullname: "Asha Verma", username: "asha", phone_number: "9000000009", email: "iit2024001@iiita.ac.in" };
  const register = (agent, body = asha) => agent.post(`${API}/google-register`).send(body);
  const confirm = (agent, token, email = asha.email) => agent.post(`${API}/google-verify-email`).send({ email, token });

  it("needs one code from the college inbox, and no password", async () => {
    const { agent } = await signIn("g-new");
    expect((await register(agent)).status).toBe(201);
    // Not before the code
    expect((await signIn("g-new")).res.status).toBe(404);

    const res = await confirm(agent, await nextCode(asha.email));
    expect([res.status, res.body.data.user.roll_no]).toEqual([200, "IIT2024001"]);
    expect((await agent.get(`${API}/current-user`)).body.data).toMatchObject({ googleConnected: true, hasPassword: false });

    expect((await signIn("g-new")).res.body.data.user.email).toBe(asha.email);
    for (const password of ["", "null", PASSWORD]) {
      expect((await request(app).post(`${API}/login`).send({ email: asha.email, password })).status).not.toBe(200);
    }
  });

  it("takes the roll number from a student's college email only", async () => {
    const { agent } = await signIn("g-new");
    for (const email of ["asha@gmail.com", "desk@iiita.ac.in", "iit2024001@iiita.ac.in.example.com"]) {
      expect([email, (await register(agent, { ...asha, email })).status]).toEqual([email, 400]);
    }
    expect((await register(agent, { ...asha, roll_no: "IIT2024002" })).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it("needs a Google sign-in in the same browser first", async () => {
    const agent = request.agent(app);
    const { res: trip } = await visit(agent, google("g-new"));
    // The cookie for the way to Google isn't proof of an account there
    const forged = request(app).post(`${API}/google-register`).set("Cookie", `googleSignUp=${cookieValue(trip, "googleSignIn")}`).send(asha);
    expect([(await register(agent)).status, (await confirm(agent, "123456")).status, (await forged).status]).toEqual([400, 400, 400]);
    await settle();
    expect([await prisma.user.count(), unreadCodes(asha.email)]).toEqual([0, 0]);
  });

  it("can't be finished by the inbox's owner for a stranger, or by a stranger for the owner", async () => {
    const { agent: stranger } = await signIn("g-stranger");
    await register(stranger);
    const token = await nextCode(asha.email);
    const { agent: owner } = await signIn("g-owner");
    expect((await confirm(owner, token)).status).toBe(400);
    expect((await request(app).post(`${API}/verify-email`).send({ email: asha.email, token, password: PASSWORD })).status).toBe(400);
    expect(await prisma.user.count({ where: { isVerified: true } })).toBe(0);

    // The owner's own sign-up replaces the stranger's
    expect((await register(owner)).status).toBe(201);
    const own = await nextCode(asha.email);
    expect((await confirm(stranger, own)).status).toBe(400);
    expect((await confirm(owner, own)).status).toBe(200);
  });

  it("doesn't confirm a sign-up that was started with a password", async () => {
    const { agent } = await signIn("g-new");
    await request(app).post(`${API}/register`).send({ ...asha, roll_no: "IIT2024001", password: PASSWORD });
    expect((await confirm(agent, await nextCode(asha.email))).status).toBe(400);
  });

  it("changes nothing for an email that has an account, and only its inbox learns that", async () => {
    const student = await createStudent({ roll_no: "IIT2024001" });
    const { agent } = await signIn("g-new");
    const res = await register(agent);
    const { agent: other } = await signIn("g-other");
    const unknown = await register(other, { ...asha, username: "ravi", phone_number: "9000000008", email: "iit2024002@iiita.ac.in" });
    expect([res.status, res.body]).toEqual([unknown.status, unknown.body]);
    expect(unreadCodes(asha.email)).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: student.id } })).toMatchObject({ googleId: null, password: student.password });
  });

  it("doesn't keep the Google account from someone who connects it to a real account", async () => {
    const { agent } = await signIn("g-1");
    await register(agent);
    expect((await connect(await signInStudent(await createStudent()), "g-1")).status).toBe(200);
    // And the sign-up that was still open can't take it back
    expect([(await register(agent)).status, (await confirm(agent, await nextCode(asha.email))).status]).toEqual([409, 400]);
  });

  it("lets the student set a password later, by email", async () => {
    const student = await createStudent({ googleId: "g-1", password: null });
    const { agent } = await signIn("g-1");
    expect((await agent.post(`${API}/change-password`).send({ oldPassword: "null", newPassword: "Another@1" })).status).toBe(400);
    expect((await agent.post(`${API}/delete-account`).send({ password: "null" })).status).toBe(400);
    await request(app).post(`${API}/forgot-password`).send({ email: student.email });
    await request(app).post(`${API}/reset-password`).send({ email: student.email, token: await nextCode(student.email), newPassword: "Another@1", confirmPassword: "Another@1" });
    expect((await request(app).post(`${API}/login`).send({ email: student.email, password: "Another@1" })).status).toBe(200);
  });
});

describe("connecting Google", () => {
  it("needs an answer to this student's own request", async () => {
    const [me, other] = [await signInStudent(await createStudent()), await signInStudent(await createStudent())];
    const mine = await visit(me, google("g-1"), "start-google-connect", { password: PASSWORD });
    const theirs = await other.post(`${API}/connect-google`).set("Cookie", `googleSignIn=${cookieValue(mine.res, "googleSignIn")}`).send(mine.back);
    // Started on the sign-in page, so nobody typed the password
    const { back } = await visit(me, google("g-1"));
    const withoutPassword = await me.post(`${API}/connect-google`).send(back);
    expect([theirs.status, withoutPassword.status]).toEqual([400, 400]);
    expect(await prisma.user.count({ where: { googleId: { not: null } } })).toBe(0);
  });

  it("refuses a Google account that belongs to another student", async () => {
    const owner = await createStudent({ googleId: "g-1" });
    const res = await connect(await signInStudent(await createStudent()), "g-1");
    expect([res.status, res.body.message]).toEqual([409, expect.stringMatching(/another Smart SAC account/)]);
    expect((await prisma.user.findUnique({ where: { googleId: "g-1" } })).id).toBe(owner.id);
  });

  it("ends when the student disconnects it", async () => {
    const agent = await signInStudent(await createStudent({ googleId: "g-1" }));
    expect((await agent.post(`${API}/disconnect-google`)).status).toBe(200);
    expect((await signIn("g-1")).res.status).toBe(404);
  });

  it("ends when a forgotten password is reset, so someone who knew the old one can't get back in", async () => {
    const student = await createStudent({ googleId: "g-1" });
    await request(app).post(`${API}/forgot-password`).send({ email: student.email });
    const token = await nextCode(student.email);
    const reset = await request(app).post(`${API}/reset-password`).send({ email: student.email, token, newPassword: "Another@1", confirmPassword: "Another@1" });
    expect(reset.status).toBe(200);
    expect((await signIn("g-1")).res.status).toBe(404);
  });

  it("is in the copy of the student's data", async () => {
    const agent = await signInStudent(await createStudent({ googleId: "g-1" }));
    expect((await agent.get(`${API}/export-my-data`)).body.data.account.googleId).toBe("g-1");
  });
});
