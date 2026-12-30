// Gives the running app its own database role, which can read and change rows but not drop or alter tables,
// see the migrations or create roles. docker-entrypoint.sh runs this after the migrations:
// MIGRATION_DATABASE_URL is the owner's, DATABASE_URL is the app's.
import pg from "pg";

const app = new URL(process.env.DATABASE_URL);
const owner = new pg.Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
if (app.username === new URL(process.env.MIGRATION_DATABASE_URL).username) {
  throw new Error("DATABASE_URL must name another role than MIGRATION_DATABASE_URL");
}

const role = owner.escapeIdentifier(decodeURIComponent(app.username));
const password = owner.escapeLiteral(decodeURIComponent(app.password));

await owner.connect();
try {
  const { rowCount } = await owner.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [decodeURIComponent(app.username)]);
  await owner.query(`
    BEGIN;
    ${rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${password};
    -- A query this slow is stuck or an attack; without a limit it holds a connection for good
    ALTER ROLE ${role} SET statement_timeout = '15s';
    REVOKE CREATE ON SCHEMA public FROM PUBLIC;
    GRANT USAGE ON SCHEMA public TO ${role};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role};
    GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ${role};
    REVOKE ALL ON "_prisma_migrations" FROM ${role};
    COMMIT;`);
} finally {
  await owner.end();
}
