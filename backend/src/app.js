import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import swaggerUi from "swagger-ui-express";
import { env } from "./config/env.js";
import { loggedPath, logger } from "./lib/logger.js";
import { prisma } from "./db/index.js";
import { buildOpenApiDocument } from "./lib/openapi.js";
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
app.use(cors({ origin: env.corsOrigins, credentials: true }));
// JSON bodies only: an HTML form on another site can post url-encoded bodies without a CORS preflight.
// The largest valid body (200 notification ids) is about 13 kB.
app.use(express.json({ limit: "32kb" }));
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

// API documentation, generated from the same Zod schemas that validate requests
const openApiDocument = buildOpenApiDocument();
app.get("/api/openapi.json", (req, res) => res.json(openApiDocument));
app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: "Smart SAC API" }));

app.use("/api", notFoundHandler);
app.use(errorHandler);

export { app, openApiDocument };
