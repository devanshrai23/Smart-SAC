import { randomUUID } from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { GOOGLE_TIMEOUT_MS } from "../config/policy.js";
import { logger } from "../lib/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { generateGoogleToken, verifyGoogleToken } from "../utils/auth.js";

// Google's server flow: https://developers.google.com/identity/openid-connect/openid-connect
// The browser goes to Google and comes back to the web app with a code; only this server can swap the code.
const SIGN_IN_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

/**
 * Where to send the browser, and the token that remembers what must come back. `origin` is the web app's
 * address. `userId` is the student who typed their password to connect Google; leave it out to sign in.
 */
export const startGoogle = (origin, userId) => {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new ApiError(503, "Google sign-in isn't set up on this server. Use your college email and password.");
  }
  const state = randomUUID();
  const nonce = randomUUID();
  const redirectUri = `${origin}/google-callback`;
  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email",
    state,
    nonce,
    // On a shared computer, never pick the last person's Google account without asking
    prompt: "select_account",
  });
  return { url: `${SIGN_IN_URL}?${query}`, token: generateGoogleToken({ state, nonce, redirectUri, userId }) };
};

/** Swap the code for Google's ID token. Null when Google says no or can't be reached. */
const askGoogle = async (code, redirectUri) => {
  try {
    const res = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
    });
    const body = await res.json();
    if (res.ok) return body.id_token;
    // Such as "invalid_client" for a wrong secret
    logger.warn({ status: res.status, reason: body.error }, "Google refused a sign-in code");
  } catch (error) {
    logger.warn({ reason: error?.name }, "Google sign-in failed");
  }
  return null;
};

/**
 * Google's id for the account that signed in. The answer must match the token from startGoogle, which this
 * browser kept in a cookie, for the same `userId`. The id is Google's `sub`: an email can change hands.
 */
export const finishGoogle = async (token, { code, state }, userId) => {
  let expected;
  try {
    expected = verifyGoogleToken(token);
  } catch {
    expected = null;
  }
  if (!expected || expected.state !== state || expected.userId !== userId) {
    throw new ApiError(400, "That Google sign-in took too long or was already used. Try again.");
  }
  // Not checked for a signature: it comes straight from Google over HTTPS, which Google's guide accepts
  const claims = jwt.decode((await askGoogle(code, expected.redirectUri)) ?? "");
  const valid =
    claims?.sub &&
    ISSUERS.includes(claims.iss) &&
    claims.aud === env.GOOGLE_CLIENT_ID &&
    claims.exp * 1000 > Date.now() &&
    claims.nonce === expected.nonce;
  if (!valid) throw new ApiError(400, "Google didn't confirm the sign-in. Try again.");
  return claims.sub;
};
