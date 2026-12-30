import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

/** Start the settings check like the server does in production; exit code 0 means it would start */
const start = (settings) => {
  const secret = () => randomBytes(32).toString("hex");
  const run = spawnSync(process.execPath, ["src/config/env.js"], {
    encoding: "utf8",
    env: { NODE_ENV: "production", DATABASE_URL: "postgresql://db/x", ACCESS_TOKEN_SECRET: secret(), REFRESH_TOKEN_SECRET: secret(), ...settings },
  });
  return { code: run.status, message: run.stderr };
};

describe("production settings", () => {
  it("accept generated secrets", () => {
    expect(start({})).toEqual({ code: 0, message: "" });
  });

  it.each([
    ["the old Docker demo secret", "local-demo-access-secret-change-me-0123456789"],
    ["the example file's value, padded", "change_me_change_me_change_me_change_me"],
    ["the test suite's secret", "test-access-secret-that-is-long-enough"],
  ])("refuse %s, because anyone who reads this repository can sign tokens with it", (_, secret) => {
    const run = start({ ACCESS_TOKEN_SECRET: secret });
    expect(run.code).toBe(1);
    expect(run.message).toContain("ACCESS_TOKEN_SECRET");
    expect(run.message).not.toContain(secret);
  });

  it.each(["DATABASE_URL", "ACCESS_TOKEN_SECRET", "REFRESH_TOKEN_SECRET"])("stop the server when %s is missing", (name) => {
    const run = start({ [name]: undefined });
    expect(run.code).toBe(1);
    expect(run.message).toContain(name);
  });

  it("refuse one secret used for both kinds of token", () => {
    const secret = randomBytes(32).toString("hex");
    expect(start({ ACCESS_TOKEN_SECRET: secret, REFRESH_TOKEN_SECRET: secret }).code).toBe(1);
  });
});
