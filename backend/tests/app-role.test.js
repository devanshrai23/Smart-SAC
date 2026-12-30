import { spawnSync } from "node:child_process";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_DATABASE_URL } from "./test-env.js";

// The role the Docker stack's app signs in with (src/db/app-role.js)
const ROLE = "smartsac_app_test";
const appUrl = Object.assign(new URL(TEST_DATABASE_URL), { username: ROLE, password: "p%27w-1" }).toString();
const owner = new pg.Client({ connectionString: TEST_DATABASE_URL });
const setUp = (url) =>
  spawnSync(process.execPath, ["src/db/app-role.js"], { encoding: "utf8", env: { DATABASE_URL: url, MIGRATION_DATABASE_URL: TEST_DATABASE_URL } });
let app;

beforeAll(async () => {
  await owner.connect();
  // Twice, because it runs at every start
  for (let i = 0; i < 2; i += 1) expect(setUp(appUrl)).toMatchObject({ status: 0, stderr: "" });
  app = new pg.Client({ connectionString: appUrl });
  await app.connect();
});
afterAll(async () => {
  await app?.end();
  await owner.query(`DROP OWNED BY ${ROLE}; DROP ROLE ${ROLE}`);
  await owner.end();
});

describe("the app's database role", () => {
  it("reads and changes rows in every table the app has", async () => {
    const { rows } = await owner.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'");
    expect(rows.length).toBeGreaterThan(10);
    for (const { tablename } of rows) {
      const can = await app.query("SELECT bool_and(has_table_privilege($1, p)) AS ok FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p", [`public."${tablename}"`]);
      expect([tablename, can.rows[0].ok]).toEqual([tablename, true]);
    }
  });

  it.each([
    'DROP TABLE "User"',
    'TRUNCATE "Loan"',
    'ALTER TABLE "Admin" ADD COLUMN x int',
    "CREATE TABLE stolen (x int)",
    "CREATE ROLE intruder SUPERUSER",
    'SELECT * FROM "_prisma_migrations"',
    "SELECT pg_read_file('/etc/passwd')",
    "COPY (SELECT 1) TO PROGRAM 'true'",
  ])("can't run %s", async (sql) => {
    await expect(app.query(sql)).rejects.toMatchObject({ code: "42501" }); // insufficient_privilege
  });

  it("gives up on a query after 15 seconds", async () => {
    expect((await app.query("SHOW statement_timeout")).rows[0].statement_timeout).toBe("15s");
  });
});

it("refuses to turn the owner into the app's role", () => {
  expect(setUp(TEST_DATABASE_URL).status).toBe(1);
});
