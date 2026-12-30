import { vi } from "vitest";
import { testEnv } from "./test-env.js";

// Runs before each test file's imports, so config/env.js validates these values
Object.assign(process.env, testEnv);

// Start every file at noon in the SAC (06:30 UTC), so tests that reserve or lend pass at any time of day.
// The clock moves every millisecond: with the default of 20, two requests in a row get the same time.
vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true, advanceTimeDelta: 1, now: new Date().setUTCHours(6, 30, 0, 0) });

// Tests sign in hundreds of times. passwords.test.js checks the real cost.
vi.mock("../src/config/policy.js", async (importOriginal) => ({ ...(await importOriginal()), PASSWORD_HASH_COST: 4 }));
