import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app, createStaff, createStudent, request, resetDatabase, signInStaff, signInStudent } from "./helpers.js";
import { disconnectDB } from "../src/db/index.js";

beforeEach(resetDatabase);
afterAll(disconnectDB);

describe("every API answer", () => {
  it.each(["/api/v1/users/current-user", "/api/health", "/api/nothing-here"])("carries the security headers: %s", async (path) => {
    const { headers } = await request(app).get(path);
    expect(headers).toMatchObject({
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    });
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});

describe("input the server can't read is the sender's mistake, not a server error", () => {
  const login = () => request(app).post("/api/v1/users/login");

  it("in the address", async () => {
    const desk = await signInStaff(await createStaff());
    expect((await desk.get("/api/v1/admin/get-ticket/%E0%A4%A")).status).toBe(400);
    expect((await desk.get("/api/v1/admin/get-ticket/%00")).status).toBe(400);
    expect((await desk.get("/api/v1/admin/search?q=a%00b")).status).toBe(400);
  });

  it("in the body", async () => {
    const agent = await signInStudent(await createStudent());
    expect((await agent.post("/api/v1/users/update-account-details").send({ fullname: "a\u0000b" })).status).toBe(400);
    expect((await login().set("Content-Type", "application/json").send("{not json")).status).toBe(400);
    expect((await login().set("Content-Type", "application/json; charset=latin1").send("{}")).status).toBe(415);
    expect((await login().set("Content-Type", "application/json").set("Content-Encoding", "compress").send("{}")).status).toBe(415);
  });
});
