import { ApiError } from "../utils/ApiError.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { env } from "../config/env.js";
import { EXPORT_MAX_ROWS, GOOGLE_SIGN_IN_MINUTES, GOOGLE_SIGN_UP_MINUTES, MINUTE } from "../config/policy.js";
import { prisma } from "../db/index.js";
import { publish } from "../lib/events.js";
import { deliverAccountExists, deliverCode } from "../utils/mail.js";
import { inBackground } from "../lib/background.js";
import { USER_PUBLIC_FIELDS } from "../middlewares/auth.middleware.js";
import {
  cookieOptions,
  generateGoogleSignUpToken,
  hashPassword,
  isOldHash,
  isPasswordCorrect,
  normalizeRollNo,
  ROLES,
  verifyGoogleSignUpToken,
} from "../utils/auth.js";
import { endSession, endSessionsFor, rotateSession, startSession } from "../services/session.service.js";
import { getStanding } from "../services/standing.service.js";
import { listEquipmentForStudent } from "../services/equipment.service.js";
import { countOpenTicketsForUser } from "../services/tickets.service.js";
import { listUpcomingBookingsForUser } from "../services/rooms.service.js";
import { checkCode, countCode, issueCode, newCode } from "../services/codes.service.js";
import { finishGoogle, startGoogle } from "../services/google.service.js";
import { notify } from "../services/notifications.service.js";
import { rollNoFromEmail } from "../validation/common.js";

const publicUser = (id) => prisma.user.findUnique({ where: { id }, select: USER_PUBLIC_FIELDS });

/** Messages the receiver hasn't opened yet */
const unreadMessageWhere = (userId) => ({ receiverId: userId, status: { in: ["sent", "received"] } });

// ---------------------------------------------------------------- account

export const registerUser = (req, res) => signUp(req, res, { password: req.body.password });

/** Sign up with a password, or with the Google account `googleId` */
const signUp = async (req, res, { password, googleId }) => {
  const { fullname, email, username, phone_number } = req.body;
  const rollNo = rollNoFromEmail(email);

  // A sign-up that hasn't been confirmed holds nothing: a newer sign-up with the same email, username,
  // phone number or roll number replaces it, so nobody can block a classmate by signing up as them.
  const clashes = await prisma.user.findMany({
    where: { OR: [{ username }, { email }, { phone_number }, { roll_no: rollNo }, ...(googleId ? [{ googleId }] : [])] },
    select: { id: true, isVerified: true, username: true, email: true, phone_number: true, fullname: true, googleId: true },
  });
  const verified = clashes.filter((u) => u.isVerified);
  if (googleId && verified.some((u) => u.googleId === googleId)) throw new ApiError(409, GOOGLE_TAKEN);
  // The person has to pick another one of these. Checked the same way whether or not the email has an
  // account, so the answer can't be used to find out.
  const taken = verified.some((u) => u.username === username)
    ? ["username", "username"]
    : verified.some((u) => u.phone_number === phone_number)
      ? ["phone_number", "phone number"]
      : verified.some((u) => u.email !== email)
        ? ["roll_no", "roll number"]
        : null;
  if (taken) {
    const [path, label] = taken;
    throw new ApiError(409, `An account with that ${label} already exists.`, [{ path, message: `That ${label} is already registered.` }]);
  }

  if (!(await countCode(email))) {
    throw new ApiError(429, "This email got too many codes today. Use the newest one, or try again tomorrow.");
  }
  const { code, fields: codeFields } = newCode("verification", email);
  const credentials = googleId ? { googleId } : { password: await hashPassword(password) };
  const answer = (delivered) =>
    res
      .status(201)
      .json(
        new ApiResponse(
          201,
          { emailDelivered: delivered },
          delivered ? "Check your email to finish signing up." : "Email isn't set up on this server. Look in the backend log."
        )
      );
  const mailFailed = new ApiError(502, "We couldn't send the email. Try again in a few minutes.");

  // Only the inbox learns that it already has an account
  const [owner] = verified;
  if (owner) {
    const delivered = await deliverAccountExists({ to: email, name: owner.fullname }).catch(() => {
      throw mailFailed;
    });
    return answer(delivered);
  }

  const user = await prisma.$transaction(async (tx) => {
    await tx.user.deleteMany({ where: { id: { in: clashes.map((u) => u.id) }, isVerified: false } });
    return tx.user.create({
      data: {
        fullname,
        email,
        username,
        roll_no: rollNo,
        phone_number,
        ...credentials,
        ...codeFields,
        isVerified: false,
      },
      select: USER_PUBLIC_FIELDS,
    });
  });

  let delivered;
  try {
    delivered = await deliverCode({ purpose: "verification", to: user.email, name: user.fullname, code, expiresIn: "24 hours" });
  } catch {
    // In production an account nobody can verify is useless; undo it so the person can retry
    await prisma.user.delete({ where: { id: user.id } });
    throw mailFailed;
  }
  return answer(delivered);
};

