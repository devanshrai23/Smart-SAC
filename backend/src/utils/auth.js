import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { randomInt, randomUUID } from "crypto";
import { env } from "../config/env.js";
import { GOOGLE_SIGN_IN_MINUTES, GOOGLE_SIGN_UP_MINUTES, PASSWORD_HASH_COST } from "../config/policy.js";

export const ROLES = { USER: "user", ADMIN: "admin" };

export const hashPassword = async (password) => {
  return await bcrypt.hash(password, PASSWORD_HASH_COST);
};

/** Hashed before the cost was raised; sign-in replaces it while it has the password */
export const isOldHash = (hashedPassword) => bcrypt.getRounds(hashedPassword) < PASSWORD_HASH_COST;

// Compared when there's no account, so a wrong guess takes as long as it does for a real one
const NO_PASSWORD = await hashPassword(randomUUID());

export const isPasswordCorrect = async (password, hashedPassword) => {
  const hash = hashedPassword || NO_PASSWORD;
  const matches = await bcrypt.compare(password, hash);
  // An old hash is quicker to check. Repeat the work up to today's cost, so the time doesn't show the account exists.
  const cost = bcrypt.getRounds(hash);
  for (let done = 2 ** cost; done < 2 ** PASSWORD_HASH_COST; done += 2 ** cost) await bcrypt.hash(password, cost);
  return matches && Boolean(hashedPassword);
};

// Cryptographically secure 6-digit code for email verification / password reset
export const generateOtp = () => randomInt(100000, 1000000).toString();

// Cookies must be `secure` with SameSite=None in production (cross-site frontend),
// but browsers drop secure cookies over plain http://localhost during development.
export const cookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE ? env.COOKIE_SECURE === "true" : env.isProduction,
  sameSite: env.COOKIE_SAMESITE ?? (env.isProduction ? "none" : "lax"),
  path: "/",
};

// Named on both sides of each check, so only tokens this API made for that exact use are accepted
const ALGORITHM = "HS256";
const ISSUER = "smart-sac";
const ACCESS = "smart-sac-access";
const REFRESH = "smart-sac-refresh";
const GOOGLE = "smart-sac-google";
const GOOGLE_SIGN_UP = "smart-sac-google-sign-up";

// `role` is embedded in both tokens so a user token can never pass the admin middleware (and vice versa).
// `sid` names the Session row; both tokens stop working when it's deleted.
export const generateAccessToken = (account, role, sessionId) => {
  return jwt.sign(
    {
      _id: account.id,
      email: account.email,
      username: account.username,
      fullname: account.fullname,
      role,
      sid: sessionId,
    },
    env.ACCESS_TOKEN_SECRET,
    { expiresIn: env.ACCESS_TOKEN_EXPIRY, algorithm: ALGORITHM, issuer: ISSUER, audience: ACCESS }
  );
};

export const verifyAccessToken = (token) =>
  jwt.verify(token, env.ACCESS_TOKEN_SECRET, { algorithms: [ALGORITHM], issuer: ISSUER, audience: ACCESS });

// `jti` makes every refresh token unique, even two issued in the same second
export const generateRefreshToken = (account, role, sessionId) => {
  return jwt.sign({ _id: account.id, role, sid: sessionId, jti: randomUUID() }, env.REFRESH_TOKEN_SECRET, {
    expiresIn: env.REFRESH_TOKEN_EXPIRY,
    algorithm: ALGORITHM,
    issuer: ISSUER,
    audience: REFRESH,
  });
};

export const verifyRefreshToken = (token) =>
  jwt.verify(token, env.REFRESH_TOKEN_SECRET, { algorithms: [ALGORITHM], issuer: ISSUER, audience: REFRESH });

/** What must come back from Google, and for whom. The browser keeps it while the person is there. */
export const generateGoogleToken = (expected) =>
  jwt.sign(expected, env.ACCESS_TOKEN_SECRET, { expiresIn: `${GOOGLE_SIGN_IN_MINUTES}m`, algorithm: ALGORITHM, issuer: ISSUER, audience: GOOGLE });

export const verifyGoogleToken = (token) =>
  jwt.verify(token, env.ACCESS_TOKEN_SECRET, { algorithms: [ALGORITHM], issuer: ISSUER, audience: GOOGLE });

/** The Google account that just signed in here and has no Smart SAC account yet. The browser keeps it for the sign-up. */
export const generateGoogleSignUpToken = (googleId) =>
  jwt.sign({ googleId }, env.ACCESS_TOKEN_SECRET, { expiresIn: `${GOOGLE_SIGN_UP_MINUTES}m`, algorithm: ALGORITHM, issuer: ISSUER, audience: GOOGLE_SIGN_UP });

export const verifyGoogleSignUpToken = (token) =>
  jwt.verify(token, env.ACCESS_TOKEN_SECRET, { algorithms: [ALGORITHM], issuer: ISSUER, audience: GOOGLE_SIGN_UP }).googleId;

/** Staff accounts work only while their email is in ADMIN_EMAILS; removing it takes away access */
export const isStaffEmail = (email) =>
  env.ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(String(email).toLowerCase());

/** Roll numbers are stored upper-case so "iit2023042" and "IIT2023042" are the same student */
export const normalizeRollNo = (rollNo) => rollNo.trim().toUpperCase();
