import { vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/index.js";
import { logger } from "../src/lib/logger.js";
import { hashPassword } from "../src/utils/auth.js";

export const PASSWORD = "Test@1234";

const TABLES = [
  "EmailCodeCount",
  "EquipmentHold",
  "Session",
  "Notification",
  "TicketEvent",
  "Ticket",
  "RoomBooking",
  "Room",
  "Loan",
  "EquipmentHistory",
  "Message",
  "StudentBlock",
  "UserGameRating",
  "_EquipmentToGame",
  "Equipment",
  "Game",
  "Announcement",
  "User",
  "Admin",
];

// Without SMTP the server writes each emailed code to its log, so tests read codes there, like a developer does
const codesSent = [];
vi.spyOn(logger, "warn").mockImplementation((fields, message) => {
  const code = /use this code: (\d{6})$/.exec(message ?? "")?.[1];
  if (code) codesSent.push({ email: fields.email, code });
});

/** The next code emailed to `email` that the test hasn't read yet */
export const nextCode = (email) =>
  vi.waitFor(() => {
    const i = codesSent.findIndex((c) => c.email === email);
    if (i < 0) throw new Error(`no code was emailed to ${email}`);
    return codesSent.splice(i, 1)[0].code;
  });

/** How many codes went to `email` that the test hasn't read */
export const unreadCodes = (email) => codesSent.filter((c) => c.email === email).length;

/** Codes are emailed in the background, so give one that shouldn't exist time to turn up */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

export const resetDatabase = async () => {
  codesSent.length = 0;
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${TABLES.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
};

let counter = 0;
const hashed = hashPassword(PASSWORD);

export const createStudent = async (overrides = {}) => {
  counter += 1;
  const roll = overrides.roll_no ?? `IIT2099${String(counter).padStart(3, "0")}`;
  return prisma.user.create({
    data: {
      fullname: `Student ${counter}`,
      username: `student${counter}`,
      email: `${roll.toLowerCase()}@iiita.ac.in`,
      roll_no: roll,
      phone_number: `90000${String(counter).padStart(5, "0")}`,
      password: await hashed,
      isVerified: true,
      ...overrides,
    },
  });
};

export const createStaff = async (overrides = {}) =>
  prisma.admin.create({ data: { email: "desk@iiita.ac.in", name: "Desk Staff", password: await hashed, ...overrides } });

export const createItem = async (name = "badminton racket 1", gameName = "badminton") => {
  const game = await prisma.game.upsert({ where: { name: gameName }, update: {}, create: { name: gameName } });
  return prisma.equipment.create({ data: { name, games: { connect: { id: game.id } } } });
};

/** A supertest agent that keeps the session cookies of a signed-in student */
export const signInStudent = async (student) => {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/users/login").send({ email: student.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`student login failed: ${res.status} ${res.body.message}`);
  return agent;
};

export const signInStaff = async (staff) => {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/admin/login").send({ email: staff.email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`staff login failed: ${res.status} ${res.body.message}`);
  return agent;
};

/** The value of a cookie the response sets, e.g. the refresh token */
export const cookieValue = (res, name) => {
  const cookie = [].concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${name}=`));
  return cookie ? decodeURIComponent(cookie.split(";")[0].slice(name.length + 1)) : null;
};

/** A finished loan for standing calculations; minutesLate > grace makes it count as late */
export const createPastLoan = async ({ item, student, daysAgo = 1, minutesLate = 0 }) => {
  const issuedAt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  const dueAt = new Date(issuedAt.getTime() + 60 * 60 * 1000);
  return prisma.loan.create({
    data: {
      equipmentId: item.id,
      userId: student.id,
      roll_no: student.roll_no,
      issuedAt,
      dueAt,
      returnedAt: new Date(dueAt.getTime() + minutesLate * 60 * 1000),
    },
  });
};

export { app, prisma, request };