const CONFIRMED = { isVerified: true, emailVerificationToken: null, emailVerificationExpires: null, emailVerificationAttempts: 0 };

/**
 * Anyone can sign up with someone else's email. The code proves who reads the inbox and the password proves
 * it's the person who signed up, so the inbox's owner can't confirm an account whose password a stranger chose.
 */
export const verifyEmail = async (req, res) => {
  const { email, token, password } = req.body;
  const userId = await checkCode("verification", email, token);
  const pending = userId && (await prisma.user.findUnique({ where: { id: userId }, select: { password: true } }));
  if (!(await isPasswordCorrect(password, pending?.password))) {
    throw new ApiError(400, "That code or password is wrong, or the code has expired. Ask for a new code, or sign up again.");
  }

  await prisma.user.update({ where: { id: userId }, data: CONFIRMED });
  return res.status(200).json(new ApiResponse(200, await publicUser(userId), "Email confirmed. You can sign in now."));
};

export const resendVerificationEmail = async (req, res) => {
  const { email } = req.body;
  // Same answer in the same time whether or not the account exists, so emails can't be probed
  inBackground("verification code", async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.isVerified) return;
    const code = await issueCode(user, "verification");
    if (code) await deliverCode({ purpose: "verification", to: user.email, name: user.fullname, code, expiresIn: "24 hours" });
  });
  return res.status(200).json(new ApiResponse(200, {}, "If that account exists and isn't confirmed yet, a new code is on its way."));
};

export const loginUser = async (req, res) => {
  const { email: identifier, password } = req.body;
  const user = await prisma.user.findFirst({ where: { OR: [{ username: identifier }, { email: identifier }] } });

  // One message for unknown account and wrong password so accounts can't be probed
  if (!(await isPasswordCorrect(password, user?.password))) {
    // Not what was typed: people type passwords into the wrong field
    req.log.warn({ account: user ? `user ${user.id}` : null, ip: req.ip }, "sign-in failed");
    throw new ApiError(401, "That email or username and password don't match.");
  }
  if (!user.isVerified) {
    throw new ApiError(403, "Confirm your email before signing in. We can send a new code.", [
      { code: "EMAIL_NOT_VERIFIED", email: user.email },
    ]);
  }

  if (isOldHash(user.password)) {
    // Only if it's still the same one: a password change may have come first
    await prisma.user.updateMany({ where: { id: user.id, password: user.password }, data: { password: await hashPassword(password) } });
  }
  return signIn(res, user);
};

const signIn = async (res, user) => {
  const { accessToken, refreshToken } = await startSession(user, ROLES.USER);
  return res
    .status(200)
    .cookie("accessToken", accessToken, cookieOptions)
    .cookie("refreshToken", refreshToken, cookieOptions)
    .json(new ApiResponse(200, { user: await publicUser(user.id) }, "Signed in"));
};

const GOOGLE_COOKIE = "googleSignIn";
const GOOGLE_SIGN_UP_COOKIE = "googleSignUp";
const GOOGLE_TAKEN = "That Google account is already connected to another Smart SAC account.";

const sendToGoogle = (req, res, userId) => {
  // Browsers name the web app's address in each POST, and requireTrustedOrigin checked it
  const { url, token } = startGoogle(req.get("origin") ?? env.corsOrigins[0], userId);
  return res
    .status(200)
    .cookie(GOOGLE_COOKIE, token, { ...cookieOptions, maxAge: GOOGLE_SIGN_IN_MINUTES * MINUTE })
    .json(new ApiResponse(200, { url }, "Continue at Google."));
};

export const startGoogleLogin = (req, res) => sendToGoogle(req, res);

