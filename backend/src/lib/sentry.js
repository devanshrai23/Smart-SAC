import * as Sentry from "@sentry/node";
import { env } from "../config/env.js";
import { loggedPath } from "./logger.js";

/** What Sentry gets: the error and the route, not who sent the request or what was in it */
export const withoutPersonalData = (event) => {
  delete event.user;
  // Earlier requests, other people's too, with their query strings
  delete event.breadcrumbs;
  if (event.request) {
    const { method, url } = event.request;
    event.request = { method, ...(url && { url: loggedPath(new URL(url, "http://localhost").pathname) }) };
  }
  for (const span of [event.contexts?.trace, ...(event.spans ?? [])]) {
    for (const key of Object.keys(span?.data ?? {})) {
      if (/url|target|query|client|user|header|body/i.test(key)) delete span.data[key];
    }
  }
  return event;
};

// Error tracking is opt-in: nothing is sent unless SENTRY_DSN is set
export const sentryEnabled = Boolean(env.SENTRY_DSN);

if (sentryEnabled) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.NODE_ENV,
    tracesSampleRate: env.isProduction ? 0.1 : 0,
    sendDefaultPii: false,
    beforeSend: withoutPersonalData,
    beforeSendTransaction: withoutPersonalData,
  });
}

export const captureException = (error, context) => {
  if (sentryEnabled) Sentry.captureException(error, context ? { extra: context } : undefined);
};
