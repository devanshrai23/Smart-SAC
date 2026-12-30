import { createHmac, timingSafeEqual } from "crypto";
import { env } from "../config/env.js";
import { prisma } from "../db/index.js";
import { generateOtp } from "../utils/auth.js";
import { CODE_RESEND_SECONDS, DAY, MAX_CODE_ATTEMPTS, MAX_CODES_PER_DAY, MINUTE } from "../config/policy.js";

// Emailed 6-digit codes, for students (`user`) and staff (`admin`); both tables use the same field names

const CODE_FIELDS = {
  verification: { token: "emailVerificationToken", expires: "emailVerificationExpires", attempts: "emailVerificationAttempts", ttl: DAY },
  reset: { token: "passwordResetToken", expires: "passwordResetExpires", attempts: "passwordResetAttempts", ttl: 10 * MINUTE },
};

// Keyed, because a plain hash of 900,000 possible codes is reversed in a second by anyone who can read the table
const hashCode = (kind, email, code) => createHmac("sha256", env.REFRESH_TOKEN_SECRET).update(`email-code ${kind} ${email} ${code}`).digest("hex");

const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Check an emailed code. Each check uses up one of MAX_CODE_ATTEMPTS *before* comparing, so guesses
 * sent all at once from many addresses still get only that many tries at a 6-digit code; after that
 * the person asks for a new one. Returns the account's id when the code matches.
 */
export const checkCode = async (kind, email, token, model = "user") => {
  const f = CODE_FIELDS[kind];
  const { count } = await prisma[model].updateMany({
    where: { email, [f.token]: { not: null }, [f.expires]: { gt: new Date() }, [f.attempts]: { lt: MAX_CODE_ATTEMPTS } },
    data: { [f.attempts]: { increment: 1 } },
  });
  if (count === 0) return null;
  const account = await prisma[model].findUnique({ where: { email }, select: { id: true, [f.token]: true } });
  return account?.[f.token] && sameHash(account[f.token], hashCode(kind, email, token)) ? account.id : null;
};

/** A fresh code to email, and the account fields that make it the current one */
export const newCode = (kind, email) => {
  const f = CODE_FIELDS[kind];
  const code = generateOtp();
  return { code, fields: { [f.token]: hashCode(kind, email, code), [f.expires]: new Date(Date.now() + f.ttl), [f.attempts]: 0 } };
};

/**
 * Count one more code to this inbox; false once it got MAX_CODES_PER_DAY in a day. Each code brings new
 * guesses, so this is what limits guessing. Kept by email, not on the account: signing up again replaces
 * a pending account, and would start its count over.
 */
export const countCode = async (email, db = prisma) => {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - DAY);
  const counted = await db.$executeRaw`
    INSERT INTO "EmailCodeCount" AS c (email, sent, since) VALUES (${email}, 1, ${now})
    ON CONFLICT (email) DO UPDATE SET
      sent = CASE WHEN c.since <= ${dayAgo} THEN 1 ELSE c.sent + 1 END,
      since = CASE WHEN c.since <= ${dayAgo} THEN ${now} ELSE c.since END
    WHERE c.since <= ${dayAgo} OR c.sent < ${MAX_CODES_PER_DAY}`;
  return counted === 1;
};

const DAILY_LIMIT = new Error("daily code limit");

/** A fresh code for `account`, or null when one went out in the last CODE_RESEND_SECONDS or today's are used up */
export const issueCode = async (account, kind, model = "user") => {
  const f = CODE_FIELDS[kind];
  const { code, fields } = newCode(kind, account.email);
  const lastSentBefore = new Date(Date.now() - CODE_RESEND_SECONDS * 1000 + f.ttl);
  try {
    return await prisma.$transaction(async (tx) => {
      // The wait is part of the update, so of many requests at once only one gets a code
      const { count } = await tx[model].updateMany({
        where: { id: account.id, OR: [{ [f.expires]: null }, { [f.expires]: { lte: lastSentBefore } }] },
        data: fields,
      });
      if (count === 0) return null;
      // Undoes the update, so the last code that was sent keeps working
      if (!(await countCode(account.email, tx))) throw DAILY_LIMIT;
      return code;
    });
  } catch (error) {
    if (error === DAILY_LIMIT) return null;
    throw error;
  }
};