/** Only for a Google account that belongs to a confirmed student. Any other one can sign up: Google doesn't know who studies here. */
export const loginWithGoogle = async (req, res) => {
  const googleId = await finishGoogle(req.cookies?.[GOOGLE_COOKIE], req.body);
  res.clearCookie(GOOGLE_COOKIE, cookieOptions);
  const user = await prisma.user.findUnique({ where: { googleId, isVerified: true } });
  if (!user) {
    res.cookie(GOOGLE_SIGN_UP_COOKIE, generateGoogleSignUpToken(googleId), { ...cookieOptions, maxAge: GOOGLE_SIGN_UP_MINUTES * MINUTE });
    throw new ApiError(404, "This Google account has no Smart SAC account yet.", [{ code: "GOOGLE_NOT_CONNECTED" }]);
  }
  return signIn(res, user);
};

/** The Google account that signed in in this browser and is now signing up */
const googleIdToSignUp = (req) => {
  try {
    return verifyGoogleSignUpToken(req.cookies?.[GOOGLE_SIGN_UP_COOKIE]);
  } catch {
    throw new ApiError(400, "This sign-up took too long. Choose Continue with Google again.");
  }
};

export const registerWithGoogle = (req, res) => signUp(req, res, { googleId: googleIdToSignUp(req) });

/** The code proves who reads the inbox, and the cookie that it's the person who signed up, like the password in verifyEmail */
export const verifyGoogleSignUp = async (req, res) => {
  const googleId = googleIdToSignUp(req);
  const userId = await checkCode("verification", req.body.email, req.body.token);
  const { count } = userId ? await prisma.user.updateMany({ where: { id: userId, googleId, isVerified: false }, data: CONFIRMED }) : { count: 0 };
  if (count === 0) throw new ApiError(400, "That code is wrong or has expired. Ask for a new one.");
  res.clearCookie(GOOGLE_SIGN_UP_COOKIE, cookieOptions);
  return signIn(res, await prisma.user.findUnique({ where: { id: userId } }));
};

/** Needs the password, so a borrowed session can't add its own way back in */
export const startGoogleConnect = async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true } });
  if (!(await isPasswordCorrect(req.body.password, user.password))) {
    throw new ApiError(400, "Your password is wrong.", [{ path: "password", message: "Your password is wrong." }]);
  }
  return sendToGoogle(req, res, req.user.id);
};

export const connectGoogle = async (req, res) => {
  const googleId = await finishGoogle(req.cookies?.[GOOGLE_COOKIE], req.body, req.user.id);
  res.clearCookie(GOOGLE_COOKIE, cookieOptions);
  try {
    await prisma.$transaction([
      // A sign-up that wasn't confirmed holds nothing
      prisma.user.deleteMany({ where: { googleId, isVerified: false } }),
      prisma.user.update({ where: { id: req.user.id }, data: { googleId } }),
    ]);
  } catch (error) {
    if (error.code !== "P2002") throw error;
    throw new ApiError(409, GOOGLE_TAKEN);
  }
  await notify(req.user.id, {
    type: "google_connected",
    title: "Google account connected",
    body: "A Google account can now sign in as you. If this wasn't you, disconnect it on your profile and change your password.",
    link: "/student/profile",
    email: true,
  });
  return res.status(200).json(new ApiResponse(200, {}, "Google account connected"));
};

export const disconnectGoogle = async (req, res) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { googleId: null } });
  return res.status(200).json(new ApiResponse(200, {}, "Google account disconnected"));
};

export const logoutUser = async (req, res) => {
  await endSession(req.sessionId);
  return res
    .status(200)
    .clearCookie("accessToken", cookieOptions)
    .clearCookie("refreshToken", cookieOptions)
    .json(new ApiResponse(200, {}, "Signed out"));
};

export const refreshAccessToken = async (req, res) => {
  const incoming = req.cookies?.refreshToken || req.body?.refreshToken;
  if (!incoming) throw new ApiError(401, "Sign in again.");

  const { tokens } = await rotateSession(incoming, ROLES.USER);
  const { accessToken, refreshToken } = tokens;
  return res
    .status(200)
    .cookie("accessToken", accessToken, cookieOptions)
    .cookie("refreshToken", refreshToken, cookieOptions)
    .json(new ApiResponse(200, {}, "Session refreshed"));
};

