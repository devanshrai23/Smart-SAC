# Smart SAC

## Security rules

Follow these for every new feature. `SECURITY.md` has the roles, the public routes and the accepted risks.

1. **Routes.** Add routes only through `createRoutes` (`backend/src/lib/route.js`) with `auth: "user"`, `"admin"`, `"any"` or `"public"`. A public route also goes on the list in `backend/tests/routes.test.js` and in `SECURITY.md`, with the reason.
2. **Ownership.** For each id from a request, check in the service or the query that the row belongs to `req.user.id`. Answer 404 when it doesn't. Never take the user's id, role or roll number from the body.
3. **Input.** Give each body, query and address a zod schema with a maximum length for text and lists. Use `z.strictObject` for a group inside a body. Put server values after `...req.body`.
4. **Output.** `select` only the fields the screen needs. Students never see another student's email, phone number, roll number or loans.
5. **Limits.** Each signed-in route has the account limit already. Add a `limiter` when the route sends email, checks a password or a code, or is slow. Lists have pages. Numbers go in `backend/src/config/policy.js`.
6. **Changes.** Use POST or DELETE to change data, never GET. Use a transaction, a condition in the update or a unique index when two requests at once could break a rule.
7. **Database.** Use Prisma, or `$queryRaw` and `$executeRaw` with `${}` values. Never use the `Unsafe` versions. A new table goes in `TABLES` in `backend/tests/helpers.js`, and personal data in it needs a retention time in `jobs/index.js` and a place in `exportMyData`.
8. **Accounts.** Don't show if an account exists: same answer, same time. Use only the functions in `utils/auth.js`, `session.service.js` and `codes.service.js` for passwords, tokens, sessions and codes.
9. **Logs.** Never log passwords, codes, tokens, request bodies, search text or roll numbers.
10. **Web app.** No `dangerouslySetInnerHTML` and no scripts, fonts or services from other sites. A check in the web app is only for convenience: the API must make it too.
11. **Secrets.** Only in `.env` files or the host's settings, and validated in `backend/src/config/env.js`. Nothing secret starts with `VITE_`: those values are in the public web app.
12. **New kinds of input.** File uploads, webhooks, AI features and requests to an address a user typed don't exist here. Ask the owner first, and write the threats down in `SECURITY.md`.
13. **Proof.** Add a test for: no login, wrong role, another student's id, bad input. Never turn off a test, lint rule or scan to make something pass.

Before you say that a change is done, run `npm test` and `npm run lint` in `backend/`, and `npm test`, `npm run lint`, `npm run typecheck` and `npm run build` in `frontend/`.
