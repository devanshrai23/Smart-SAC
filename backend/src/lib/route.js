import { Router } from "express";
import { registry, ResponseEnvelope, errorResponse } from "./openapi.js";
import { ApiError } from "../utils/ApiError.js";
import { requireUser, requireAdmin, requireAccount } from "../middlewares/auth.middleware.js";
import { defaultLimiter } from "../middlewares/rateLimit.middleware.js";

const AUTH = { public: null, user: requireUser, admin: requireAdmin, any: requireAccount };

// Plenty for any form; a body with thousands of mistakes shouldn't get thousands of answers
const MAX_ERRORS = 20;

const toOpenApiPath = (path) => path.replace(/:(\w+)/g, "{$1}");

/**
 * Validates params, query and body against Zod schemas and replaces them with the parsed values
 * (trimmed, coerced, defaults applied). Fails with 400 and one entry per problem field.
 */
export const validateRequest =
  ({ body, query, params }) =>
  (req, res, next) => {
    const errors = [];
    const parse = (schema, value, location) => {
      if (!schema) return value;
      const result = schema.safeParse(value ?? {});
      if (result.success) return result.data;
      for (const issue of result.error.issues) {
        errors.push({ path: issue.path.join("."), location, message: issue.message });
      }
      return value;
    };

    const parsedParams = parse(params, req.params, "params");
    const parsedQuery = parse(query, req.query, "query");
    const parsedBody = parse(body, req.body, "body");

    if (errors.length > 0) throw new ApiError(400, errors[0].message, errors.slice(0, MAX_ERRORS));

    req.params = parsedParams;
    // Express 5 exposes req.query as a getter; shadow it with the parsed copy
    Object.defineProperty(req, "query", { value: parsedQuery, writable: true, configurable: true, enumerable: true });
    req.body = parsedBody;
    next();
  };

/**
 * A router whose routes are validated and documented from one definition:
 *
 *   routes.post("/book-room", { summary, auth: "user", body: BookRoomBody }, handler)
 *
 * registers the Express route (auth -> rate limits -> validation -> handler) and the matching
 * OpenAPI operation, so the docs at /api/docs can't drift from what the server accepts.
 * `auth` is required: "user", "admin", "any" (either) or "public". A body with a field its schema doesn't
 * name is refused.
 */
export const createRoutes = ({ prefix, tag }) => {
  const router = Router();

  const define =
    (method) =>
    (path, spec, ...handlers) => {
      const { summary, description, query, params, limiter, tags } = spec;
      // The route as defined here, for limits and logs: the path in the URL can be written in many ways
      const routeId = `${method} ${prefix}${path}`;
      // Stops the server from starting, so a route can't be open because someone forgot
      if (!Object.hasOwn(AUTH, spec.auth ?? "")) throw new Error(`${routeId} needs auth: ${Object.keys(AUTH).join(", ")}`);
      const auth = spec.auth === "public" ? null : spec.auth;
      const body = spec.body?.strict();
      const chain = [
        (req, res, next) => {
          req.routeId = routeId;
          next();
        },
      ];
      // Auth first, so limits on a signed-in route count per account
      if (auth) chain.push(AUTH[auth], defaultLimiter(method));
      if (limiter) chain.push(limiter);
      if (body || query || params) chain.push(validateRequest({ body, query, params }));
      router[method](path, ...chain, ...handlers);

      registry.registerPath({
        method,
        path: prefix + toOpenApiPath(path),
        tags: tags ?? [tag],
        summary,
        description,
        security: auth ? [{ cookieAuth: [] }] : undefined,
        request: {
          ...(params && { params }),
          ...(query && { query }),
          ...(body && { body: { content: { "application/json": { schema: body } } } }),
        },
        responses: {
          200: { description: "Success", content: { "application/json": { schema: ResponseEnvelope } } },
          ...(body || query || params ? { 400: errorResponse("Invalid input; `errors` lists each problem field") } : {}),
          ...(auth ? { 401: errorResponse("Not signed in, or the session expired") } : {}),
          ...(limiter || auth ? { 429: errorResponse("Too many attempts; retry after the Retry-After header") } : {}),
        },
      });
    };

  return {
    router,
    get: define("get"),
    post: define("post"),
    patch: define("patch"),
    delete: define("delete"),
  };
};
