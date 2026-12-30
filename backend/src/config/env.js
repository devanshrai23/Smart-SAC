import { z } from "zod";

// Every setting the server reads, validated once at startup so a missing secret fails loudly
// instead of surfacing later as a confusing 500.
const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(8000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  ACCESS_TOKEN_SECRET: z.string().min(1, "ACCESS_TOKEN_SECRET is required"),
  ACCESS_TOKEN_EXPIRY: z.string().default("15m"),
  REFRESH_TOKEN_SECRET: z.string().min(1, "REFRESH_TOKEN_SECRET is required"),
  REFRESH_TOKEN_EXPIRY: z.string().default("10d"),

  // Cookie policy. Defaults suit a frontend on another site in production (Secure, SameSite=None) and
  // plain http://localhost in development. A same-origin deployment behind one proxy can use lax.
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).optional(),

  ADMIN_EMAILS: z.string().default(""),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  EMAIL_USER: z.string().optional(),
  EMAIL_PASS: z.string().optional(),
  SPORTS_HEAD_EMAIL: z.string().optional(),

  // Optional: "Continue with Google" for students (README, Google sign-in)
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // The SAC's local time zone: room slots, opening hours and busy-time charts use it
  APP_TIMEZONE: z.string().default("Asia/Kolkata"),

  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
  SENTRY_DSN: z.string().optional(),
});

const MIN_SECRET_LENGTH = 32;
// Values from this repository's examples, demo stack and tests: anyone can sign tokens with them
const PUBLISHED_SECRET = /change.?me|local-demo|^test-/i;

const parsed = schema
  .superRefine((cfg, ctx) => {
    // Short or published secrets make tokens forgeable: refuse them in production, warn about short ones elsewhere
    if (cfg.NODE_ENV !== "production") return;
    for (const key of ["ACCESS_TOKEN_SECRET", "REFRESH_TOKEN_SECRET"]) {
      if (cfg[key].length < MIN_SECRET_LENGTH) {
        ctx.addIssue({ code: "custom", path: [key], message: `must be at least ${MIN_SECRET_LENGTH} characters in production` });
      }
      if (PUBLISHED_SECRET.test(cfg[key])) {
        ctx.addIssue({ code: "custom", path: [key], message: "is an example value. Generate one with: openssl rand -hex 32" });
      }
    }
    if (cfg.ACCESS_TOKEN_SECRET === cfg.REFRESH_TOKEN_SECRET) {
      ctx.addIssue({ code: "custom", path: ["REFRESH_TOKEN_SECRET"], message: "must differ from ACCESS_TOKEN_SECRET" });
    }
  })
  .safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  // The logger depends on this module, so report with console and stop
  console.error(`Invalid environment configuration:\n${problems}\nSee backend/.env.example.`);
  if (process.env.NODE_ENV === "test") throw new Error("Invalid test environment");
  process.exit(1);
}

if (parsed.data.NODE_ENV === "development") {
  for (const key of ["ACCESS_TOKEN_SECRET", "REFRESH_TOKEN_SECRET"]) {
    if (parsed.data[key].length < MIN_SECRET_LENGTH) {
      console.warn(`Warning: ${key} is shorter than ${MIN_SECRET_LENGTH} characters. Generate one with: openssl rand -hex 32`);
    }
  }
}

export const env = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean),
  isProduction: parsed.data.NODE_ENV === "production",
  isTest: parsed.data.NODE_ENV === "test",
};
