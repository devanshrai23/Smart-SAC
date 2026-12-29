import { prisma } from "../db/index.js";
import { env } from "../config/env.js";
import { publish } from "../lib/events.js";
import { logger } from "../lib/logger.js";
import { emailTemplate, sendMail } from "../utils/mail.js";

/**
 * Email a notification too. Never throws: the in-app one is already saved.
 * shortcut: one try per email and a failure is only logged, add a retry if the log shows lost emails
 */
const emailNotification = async (userId, { type, title, body }) => {
  if (!env.isProduction) {
    // The demo students have real-looking institute addresses, which may belong to real people
    logger.info({ userId, type }, "notification email skipped outside production");
    return;
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { fullname: true, email: true, isVerified: true } });
    if (!user?.isVerified) return;
    await sendMail({ to: user.email, subject: title, html: emailTemplate({ title, greeting: user.fullname, lines: [body] }) });
  } catch (error) {
    logger.warn({ userId, type, reason: error?.code || error?.message }, "notification email failed");
  }
};

/**
 * Create an in-app notification for one student and push it to their open tabs. `email` also sends it
 * by email, in the background: a slow mail server must not hold up the caller.
 */
export const notify = async (userId, { type, title, body, link = null, email = false }) => {
  if (!userId) return null;
  const notification = await prisma.notification.create({ data: { userId, type, title, body, link } });
  publish("notification.new", { id: notification.id }, { users: [userId] });
  if (email) void emailNotification(userId, { type, title, body });
  return notification;
};

/** Same notification for every student with a confirmed account (e.g. a new announcement) */
export const notifyAllStudents = async ({ type, title, body, link = null }) => {
  const users = await prisma.user.findMany({ where: { isVerified: true }, select: { id: true } });
  if (users.length === 0) return 0;
  await prisma.notification.createMany({
    data: users.map((u) => ({ userId: u.id, type, title, body, link })),
  });
  publish("notification.new", {}, { allUsers: true });
  return users.length;
};