export const changeCurrentPassword = async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await isPasswordCorrect(oldPassword, user.password))) {
    throw new ApiError(400, "Your current password is wrong.", [{ path: "oldPassword", message: "Your current password is wrong." }]);
  }
  if (oldPassword === newPassword) {
    throw new ApiError(400, "Choose a password you haven't been using.", [{ path: "newPassword", message: "Choose a different password." }]);
  }

  await prisma.user.update({ where: { id: user.id }, data: { password: await hashPassword(newPassword) } });
  // Anyone signed in elsewhere with the old password is signed out; this device stays signed in
  await endSessionsFor({ userId: user.id }, { except: req.sessionId });
  return res.status(200).json(new ApiResponse(200, {}, "Password changed. You've been signed out on other devices."));
};

export const forgotPassword = async (req, res) => {
  const { email } = req.body;
  inBackground("password reset code", async () => {
    const user = await prisma.user.findUnique({ where: { email } });
    const code = user && (await issueCode(user, "reset"));
    if (code) await deliverCode({ purpose: "password reset", to: user.email, name: user.fullname, code, expiresIn: "10 minutes" });
  });
  return res.status(200).json(new ApiResponse(200, {}, "If that account exists, a reset code is on its way."));
};

// Checking the code here uses up an attempt too, so the check-then-reset flow takes two of them
export const verifyResetToken = async (req, res) => {
  const userId = await checkCode("reset", req.body.email, req.body.token);
  if (!userId) throw new ApiError(400, "That code is wrong or has expired. Ask for a new one.");
  return res.status(200).json(new ApiResponse(200, { verified: true }, "Code accepted"));
};

export const resetPassword = async (req, res) => {
  const { email, token, newPassword } = req.body;
  const userId = await checkCode("reset", email, token);
  if (!userId) throw new ApiError(400, "That code is wrong or has expired. Ask for a new one.");

  await prisma.user.update({
    where: { id: userId },
    data: {
      password: await hashPassword(newPassword),
      // Whoever knew the old password could have connected their own Google account
      googleId: null,
      passwordResetToken: null,
      passwordResetExpires: null,
      passwordResetAttempts: 0,
    },
  });
  await endSessionsFor({ userId });
  return res.status(200).json(new ApiResponse(200, {}, "Password reset. Sign in with your new password."));
};

/**
 * Delete the signed-in student's account. Messages, tickets, bookings, notifications and sessions go
 * with it (schema cascades); loans stay under the roll number, so a borrowing block can't be dodged.
 */
export const deleteAccount = async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { id: true, password: true, roll_no: true } });
  if (!(await isPasswordCorrect(req.body.password, user.password))) {
    throw new ApiError(400, "Your password is wrong.", [{ path: "password", message: "Your password is wrong." }]);
  }
  // The desk needs the phone number on the account to chase anything still out
  const out = await prisma.loan.count({ where: { roll_no: normalizeRollNo(user.roll_no), returnedAt: null } });
  if (out > 0) throw new ApiError(409, "Return what you have out first, then delete your account.");

  await prisma.user.delete({ where: { id: user.id } });
  // The sessions went with the account; this closes their live streams
  await endSessionsFor({ userId: user.id });
  // A hold or room booking it had is gone too
  publish("equipment.changed", {}, { everyone: true });
  publish("room.changed", {}, { everyone: true });
  return res
    .status(200)
    .clearCookie("accessToken", cookieOptions)
    .clearCookie("refreshToken", cookieOptions)
    .json(new ApiResponse(200, {}, "Account deleted"));
};

