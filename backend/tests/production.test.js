import { afterAll, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { disconnectDB } from "../src/db/index.js";

vi.mock("../src/config/env.js", async (importOriginal) => {
  const { env } = await importOriginal();
  return { env: { ...env, isProduction: true } };
});

afterAll(disconnectDB);

it("keeps the API's documentation to development", async () => {
  expect((await request(app).get("/api/docs/")).status).toBe(404);
  expect((await request(app).get("/api/openapi.json")).status).toBe(404);
});

it("tells browsers to use only HTTPS", async () => {
  expect((await request(app).get("/api/health")).headers["strict-transport-security"]).toBe("max-age=31536000");
});
