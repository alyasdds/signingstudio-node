import { setTimeout as sleep } from "node:timers/promises";
import { request as undiciRequest, FormData as UndiciFormData } from "undici";
import {
  ApiError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  SigningStudioError,
  ValidationError,
} from "./errors/index.js";

export interface HttpClientOptions {
  apiKey: string;
  baseUrl: string;
  maxRetries: number;
  requestTimeoutMs: number;
  userAgent: string;
  /** Test seam — overridable fetch-like transport for the test suite. */
  fetchImpl?: FetchFn;
}

/**
 * Minimal fetch surface the SDK consumes. Undici's `request` fits this
 * shape; tests use a mocked implementation.
 */
export type FetchFn = typeof undiciRequest;

/**
 * Successful response with the envelope unwrapped and rate-limit metadata
 * hoisted to typed fields for easy access.
 */
export interface ApiResponse<T> {
  data: T;
  meta: Record<string, unknown>;
  requestId: string | null;
  rateLimit: {
    remainingMinute: number | null;
    remainingDay: number | null;
    limitMinute: number | null;
    limitDay: number | null;
  };
}

export interface RequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  json?: unknown;
  /**
   * Multipart body — passed straight to undici. Provide a FormData with
   * one entry per field; PDF upload fields must be named `file`.
   */
  form?: UndiciFormData;
  /**
   * If true, the raw response body is returned as a Uint8Array instead of
   * being decoded as JSON. Used for the `?redirect=1` PDF download endpoints.
   */
  binary?: boolean;
}

/**
 * HTTP transport for the SDK. Wraps undici with:
 *   - Authorization header injection
 *   - JSON / multipart body handling
 *   - Envelope unwrap ({ success, data, meta })
 *   - Status → typed error mapping
 *   - Bounded retry on 429 (with Retry-After ≤ 60s) + 5xx + network errors
 */
export class HttpClient {
  private readonly opts: Required<HttpClientOptions>;

  constructor(opts: HttpClientOptions) {
    this.opts = {
      ...opts,
      fetchImpl: opts.fetchImpl ?? undiciRequest,
    };
  }

  /**
   * JSON-returning request. Callers get the parsed data + envelope meta +
   * rate-limit + request-id, or a typed error.
   */
  async requestJson<T>(req: RequestOptions): Promise<ApiResponse<T>> {
    const raw = await this.execute(req, "json");
    return raw as ApiResponse<T>;
  }

  /**
   * Binary-returning request (PDF download). Skips JSON parsing; returns
   * the raw body as a Uint8Array.
   */
  async requestBinary(req: RequestOptions): Promise<Uint8Array> {
    const raw = await this.execute({ ...req, binary: true }, "binary");
    return raw as Uint8Array;
  }

