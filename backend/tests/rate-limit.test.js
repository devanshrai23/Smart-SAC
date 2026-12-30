import express from "express";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createRoutes } from "../src/lib/route.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";
import { createAuthLimiters } from "../src/middlewares/rateLimit.middleware.js";

// The sign-in limiter is off in the app the other tests use (they sign in many times), so it runs here
// on a small app of its own, mounted like the real one

const signInApp = () => {
  const routes = createRoutes({ prefix: "/users", tag: "Test" });
  routes.post("/login", { summary: "Sign in", auth: "public", limiter: createAuthLimiters() }, (req, res) => res.sendStatus(200));
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api/v1/users", routes.router);
  app.use(errorHandler);
  return app;
};

const signIn = async (app, email, { path = "/api/v1/users/login", ip = "203.0.113.7" } = {}) =>
  (await request(app).post(path).set("X-Forwarded-For", ip).send({ email })).status;

/** Use up the attempts one address has at one account */
const useUp = async (app, email, options) => {
  for (let i = 0; i < 10; i += 1) expect(await signIn(app, email, options)).toBe(200);
  expect(await signIn(app, email, options)).toBe(429);
};

describe("sign-in rate limit", () => {
  it("lets many students behind one campus address sign in", async () => {
    const app = signInApp();
    for (let i = 1; i <= 30; i += 1) {
      expect(await signIn(app, `iit2023${String(i).padStart(3, "0")}@iiita.ac.in`)).toBe(200);
    }
  });

  it("still stops repeated attempts at one account", async () => {
    const app = signInApp();
    await useUp(app, "iit2023001@iiita.ac.in");
    expect(await signIn(app, "iit2023002@iiita.ac.in")).toBe(200);
  });

  it("can't be reset by writing the same email another way", async () => {
    const app = signInApp();
    await useUp(app, "iit2023001@iiita.ac.in");
    for (const email of ["IIT2023001@iiita.ac.in", " iit2023001@iiita.ac.in", "iit2023001@iiita.ac.in \t"]) {
      expect(await signIn(app, email)).toBe(429);
    }
  });

  it("can't be reset by writing the same path another way", async () => {
    const app = signInApp();
    await useUp(app, "iit2023001@iiita.ac.in");
    for (const path of ["/api/v1/users/Login", "/api/v1/users/login/", "/api/v1/USERS/login", "/api/v1/users/login?x=1"]) {
      expect(await signIn(app, "iit2023001@iiita.ac.in", { path })).toBe(429);
    }
  });

  it("stops guesses at one account that come from many addresses", async () => {
    const app = signInApp();
    const answers = [];
    for (let i = 0; i < 120; i += 1) answers.push(await signIn(app, "iit2023001@iiita.ac.in", { ip: `198.51.100.${i}` }));
    expect(answers.filter((status) => status === 200)).toHaveLength(100);
    expect(await signIn(app, "iit2023002@iiita.ac.in", { ip: "198.51.100.1" })).toBe(200);
  });

  it("keeps nothing of what a visitor typed, however long it is", async () => {
    const app = signInApp();
    const stored = vi.spyOn(Map.prototype, "set");
    await signIn(app, "x".repeat(90_000));
    const keys = stored.mock.calls.map(([key]) => key).filter((key) => typeof key === "string");
    stored.mockRestore();
    expect(keys.length).toBeGreaterThan(0);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThan(100);
  });

  it("counts one IPv6 network as one address", async () => {
    const app = signInApp();
    for (let i = 1; i <= 10; i += 1) expect(await signIn(app, "iit2023001@iiita.ac.in", { ip: `2001:db8:1:2::${i}` })).toBe(200);
    expect(await signIn(app, "iit2023001@iiita.ac.in", { ip: "2001:db8:1:2:aaaa::1" })).toBe(429);
    expect(await signIn(app, "iit2023001@iiita.ac.in", { ip: "2001:db8:1:3::1" })).toBe(200);
  });
});
