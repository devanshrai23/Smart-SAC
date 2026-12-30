import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { loggedPath, logger } from "./lib/logger.js";
import { prisma } from "./db/index.js";
import { buildOpenApiDocument } from "./lib/openapi.js";
import { ApiError } from "./utils/ApiError.js";
import { errorHandler, notFoundHandler } from "./middlewares/error.middleware.js";
import { requireTrustedOrigin } from "./middlewares/origin.middleware.js";
import userRouter from "./routes/user.routes.js";
import adminRouter from "./routes/admin.routes.js";
import eventsRouter from "./routes/events.routes.js";

/** Added to each request's log line: who made it, from where when it was refused, and what staff changed */
const whoAndWhat = (req, res) => {
  if (!res.headersSent) return {};
  const changedByStaff = req.account?.kind === "admin" && req.method !== "GET" && res.statusCode < 400;
  return {
    account: req.account && `${req.account.kind} ${req.account.id}`,
    ip: [401, 403, 429].includes(res.statusCode) ? req.ip : undefined,
    ids: changedByStaff ? Object.fromEntries(Object.entries({ ...req.body, ...req.params }).filter(([key]) => /id$/i.test(key))) : undefined,
  };
};

/** Refuses text with a null character while the JSON is parsed */
const withoutNull = (key, value) => {
  if (typeof value === "string" && value.includes("\0")) throw new SyntaxError("null character");
  return value;
};

const app = express();

app.disable("x-powered-by");
// Behind nginx (docker-compose) the client IP comes from X-Forwarded-For; the rate limiter needs it
if (env.TRUST_PROXY) app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    // The events stream stays open for hours and the health check runs every few seconds
    autoLogging: { ignore: (req) => req.url === "/api/v1/events" || req.url === "/api/health" },
    customProps: whoAndWhat,
    customLogLevel: (req, res, err) => (err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info"),
    serializers: {
      req: (req) => ({ method: req.method, path: loggedPath(req.url) }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  })
);

// API documentation, generated from the same Zod schemas that validate requests. Development only: in
// production it would hand a stranger the list of staff routes. Before the headers, which block its scripts.
const openApiDocument = buildOpenApiDocument();
if (!env.isProduction) {
  app.get("/api/openapi.json", (req, res) => res.json(openApiDocument));
  app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: "Smart SAC API" }));
}

app.use((req, res, next) => {
  res.set({
    // Answers are data: nothing in them may run, load or be framed, and no browser or proxy may keep a copy
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    ...(env.isProduction && { "Strict-Transport-Security": "max-age=31536000" }),
  });
  // PostgreSQL text can't hold a null character
  if (/%00/.test(req.url)) throw new ApiError(400, "The address has a character that isn't allowed.");
  next();
});
app.use(cors({ origin: env.corsOrigins, credentials: true }));
// JSON bodies only: an HTML form on another site can post url-encoded bodies without a CORS preflight.
// The largest valid body (200 notification ids) is about 13 kB.
app.use(express.json({ limit: "32kb", reviver: withoutNull }));
app.use(cookieParser());
app.use("/api", requireTrustedOrigin);

app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", database: "ok", uptimeSeconds: Math.round(process.uptime()) });
  } catch {
    res.status(503).json({ status: "degraded", database: "unreachable" });
  }
});

app.use("/api/v1/users", userRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1", eventsRouter);

app.use("/api", notFoundHandler);
app.use(errorHandler);

export { app, openApiDocument };