/** A copy of everything kept about the signed-in student. Passwords, codes and staff names stay out of it. */
export const exportMyData = async (req, res) => {
  const me = req.user.id;
  const latest = { orderBy: { createdAt: "desc" }, take: EXPORT_MAX_ROWS };
  const user = await prisma.user.findUnique({
    where: { id: me },
    select: {
      ...USER_PUBLIC_FIELDS,
      googleId: true,
      games: { select: { rating: true, game: { select: { name: true } } } },
      blocksMade: { select: { blocked: { select: { fullname: true } } } },
    },
  });
  const [loans, tickets, roomBookings, messages, notifications] = await Promise.all([
    prisma.loan.findMany({
      where: { roll_no: normalizeRollNo(user.roll_no) },
      orderBy: { issuedAt: "desc" },
      select: { issuedAt: true, dueAt: true, returnedAt: true, overrodeBlock: true, equipment: { select: { name: true } } },
    }),
    prisma.ticket.findMany({
      where: { senderId: me },
      ...latest,
      select: {
        kind: true, heading: true, content: true, status: true, requestedGame: true, requestedItem: true, createdAt: true, closedAt: true,
        equipment: { select: { name: true } },
        events: { where: { type: "comment" }, orderBy: { createdAt: "asc" }, select: { body: true, createdAt: true, authorUserId: true } },
      },
    }),
    prisma.roomBooking.findMany({
      where: { userId: me },
      orderBy: { startsAt: "desc" },
      select: { startsAt: true, endsAt: true, purpose: true, cancelledAt: true, room: { select: { name: true } } },
    }),
    prisma.message.findMany({
      where: { OR: [{ senderId: me }, { receiverId: me }] },
      ...latest,
      select: { content: true, createdAt: true, sender: { select: { fullname: true } }, receiver: { select: { fullname: true } } },
    }),
    prisma.notification.findMany({ where: { userId: me }, orderBy: { createdAt: "desc" }, select: { title: true, body: true, createdAt: true, readAt: true } }),
  ]);
  const { games, blocksMade, ...account } = user;
  const data = {
    exportedAt: new Date(),
    // False when there were more messages or tickets than EXPORT_MAX_ROWS and the oldest are left out
    complete: messages.length < EXPORT_MAX_ROWS && tickets.length < EXPORT_MAX_ROWS,
    account,
    games: games.map((g) => ({ game: g.game.name, rating: g.rating })),
    loans: loans.map(({ equipment, ...loan }) => ({ item: equipment?.name ?? null, ...loan })),
    roomBookings: roomBookings.map(({ room, ...booking }) => ({ room: room.name, ...booking })),
    tickets: tickets.map(({ equipment, events, ...ticket }) => ({
      ...ticket,
      item: equipment?.name ?? null,
      replies: events.map((e) => ({ from: e.authorUserId === me ? "you" : "SAC desk", text: e.body, sentAt: e.createdAt })),
    })),
    messages: messages.reverse().map((m) => ({ from: m.sender.fullname, to: m.receiver.fullname, content: m.content, sentAt: m.createdAt })),
    notifications,
    blockedStudents: blocksMade.map((b) => b.blocked.fullname),
  };
  return res.status(200).json(new ApiResponse(200, data, "Your data"));
};

/** The signed-in student, plus what they have out and their borrowing standing */
export const getCurrentUser = async (req, res) => {
  const now = new Date();
  const { googleId, password, ...userDetails } = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: { ...USER_PUBLIC_FIELDS, googleId: true, password: true, games: { include: { game: true } } },
  });
  const rollNo = normalizeRollNo(userDetails.roll_no);

  const [loans, standing, reservation, roomBookings] = await Promise.all([
    prisma.loan.findMany({
      where: { roll_no: rollNo, returnedAt: null },
      orderBy: { dueAt: "asc" },
      select: { id: true, issuedAt: true, dueAt: true, equipment: { select: { id: true, name: true } } },
    }),
    getStanding(rollNo, now),
    prisma.equipment.findFirst({
      where: { reservedById: req.user.id, reservedUntil: { gt: now }, status: "available" },
      select: { id: true, name: true, reservedUntil: true },
    }),
    listUpcomingBookingsForUser(req.user.id, now),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        userDetails,
        googleConnected: Boolean(googleId),
        hasPassword: Boolean(password),
        loans: loans.map((l) => ({ ...l, overdue: l.dueAt < now })),
        standing,
        reservation,
        roomBookings,
      },
      "Current user"
    )
  );
};

export const updateAccountDetails = async (req, res) => {
  const { games, ...fields } = req.body;
  const userId = req.user.id;

  if (fields.phone_number) {
    const taken = await prisma.user.findFirst({
      where: { phone_number: fields.phone_number, id: { not: userId } },
      select: { id: true },
    });
    if (taken) throw new ApiError(409, "That phone number is already registered.", [{ path: "phone_number", message: "Already registered to another account." }]);
  }

  if (games) {
    const known = await prisma.game.count({ where: { id: { in: games.map((g) => g.game) } } });
    if (known !== new Set(games.map((g) => g.game)).size) throw new ApiError(400, "One of those games doesn't exist any more.");
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (Object.keys(fields).length > 0) await tx.user.update({ where: { id: userId }, data: fields });
    if (games) {
      await tx.userGameRating.deleteMany({ where: { userId } });
      await tx.userGameRating.createMany({ data: games.map((g) => ({ userId, gameId: g.game, rating: g.rating })) });
    }
    return tx.user.findUnique({ where: { id: userId }, select: { ...USER_PUBLIC_FIELDS, games: { include: { game: true } } } });
  });

  return res.status(200).json(new ApiResponse(200, updated, "Profile saved"));
};

