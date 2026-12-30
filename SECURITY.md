# Security

## Report a problem

Tell the repository's owner in private, not in a public issue. On GitHub, use **Security > Report a vulnerability** if it is turned on. Test only on your own computer with the demo data.

## Trust boundaries

| From | To | What protects it |
|---|---|---|
| Browser | API | Everything from a browser is untrusted. Each route checks the session, the role, the limits and a schema, in that order (`backend/src/lib/route.js`). Writes need an allowed `Origin`. |
| nginx or another proxy | API | With `TRUST_PROXY=true` the API believes one proxy about the visitor's address. Set it only when a proxy is in front, and don't let anyone reach the API around it. |
| API | PostgreSQL | In the Docker stack the app's own role can read and change rows, but not tables. Browsers never reach the database. |
| API | Mail server | Gets names, email addresses, codes, due times and ticket text. |
| API | Google (optional) | Only for students who choose it. Google learns that they use Smart SAC. The API asks for the account's id and email, and keeps only the id. |
| API and web app | Sentry (optional) | Gets errors and the route, without accounts, addresses, text or roll numbers. |

There are no file uploads, webhooks, payments, AI features or separate organizations.

## Roles

| Role | Can do |
|---|---|
| Visitor | Read announcements, sign up, sign in, reset a password |
| Student | Read and change only their own holds, tickets, rooms, notifications, chat and profile. See other students' names and games |
| Staff | Lend, manage items, rooms, tickets and announcements, and see students' contact details and loans. All staff have the same rights. Staff are the addresses in `ADMIN_EMAILS` |
| Server operator | Settings, database, backups |

## Public routes

`backend/tests/routes.test.js` fails when another route is public.

| Route | Why it is public |
|---|---|
| `GET /users/get-announcements` | The home page shows them |
| `POST /users/register`, `verify-email`, `resend-verification-email` | Sign-up |
| `POST /users/login`, `POST /admin/login` | Sign-in |
| `POST /users/start-google-login`, `google-login` | Sign-in with Google |
| `POST /users/google-register`, `google-verify-email` | Sign-up with Google. Both need the cookie from a Google sign-in in the same browser |
| `POST /users/forgot-password`, `verify-reset-token`, `reset-password` | The person can't sign in yet |
| `POST /admin/register`, `confirm-registration` | Staff sign-up and reset; only addresses in `ADMIN_EMAILS` get a code |
| `POST /users/refresh-token`, `POST /admin/refresh-token` | They check the refresh cookie themselves |
| `GET /api/health` | Monitoring; says if the API and database work, and how long the API has run |

Outside production, `/api/docs` and `/api/openapi.json` are public too.

## Sign-in with Google

Google doesn't know who studies here. So a Google account can sign in only after its owner confirmed a student's college email with a code: for a new account at sign-up, or for an older one before it is connected on the profile. A student who signs up with Google has no password.

| What could go wrong | What stops it |
|---|---|
| Someone signs in as a student with a Google account of the same name or email | Accounts match only by Google's own id |
| Someone signs up with Google and another student's college email | The code goes to that student's inbox. The roll number comes from the email, not from what was typed |
| The inbox's owner types a code that a stranger asked for | The code works only in the browser, and for the Google account, that started the sign-up |
| Someone uses the sign-up to find out which emails have an account | Same answer for both. Only the inbox learns it |
| Someone at an unlocked laptop connects their own Google account | Connecting needs the password, and the student gets a notification and an email |
| Someone who knew the password connected their own Google account | A password reset disconnects Google. A password change doesn't: the notification says to disconnect it too |
| A page makes a browser finish someone else's sign-in | The answer must match a signed cookie from the same browser, for the same student, at most 10 minutes old |
| A stolen or old answer from Google is used again | The API checks who the token is from, that it is for this app, its time and its one-time number. The code works once and only with `GOOGLE_CLIENT_SECRET` |
| The code ends up in a log | The API and nginx log only the path. Another host may log the whole address of `/google-callback`, but the code works once, and only with the secret and the cookie |

## Accepted risks

- **A student's Google account opens their Smart SAC account.** Whoever gets into it can sign in here too, until the student disconnects it.
- **A stranger can use up someone's codes.** An inbox gets 10 codes a day, which keeps guessing hopeless. Someone who asks for 10 codes for another person's email stops new ones for up to 24 hours.
- **No second factor.** A staff account is as safe as its password and its mailbox. Use two-step sign-in on staff mailboxes.
- **Limits are kept in the memory of one server.** A restart clears them. More than one server needs a shared store first.
- **A flood from many addresses isn't stopped here.** The announcements, refresh and health routes have no limit. The host or a proxy must stop a flood.
- **Sign-up shows if a username or phone number is taken.** The person has to choose another one. It doesn't show it for an email.
- **Friends can take turns to hold one item.** The wait counts per student.
- **A blocked student can tell.** Their message is refused.
- **A failed email shows only in the log.** Password reset and staff codes answer the same whether or not the email went out.
- **Backup files aren't encrypted.** Keep them on a private, encrypted disk.

## After a leak

1. **Save the evidence.** Copy the logs before you restart anything: `docker compose logs backend > incident.log`. Look for `sign-in failed`, for 401, 403 and 429 answers with their `ip`, and for staff changes (`account`, `ids`).
2. **Replace the secret, then restart the API.** Deleting it from the code isn't enough, because copies of a public repository exist.

   | What leaked | What to do | Effect |
   |---|---|---|
   | `ACCESS_TOKEN_SECRET` or `REFRESH_TOKEN_SECRET` | New values for both: `openssl rand -hex 32` | Everyone signs in again; open codes stop working |
   | `POSTGRES_APP_PASSWORD` | New value in `.env` | None; the restart sets it |
   | `POSTGRES_PASSWORD` | `docker compose exec postgres psql -U smartsac -d smart_sac -c "ALTER USER smartsac PASSWORD 'new value'"`, then the same value in `.env` | None |
   | `EMAIL_PASS` | Cancel it at the mail provider and make a new one | No email until it is replaced |
   | `GOOGLE_CLIENT_SECRET` | Make a new one for the client in Google Cloud, then delete the old one there | Google sign-in stops until the new one is set |
   | A staff account | Take the address out of `ADMIN_EMAILS` and restart. Put it back after the mailbox is safe, and reset the password | That person has no access at once |
   | A student account | The student resets the password, which signs out every device | None for others |

3. **If you don't know what they reached, sign everyone out:** `docker compose exec postgres psql -U smartsac -d smart_sac -c 'DELETE FROM "Session"'`, then restart the API to close the live connections.
4. **Check the data.** Compare loans, tickets and staff changes with the log. To go back to a backup, use `scripts/restore.sh`: everything saved after it is lost.
5. **Tell people.** If names, phone numbers, chats or a backup file leaked, tell the institute's IT office the same day and ask who must be told. CERT-In, India's cyber security agency, asks for reports within 6 hours.
6. **Clean the history last.** Remove the secret from git history only after it is replaced, together with everyone who has a clone.
7. **Add a test** that fails without the fix.
