import { createHash } from "crypto";
import { isIPv6 } from "net";
import { ApiError } from "../utils/ApiError.js";
import { env } from "../config/env.js";
import { MINUTE, READS_PER_MINUTE, WRITES_PER_MINUTE } from "../config/policy.js";

// Minimal in-memory fixed-window limiter. `keyBy(req)` names who is being counted.
// Good enough for a single backend instance; use a shared store (e.g. Redis) if you scale out.
export const rateLimit = ({ windowMs, max, keyBy }) => {
  const hits = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs).unref();

  return (req, res, next) => {
    // Hashed, so a visitor can't fill the memory with long made-up emails
    const key = createHash("sha256").update(keyBy(req)).digest("base64");
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const seconds = Math.ceil((entry.resetAt - now) / 1000);
      res.set("Retry-After", seconds);
      const minutes = Math.ceil(seconds / 60);
      return next(new ApiError(429, `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`));
    }
    next();
  };
};

/** The caller's address. One IPv6 connection owns a whole /64, so that network counts as one address. */
const addressOf = (req) => {
  const ip = String(req.ip);
  return isIPv6(ip) && !ip.startsWith("::ffff:") ? ip.split("::")[0].split(":").slice(0, 4).join(":") : ip;
};

/** The account being tried, written the way validation will read it */
const typedEmail = (req) => String(req.body?.email ?? "").trim().toLowerCase();

/** Room for a campus behind one address, but not for a machine that keeps trying */
export const createAddressLimiter = () => rateLimit({ windowMs: 15 * MINUTE, max: 300, keyBy: (req) => `${req.routeId} ${addressOf(req)}` });

/**
 * Login / code / password-reset limits. Counted per address *and* email, because campus Wi-Fi puts
 * many students behind one address. A looser cap per address stops one machine trying many accounts,
 * and one per email stops many machines trying one account (too high for one machine to lock someone out).
 * req.routeId, not the path: /Login and /login/ reach the same route.
 */
export const createAuthLimiters = () => [
  createAddressLimiter(),
  rateLimit({ windowMs: 15 * MINUTE, max: 10, keyBy: (req) => `${req.routeId} ${addressOf(req)} ${typedEmail(req)}` }),
  rateLimit({ windowMs: 15 * MINUTE, max: 100, keyBy: (req) => `${req.routeId} ${typedEmail(req)}` }),
];

/** Counts per signed-in account, so classmates on one campus address don't share a count. The route must run auth first. */
export const accountLimiter = ({ windowMs, max }) => rateLimit({ windowMs, max, keyBy: (req) => `${req.account.kind} ${req.account.id}` });

const readLimiter = accountLimiter({ windowMs: MINUTE, max: READS_PER_MINUTE });
const writeLimiter = accountLimiter({ windowMs: MINUTE, max: WRITES_PER_MINUTE });
/** Every signed-in route gets this one (lib/route.js), on top of its own `limiter` */
export const defaultLimiter = (method) => (method === "get" ? readLimiter : writeLimiter);

// Tests sign in many times from one address; limiting them would only test the limiter
const unlimited = (req, res, next) => next();
export const authLimiter = env.isTest ? unlimited : createAuthLimiters();
/** For sign-in routes with no email to count, such as Google's */
export const addressLimiter = env.isTest ? unlimited : createAddressLimiter();
