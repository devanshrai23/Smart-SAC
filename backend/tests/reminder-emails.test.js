import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createItem, createStudent, prisma, resetDatabase } from "./helpers.js";
import { env } from "../src/config/env.js";
import { disconnectDB } from "../src/db/index.js";
import { runReminders } from "../src/jobs/index.js";
import { sendMail } from "../src/utils/mail.js";

// Only the SMTP call is replaced; the template and everything around it are real
vi.mock("../src/utils/mail.js", async (importOriginal) => ({ ...(await importOriginal()), sendMail: vi.fn() }));

const minutes = (n) => n * 60 * 1000;

const lendUntil = async (student, dueAt, name) => {
  const item = await createItem(name);
  return prisma.loan.create({
    data: { equipmentId: item.id, userId: student?.id ?? null, roll_no: student?.roll_no ?? "IIT2099999", issuedAt: new Date(dueAt.getTime() - minutes(60)), dueAt },
  });
};

beforeEach(async () => {
  await resetDatabase();
  vi.mocked(sendMail).mockReset().mockResolvedValue(undefined);
  env.isProduction = true;
});
afterEach(() => {
  env.isProduction = false;
});
afterAll(disconnectDB);

/** Emails are sent in the background, so give one that shouldn't exist time to turn up */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

describe("reminder emails", () => {
  it("emails the borrower once before the due time and once when it's overdue", async () => {
    const student = await createStudent({ fullname: "Riya <b>Sharma</b>" });
    const now = new Date();
    const loan = await lendUntil(student, new Date(now.getTime() + minutes(10)));

    await runReminders(now);
    await runReminders(now);
    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(1));
    expect(sendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({ to: student.email, subject: expect.stringMatching(/^The badminton racket 1 is due back at /) })
    );
    expect(sendMail.mock.lastCall[0].html).toContain("Riya &lt;b&gt;Sharma&lt;/b&gt;");

    const afterDue = new Date(loan.dueAt.getTime() + minutes(1));
    await runReminders(afterDue);
    await runReminders(afterDue);
    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(2));
    expect(sendMail).toHaveBeenLastCalledWith(expect.objectContaining({ to: student.email, subject: "The badminton racket 1 is overdue" }));
    await settle();
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it("keeps sending the other reminders while the mail server hangs or fails", async () => {
    const [a, b] = [await createStudent(), await createStudent()];
    const now = new Date();
    await lendUntil(a, new Date(now.getTime() + minutes(10)), "chess set 1");
    await lendUntil(b, new Date(now.getTime() - minutes(1)), "chess set 2");
    sendMail.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const result = await runReminders(now);
    expect(result).toMatchObject({ dueSoon: 1, overdue: 1 });
    await vi.waitFor(() => expect(sendMail).toHaveBeenCalledTimes(2));
    expect(await prisma.notification.count()).toBe(2);
  });

  it("doesn't email an address nobody confirmed, or a loan without an account", async () => {
    const now = new Date();
    await lendUntil(await createStudent({ isVerified: false }), new Date(now.getTime() - minutes(1)), "chess set 1");
    await lendUntil(null, new Date(now.getTime() - minutes(1)), "chess set 2");
    expect((await runReminders(now)).overdue).toBe(2);
    await settle();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("doesn't email reminders for holds, which end within minutes", async () => {
    const student = await createStudent();
    const item = await createItem();
    const now = new Date();
    await prisma.equipment.update({ where: { id: item.id }, data: { reservedById: student.id, reservedUntil: new Date(now.getTime() + minutes(3)) } });
    expect((await runReminders(now)).holdsReminded).toBe(1);
    await settle();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("never emails anyone outside production, where the demo students have real-looking addresses", async () => {
    env.isProduction = false;
    const now = new Date();
    await lendUntil(await createStudent(), new Date(now.getTime() - minutes(1)));
    expect((await runReminders(now)).overdue).toBe(1);
    await settle();
    expect(sendMail).not.toHaveBeenCalled();
    expect(await prisma.notification.count()).toBe(1);
  });
});
