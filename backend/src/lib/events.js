import { logger } from "./logger.js";
import { ApiError } from "../utils/ApiError.js";
import { HOUR, MAX_STREAMS_PER_ACCOUNT } from "../config/policy.js";

// Server-Sent Events hub. Browsers keep one GET /api/v1/events connection open; when something
// changes, the server pushes a small {type, ...ids} message and the page refetches what it shows.
// State is per process: with more than one backend instance, swap publish() for a shared bus (e.g. Redis).

const clients = new Map();
let nextClientId = 0;
const HEARTBEAT_MS = 25 * 1000;

/**
 * Attach the response as a live stream for req.account. It ends when the browser disconnects, when its
 * session ends, and at the latest when the access token that opened it expires: the browser then
 * reconnects by itself, which checks the session again.
 */
export const subscribe = (req, res) => {
  const open = [...clients.values()].filter((c) => c.kind === req.account.kind && c.accountId === req.account.id).length;
  if (open >= MAX_STREAMS_PER_ACCOUNT) throw new ApiError(429, "Live updates are already open in too many tabs.");

  res.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    // Stop nginx from buffering the stream
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 5000\n\n");
  res.write(`data: ${JSON.stringify({ type: "connected" })}\n\n`);

  const id = ++nextClientId;
  clients.set(id, { res, kind: req.account.kind, accountId: req.account.id, sessionId: req.sessionId });
  const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);
  // At most an hour, because setTimeout fires at once when a configured token life is over 24 days
  const lifetime = setTimeout(() => res.end(), Math.min(req.tokenExpiresAt - Date.now(), HOUR));

  res.on("close", () => {
    clearInterval(heartbeat);
    clearTimeout(lifetime);
    clients.delete(id);
  });
};

const matches = (client, audience) =>
  audience.everyone ||
  (audience.admins && client.kind === "admin") ||
  (audience.allUsers && client.kind === "user") ||
  (audience.users && client.kind === "user" && audience.users.includes(client.accountId));

/**
 * Push an event. Audience: { everyone } | { admins } | { allUsers } | { users: [ids] }, combinable.
 * Payloads carry ids only; clients refetch through the normal (authorised) endpoints.
 */
export const publish = (type, data = {}, audience = { everyone: true }) => {
  const message = `data: ${JSON.stringify({ type, ...data })}\n\n`;
  let sent = 0;
  for (const client of clients.values()) {
    if (!matches(client, audience)) continue;
    client.res.write(message);
    sent += 1;
  }
  logger.debug({ type, sent }, "live event published");
};

/** Close the streams `which(client)` picks. Removed at once, so nothing published after this reaches them. */
export const closeStreams = (which) => {
  for (const [id, client] of clients) {
    if (!which(client)) continue;
    client.res.end();
    clients.delete(id);
  }
};

/** Close every stream (used on shutdown so the server can exit) */
export const closeAllStreams = () => closeStreams(() => true);