// ---------------------------------------------------------------- dashboard

export const dashboardDetails = async (req, res) => {
  const userId = req.user.id;
  const now = new Date();
  const [unreadMessages, openTickets, unreadNotifications, equipment, announcements, standing] = await Promise.all([
    prisma.message.count({ where: unreadMessageWhere(userId) }),
    countOpenTicketsForUser(userId),
    prisma.notification.count({ where: { userId, readAt: null } }),
    listEquipmentForStudent(req.user, now),
    prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 2 }),
    getStanding(normalizeRollNo(req.user.roll_no), now),
  ]);

  return res
    .status(200)
    .json(new ApiResponse(200, { unreadMessages, openTickets, unreadNotifications, equipment, announcements, standing }, "Dashboard"));
};

// ---------------------------------------------------------------- players and chat

/** One page of other students by name. Someone who blocked this student isn't listed. */
export const getAllPlayers = async (req, res) => {
  const { page, limit, q, game } = req.query;
  const me = req.user.id;
  const players = await prisma.user.findMany({
    where: {
      id: { not: me },
      isVerified: true,
      blocksMade: { none: { blockedId: me } },
      ...(q && { fullname: { contains: q, mode: "insensitive" } }),
      ...(game && { games: { some: { game: { name: game } } } }),
    },
    orderBy: [{ fullname: "asc" }, { id: "asc" }],
    skip: (page - 1) * limit,
    take: limit,
    select: {
      id: true,
      fullname: true,
      games: { include: { game: { select: { id: true, name: true } } } },
      blocksReceived: { where: { blockerId: me }, select: { blockerId: true } },
    },
  });
  return res.status(200).json(
    new ApiResponse(200, players.map(({ blocksReceived, ...player }) => ({ ...player, blockedByMe: blocksReceived.length > 0 })), "Players")
  );
};

export const getGames = async (req, res) => {
  const games = await prisma.game.findMany({ orderBy: { name: "asc" } });
  return res.status(200).json(new ApiResponse(200, games, "Games"));
};

export const sendMessage = async (req, res) => {
  const { receiverId, content } = req.body;
  const senderId = req.user.id;
  if (receiverId === senderId) throw new ApiError(400, "You can't message yourself.");

  const receiver = await prisma.user.findUnique({ where: { id: receiverId, isVerified: true }, select: { id: true } });
  if (!receiver) throw new ApiError(404, "That student doesn't exist.");

  const blocks = await prisma.studentBlock.findMany({
    where: { OR: [{ blockerId: senderId, blockedId: receiverId }, { blockerId: receiverId, blockedId: senderId }] },
  });
  if (blocks.some((b) => b.blockerId === senderId)) throw new ApiError(403, "You blocked this student. Unblock them in Chat to send a message.");
  if (blocks.length > 0) throw new ApiError(403, "You can't message this student.");

  const message = await prisma.message.create({ data: { senderId, receiverId, content, status: "sent" } });
  publish("message.new", { messageId: message.id, senderId, receiverId }, { users: [senderId, receiverId] });

  return res.status(201).json(
    new ApiResponse(201, { id: message.id, sender: senderId, content: message.content, createdAt: message.createdAt, status: message.status }, "Sent")
  );
};

export const blockStudent = async (req, res) => {
  const pair = { blockerId: req.user.id, blockedId: req.params.studentId };
  if (pair.blockerId === pair.blockedId) throw new ApiError(400, "You can't block yourself.");
  const student = await prisma.user.findUnique({ where: { id: pair.blockedId, isVerified: true }, select: { id: true } });
  if (!student) throw new ApiError(404, "That student doesn't exist.");
  await prisma.studentBlock.createMany({ data: [pair], skipDuplicates: true });
  return res.status(200).json(new ApiResponse(200, { blocked: true }, "Blocked"));
};

export const unblockStudent = async (req, res) => {
  await prisma.studentBlock.deleteMany({ where: { blockerId: req.user.id, blockedId: req.params.studentId } });
  return res.status(200).json(new ApiResponse(200, { blocked: false }, "Unblocked"));
};

