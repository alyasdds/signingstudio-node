/**
 * Every exception the SDK throws extends {@link SigningStudioError}, so
 * integrators can catch a single type at the outer boundary of their code
 * and inspect the subclass for specifics.
 *
 *   try {
 *     await client.documents.send(payload);
 *   } catch (err) {
 *     if (err instanceof ValidationError) { /* field-map available *​/ }
 *     if (err instanceof RateLimitError)  { /* retryAfter, window   *​/ }
 *     if (err instanceof SigningStudioError) { /* fallback          *​/ }
 *     throw err;
 *   }
 */

export class SigningStudioError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "SigningStudioError";
    if (options?.cause !== undefined) {
      // Node 18+ supports the standard Error `cause` option; older
      // versions won't, so we set it explicitly to keep the field.
      (this as { cause?: unknown }).cause = options.cause;
    }
  }
}

export interface ApiErrorInit {
  statusCode: number;
  requestId?: string | null;
  body?: Record<string, unknown> | null;
}

/**
 * Non-2xx HTTP response from the API. Carries the parsed error envelope,
 * the request id (for support tickets), and the status code (for
 * programmatic branching).
 */
export class ApiError extends SigningStudioError {
  readonly statusCode: number;
  readonly requestId: string | null;
  readonly body: Record<string, unknown> | null;

  constructor(message: string, init: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.statusCode = init.statusCode;
    this.requestId = init.requestId ?? null;
    this.body = init.body ?? null;
  }
}

/** HTTP 401 — API key missing, unknown, or the account behind it is inactive. */
export class AuthenticationError extends ApiError {
  constructor(message: string, init: ApiErrorInit) {
    super(message, init);
    this.name = "AuthenticationError";
  }
}

/** HTTP 404 — resource does not exist under the caller's account. */
export class NotFoundError extends ApiError {
  constructor(message: string, init: ApiErrorInit) {
    super(message, init);
    this.name = "NotFoundError";
  }
}

export interface ValidationErrorInit extends ApiErrorInit {
  errors: Record<string, string[]>;
}

/**
 * HTTP 422 — Zod-level or business-rule validation failure. `errors` is
 * the field-name → messages map from the server; empty when the failure
 * was purely business-rule (e.g. prefill of a signature field).
 */
export class ValidationError extends ApiError {
  readonly errors: Record<string, string[]>;

  constructor(message: string, init: ValidationErrorInit) {
    super(message, init);
    this.name = "ValidationError";
    this.errors = init.errors;
  }
}

export interface RateLimitErrorInit extends ApiErrorInit {
  retryAfter: number | null;
  window: string | null;
}

/**
 * HTTP 429 — rate limit or monthly quota. `retryAfter` is present for
 * sliding-window rate limits (seconds until safe to retry) and null for
 * monthly quota exhaustion.
 */
export class RateLimitError extends ApiError {
  readonly retryAfter: number | null;
  readonly window: string | null;

  constructor(message: string, init: RateLimitErrorInit) {
    super(message, init);
    this.name = "RateLimitError";
    this.retryAfter = init.retryAfter;
    this.window = init.window;
  }
}
