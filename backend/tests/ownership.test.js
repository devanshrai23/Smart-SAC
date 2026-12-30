import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem, createStudent, prisma, resetDatabase, signInStudent } from "./helpers.js";
import { openApiDocument } from "../src/app.js";
import { disconnectDB } from "../src/db/index.js";

// Built from the API description, so a new student route is tried here without anyone adding it

const HOUR = 60 * 60 * 1000;
const SECRET = "only the victim may read this";
const isId = (name) => /ids?$/i.test(name);

/** A value the route accepts for this field, with `id` wherever it asks for one */
const valueFor = (name, schema, id) => {
  if (schema.type === "array") return [id];
  if (isId(name)) return id;
  if (schema.type === "integer") return schema.minimum;
  return schema.format === "date-time" ? new Date(Date.now() + 24 * HOUR).toISOString() : "text";
};

const studentRoutes = Object.entries(openApiDocument.paths).flatMap(([path, methods]) =>
  Object.entries(methods)
    .filter(([, operation]) => path.startsWith("/users/") && operation.security)
    .map(([method, { parameters = [], requestBody }]) => {
      const fields = Object.entries(requestBody?.content["application/json"].schema.properties ?? {});
      const names = [...parameters.map((p) => p.name), ...fields.map(([name]) => name)];
      const send = (agent, id) => {
        const query = parameters.filter((p) => p.in === "query" && isId(p.name)).map((p) => [p.name, id]);
        const call = agent[method](`/api/v1${path.replace(/\{\w+\}/, id)}`).query(Object.fromEntries(query));
        return fields.length ? call.send(Object.fromEntries(fields.map(([name, schema]) => [name, valueFor(name, schema, id)]))) : call;
      };
      return { name: `${method} ${path}`, method, takesId: names.some(isId), send };
    })
);

let victim, friend, ids, privateText;
beforeAll(async () => {
  await resetDatabase();
  victim = await createStudent({ achievements: [SECRET] });
  friend = await createStudent();
  const item = await createItem();
  const room = await prisma.room.create({ data: { name: "Music Room", capacity: 4 } });
  const soon = new Date(Date.now() + HOUR);
  await prisma.equipment.update({ where: { id: item.id }, data: { reservedById: victim.id, reservedUntil: soon } });
  const ticket = await prisma.ticket.create({ data: { kind: "broken", heading: SECRET, content: SECRET, senderId: victim.id, equipmentId: item.id } });
  const booking = await prisma.roomBooking.create({ data: { roomId: room.id, userId: victim.id, startsAt: soon, endsAt: new Date(soon.getTime() + HOUR), purpose: SECRET } });
  const message = await prisma.message.create({ data: { senderId: friend.id, receiverId: victim.id, content: SECRET, status: "sent" } });
  const notification = await prisma.notification.create({ data: { userId: victim.id, type: "ticket_updated", title: SECRET, body: SECRET } });
  await prisma.studentBlock.create({ data: { blockerId: victim.id, blockedId: friend.id } });
  ids = [ticket, booking, message, notification, item, room, victim, friend].map((row) => row.id);
  privateText = [SECRET, victim.email, victim.phone_number, victim.roll_no, friend.email];
});
afterAll(disconnectDB);

const victimsRows = () =>
  Promise.all([
    prisma.user.findUnique({ where: { id: victim.id } }),
    prisma.equipment.findMany({ where: { reservedById: victim.id } }),
    prisma.ticket.findMany({ where: { senderId: victim.id }, include: { events: true } }),
    prisma.roomBooking.findMany({ where: { userId: victim.id } }),
    prisma.message.findMany({ where: { senderId: friend.id, receiverId: victim.id } }),
    prisma.notification.findMany({ where: { userId: victim.id } }),
    prisma.studentBlock.findMany({ where: { blockerId: victim.id } }),
  ]);

describe("another student's records", () => {
  it.each(studentRoutes.map((r) => [r.name, r]))("can't be read or changed through %s", async (_, { takesId, send }) => {
    const stranger = await signInStudent(await createStudent());
    const before = await victimsRows();
    for (const id of takesId ? ids : ["x"]) {
      const res = await send(stranger, id);
      expect(res.status).toBeLessThan(500);
      expect(privateText.filter((text) => res.text.includes(text))).toEqual([]);
    }
    expect(await victimsRows()).toEqual(before);
  });

  it("are tried through every route that takes an id", () => {
    expect(studentRoutes.filter((r) => r.takesId).map((r) => r.name)).toEqual(
      expect.arrayContaining(["get /users/get-ticket/{ticketId}", "post /users/cancel-room-booking/{bookingId}", "post /users/cancel-reservation", "post /users/mark-notifications-read"])
    );
  });
});
