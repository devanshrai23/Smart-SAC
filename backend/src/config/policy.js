// SAC rules in one place. The frontend mirrors the ones it shows to people (src/lib/policy.ts).

/** Hours the SAC desk and rooms are open, in APP_TIMEZONE. Rooms book in whole hours inside this range. */
export const SAC_OPEN_HOUR = 6;
export const SAC_CLOSE_HOUR = 22;

/** Equipment reservations */
export const RESERVATION_MINUTES = 15;
export const RESERVATION_REMINDER_MINUTES = 5;
/** After a hold that wasn't collected, the wait before the same student can hold the same item again */
export const HOLD_AGAIN_MINUTES = 60;

/** Loans */
export const LOAN_MIN_MINUTES = 15;
export const LOAN_MAX_MINUTES = 8 * 60;
export const DUE_SOON_MINUTES = 15;
/** Returns within this long after the due time don't count as late */
export const LATE_GRACE_MINUTES = 10;

/** Borrowing block: this many late returns inside the window blocks borrowing for BLOCK_DAYS */
export const LATE_RETURN_WINDOW_DAYS = 30;
export const LATE_RETURN_LIMIT = 3;
export const BLOCK_DAYS = 7;

/** Rooms */
export const ROOM_BOOKING_DAYS_AHEAD = 7;
export const ROOM_MAX_HOURS_PER_BOOKING = 2;
export const ROOM_MAX_UPCOMING_BOOKINGS = 2;
export const ROOM_REMINDER_MINUTES = 15;

/** History rows and notifications are kept this long */
export const HISTORY_RETENTION_DAYS = 90;
export const NOTIFICATION_RETENTION_DAYS = 90;
/** Chat messages, closed tickets and past room bookings; returned loans stay longer */
export const RECORD_RETENTION_DAYS = 365;
export const LOAN_RETENTION_DAYS = 2 * 365;

/** The most messages and tickets in one copy of a student's data, so a huge chat can't use up the memory */
export const EXPORT_MAX_ROWS = 10_000;
export const EXPORTS_PER_HOUR = 5;

/** bcrypt cost for stored passwords: 1 more doubles the work for whoever steals them, and for each sign-in */
export const PASSWORD_HASH_COST = 12;

/** Players and tickets per page */
export const LIST_PAGE_SIZE = 50;

/** Chat messages loaded per page (older ones load on request) */
export const MESSAGES_PAGE_SIZE = 50;
/** Chat messages one student can send in a minute, so nobody can flood a classmate */
export const MESSAGES_PER_MINUTE = 30;

/** What one signed-in account can do, on every route together. Far above what a person at a busy desk needs. */
export const WRITES_PER_MINUTE = 60;
export const READS_PER_MINUTE = 600;
/** Lower than other writes: each new ticket emails the sports head */
export const TICKETS_PER_HOUR = 5;
/** Tabs and devices of one account that get live updates; more still work, without them */
export const MAX_STREAMS_PER_ACCOUNT = 10;

/** The longest anyone stays signed in, however active: a desk PC is shared, a phone usually isn't */
export const STAFF_SESSION_HOURS = 12;
export const STUDENT_SESSION_DAYS = 30;

/** Email codes (verification, password reset): wrong guesses allowed per code, and the wait between codes */
export const MAX_CODE_ATTEMPTS = 5;
export const CODE_RESEND_SECONDS = 60;
/** Codes one inbox gets in a day, for sign-up and resets together: at most 50 guesses a day at 900,000 codes */
export const MAX_CODES_PER_DAY = 10;

/** How long someone can take at Google, and how long the API waits for Google's answer */
export const GOOGLE_SIGN_IN_MINUTES = 10;
/** How long a sign-up with Google can take, with the wait for the emailed code */
export const GOOGLE_SIGN_UP_MINUTES = 60;
export const GOOGLE_TIMEOUT_MS = 10_000;

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