export const getConversations = async (req, res) => {
  const userId = req.user.id;
  // Latest message per conversation partner, with how many of theirs this student hasn't read
  const rows = await prisma.$queryRaw`
    WITH ranked AS (
      SELECT
        m.*,
        CASE WHEN m."senderId" = ${userId} THEN m."receiverId" ELSE m."senderId" END AS "otherUserId",
        ROW_NUMBER() OVER (
          PARTITION BY CASE WHEN m."senderId" = ${userId} THEN m."receiverId" ELSE m."senderId" END
          ORDER BY m."createdAt" DESC
        ) AS rn
      FROM "Message" m
      WHERE m."senderId" = ${userId} OR m."receiverId" = ${userId}
    )
    SELECT
      r."otherUserId", r.content, r.status, r."senderId", r."createdAt",
      u.fullname AS "otherFullname",
      (SELECT count(*) FROM "Message" m2
        WHERE m2."receiverId" = ${userId} AND m2."senderId" = r."otherUserId"
          AND m2.status IN ('sent', 'received')) AS "unreadCount",
      EXISTS (SELECT 1 FROM "StudentBlock" b
        WHERE b."blockerId" = ${userId} AND b."blockedId" = r."otherUserId") AS "blockedByMe",
      (SELECT g.name FROM "UserGameRating" ugr JOIN "Game" g ON g.id = ugr."gameId"
        WHERE ugr."userId" = r."otherUserId" ORDER BY ugr.rating DESC, g.name ASC LIMIT 1) AS "topGame"
    FROM ranked r
    JOIN "User" u ON u.id = r."otherUserId"
    WHERE r.rn = 1
    ORDER BY r."createdAt" DESC
  `;

  const conversations = rows.map((r) => ({
    otherUser: { id: r.otherUserId, fullname: r.otherFullname, sport: r.topGame ?? null },
    lastMessage: r.content,
    lastMessageStatus: r.status,
    lastMessageSender: r.senderId,
    lastMessageCreatedAt: r.createdAt,
    unreadCount: Number(r.unreadCount),
    blockedByMe: r.blockedByMe,
  }));
  return res.status(200).json(new ApiResponse(200, conversations, "Conversations"));
};

/** Its own POST, because a GET can be sent by any link or image on another site */
export const markMessagesRead = async (req, res) => {
  const { otherUserId } = req.params;
  const userId = req.user.id;
  const { count } = await prisma.message.updateMany({
    where: { receiverId: userId, senderId: otherUserId, status: { in: ["sent", "received"] } },
    data: { status: "read" },
  });
  // Let the sender's tabs know their messages were read, and this student's other tabs update badges
  if (count > 0) publish("message.read", { readerId: userId, otherUserId }, { users: [userId, otherUserId] });
  return res.status(200).json(new ApiResponse(200, { marked: count }, "Marked read"));
};

/** One page of a conversation in time order: the latest `limit` messages, or the ones before `before` */
export const getMessages = async (req, res) => {
  const { otherUserId } = req.params;
  const { before, limit } = req.query;
  const userId = req.user.id;

  // Newest first so `take` keeps the latest; one extra row says whether older messages exist
  const rows = await prisma.message.findMany({
    where: {
      OR: [
        { senderId: userId, receiverId: otherUserId },
        { senderId: otherUserId, receiverId: userId },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(before && { cursor: { id: before }, skip: 1 }),
    select: { id: true, senderId: true, content: true, createdAt: true, status: true },
  });
  const hasMore = rows.length > limit;
  const messages = rows
    .slice(0, limit)
    .reverse()
    .map((m) => ({ id: m.id, sender: m.senderId, content: m.content, createdAt: m.createdAt, status: m.status }));

  return res.status(200).json(new ApiResponse(200, { messages, hasMore }, "Messages"));
};

// ---------------------------------------------------------------- announcements (public)

export const getPublicAnnouncements = async (req, res) => {
  const pageSize = 10;
  const { page } = req.query;
  const [total, announcements] = await Promise.all([
    prisma.announcement.count(),
    prisma.announcement.findMany({
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: { id: true, heading: true, content: true, footer: true, createdAt: true },
    }),
  ]);
  return res
    .status(200)
    .json(new ApiResponse(200, { announcements, page, totalPages: Math.max(1, Math.ceil(total / pageSize)), total }, "Announcements"));
};