  private async execute(
    req: RequestOptions,
    kind: "json" | "binary",
  ): Promise<ApiResponse<unknown> | Uint8Array> {
    const url = this.buildUrl(req.path, req.query);
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.opts.apiKey}`,
      accept: kind === "binary" ? "application/pdf, application/octet-stream, */*" : "application/json",
      "user-agent": this.opts.userAgent,
    };

    let body: string | Buffer | UndiciFormData | undefined;
    if (req.form !== undefined) {
      body = req.form;
    } else if (req.json !== undefined) {
      body = JSON.stringify(req.json);
      headers["content-type"] = "application/json";
    }

    let attempt = 0;
    // Retry ceiling: `maxRetries` retries → up to `maxRetries + 1` calls.
    // A retry only fires on transient failures (network error, 429 with
    // short Retry-After, 5xx).
    while (true) {
      let response: Awaited<ReturnType<FetchFn>>;
      try {
        response = await this.opts.fetchImpl(url, {
          method: req.method,
          headers,
          body,
          bodyTimeout: this.opts.requestTimeoutMs,
          headersTimeout: this.opts.requestTimeoutMs,
        });
      } catch (err) {
        if (attempt >= this.opts.maxRetries) {
          throw new SigningStudioError(
            `Network error contacting Signing Studio: ${(err as Error).message}`,
            { cause: err },
          );
        }
        await sleep(this.backoffMs(attempt));
        attempt += 1;
        continue;
      }

      const status = response.statusCode;

      if (status >= 200 && status < 300) {
        if (kind === "binary") {
          return await this.readBinary(response);
        }
        return await this.parseSuccess(response, status);
      }

      // 429 with a short Retry-After → sleep and retry, up to the SDK ceiling.
      if (status === 429 && attempt < this.opts.maxRetries) {
        const retryAfter = this.extractRetryAfter(response);
        if (retryAfter !== null && retryAfter <= 60) {
          await sleep(retryAfter * 1000);
          attempt += 1;
          continue;
        }
      }

      // Transient server errors → exponential backoff.
      if (status >= 500 && attempt < this.opts.maxRetries) {
        await sleep(this.backoffMs(attempt));
        attempt += 1;
        continue;
      }

      throw await this.buildApiError(response, status);
    }
  }

  private buildUrl(
    path: string,
    query: Record<string, string | number | boolean | undefined | null> | undefined,
  ): string {
    const base = `${this.opts.baseUrl.replace(/\/$/, "")}/api/v1/`;
    const url = new URL(path.replace(/^\/+/, ""), base);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  private async parseSuccess(
    response: Awaited<ReturnType<FetchFn>>,
    status: number,
  ): Promise<ApiResponse<unknown>> {
    const bodyStr = await this.readText(response);
    const requestId = this.headerString(response, "x-request-id");
    if (bodyStr === "") {
      return {
        data: null,
        meta: {},
        requestId,
        rateLimit: this.readRateLimit(response),
      };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyStr);
    } catch (err) {
      throw new SigningStudioError(
        `Malformed JSON in server response (HTTP ${status})`,
        { cause: err },
      );
    }
    const envelope =
      typeof parsed === "object" && parsed !== null
        ? (parsed as { data?: unknown; meta?: unknown })
        : {};
    return {
      data: envelope.data ?? null,
      meta:
        typeof envelope.meta === "object" && envelope.meta !== null
          ? (envelope.meta as Record<string, unknown>)
          : {},
      requestId,
      rateLimit: this.readRateLimit(response),
    };
  }

  private readRateLimit(response: Awaited<ReturnType<FetchFn>>): ApiResponse<unknown>["rateLimit"] {
    return {
      remainingMinute: this.parseIntHeader(response, "x-ratelimit-remaining-minute"),
      remainingDay: this.parseIntHeader(response, "x-ratelimit-remaining-day"),
      limitMinute: this.parseIntHeader(response, "x-ratelimit-limit-minute"),
      limitDay: this.parseIntHeader(response, "x-ratelimit-limit-day"),
    };
  }

  private async buildApiError(
    response: Awaited<ReturnType<FetchFn>>,
    status: number,
  ): Promise<ApiError> {
    let body: Record<string, unknown> | null = null;
    let message = `Signing Studio API returned HTTP ${status}`;
    let requestId = this.headerString(response, "x-request-id");

    const raw = await this.readText(response);
    if (raw !== "") {
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === "object" && parsed !== null) {
          body = parsed as Record<string, unknown>;
          if (typeof body.message === "string") message = body.message;
          if (!requestId && typeof body.requestId === "string") requestId = body.requestId;
        }
      } catch {
        // Non-JSON error body — keep the generic message.
      }
    }

    const init = { statusCode: status, requestId, body };
    switch (status) {
      case 401:
        return new AuthenticationError(message, init);
      case 404:
        return new NotFoundError(message, init);
      case 422: {
        const errors =
          body && typeof body.errors === "object" && body.errors !== null
            ? (body.errors as Record<string, string[]>)
            : {};
        return new ValidationError(message, { ...init, errors });
      }
      case 429:
        return new RateLimitError(message, {
          ...init,
          retryAfter: this.extractRetryAfter(response),
          window: this.headerString(response, "x-ratelimit-window"),
        });
      default:
        return new ApiError(message, init);
    }
  }

  private extractRetryAfter(response: Awaited<ReturnType<FetchFn>>): number | null {
    const raw = this.headerString(response, "retry-after");
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  private headerString(response: Awaited<ReturnType<FetchFn>>, name: string): string | null {
    const value = response.headers[name];
    if (value === undefined) return null;
    if (Array.isArray(value)) return value[0] ?? null;
    return String(value);
  }

  private parseIntHeader(response: Awaited<ReturnType<FetchFn>>, name: string): number | null {
    const s = this.headerString(response, name);
    if (s === null) return null;
    const n = Number(s);
    return Number.isFinite(n) ? Math.trunc(n) : null;
  }

  private async readText(response: Awaited<ReturnType<FetchFn>>): Promise<string> {
    try {
      return await response.body.text();
    } catch {
      return "";
    }
  }

  private async readBinary(response: Awaited<ReturnType<FetchFn>>): Promise<Uint8Array> {
    const chunks: Buffer[] = [];
    for await (const chunk of response.body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return new Uint8Array(Buffer.concat(chunks));
  }

  /**
   * Exponential backoff (500 ms · 1 s · 2 s · 4 s) plus a small jitter to
   * avoid herd effects when many callers retry at once.
   */
  private backoffMs(attempt: number): number {
    const base = 500 * 2 ** attempt;
    const jitter = Math.floor(Math.random() * (base / 4));
    return base + jitter;
  }
}
