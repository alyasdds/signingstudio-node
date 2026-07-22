import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { HttpClient, type FetchFn } from "../src/http.js";
import {
  ApiError,
  AuthenticationError,
  NotFoundError,
  RateLimitError,
  SigningStudioError,
  ValidationError,
} from "../src/errors/index.js";

/**
 * Build a mock undici-style response from a status + JSON body + headers.
 * The SDK reads `.body.text()` for JSON, so the mock returns exactly that.
 */
function mockJsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Awaited<ReturnType<FetchFn>> {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    statusCode: status,
    headers,
    trailers: {},
    opaque: null,
    body: {
      async text() {
        return text;
      },
      // Async iterator support used by binary reads. Not exercised by the
      // JSON path but present so the shape matches undici's actual response.
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(text);
      },
    },
    context: {},
  } as unknown as Awaited<ReturnType<FetchFn>>;
}

function mockBinaryResponse(
  status: number,
  bytes: Uint8Array,
  headers: Record<string, string> = {},
): Awaited<ReturnType<FetchFn>> {
  return {
    statusCode: status,
    headers,
    trailers: {},
    opaque: null,
    body: Readable.from([Buffer.from(bytes)]),
    context: {},
  } as unknown as Awaited<ReturnType<FetchFn>>;
}

function makeClient(mockFetch: FetchFn, maxRetries = 3): HttpClient {
  return new HttpClient({
    apiKey: "sk_test_abc",
    baseUrl: "https://api.example.com",
    maxRetries,
    requestTimeoutMs: 5_000,
    userAgent: "test-suite/1",
    fetchImpl: mockFetch,
  });
}

describe("HttpClient", () => {
  it("attaches Bearer auth header", async () => {
    const fetchImpl = vi.fn(async (_url: string, _opts: unknown) =>
      mockJsonResponse(200, { success: true, data: null }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl);
    await client.requestJson({ method: "GET", path: "documents" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, opts] = (fetchImpl as unknown as { mock: { calls: [string, { headers: Record<string, string> }][] } }).mock.calls[0]!;
    expect(opts.headers.authorization).toBe("Bearer sk_test_abc");
  });

  it("unwraps the success envelope + surfaces request id + rate-limit", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(
        200,
        { success: true, data: { id: "d_1" }, meta: { total: 1 } },
        {
          "x-request-id": "req_1",
          "x-ratelimit-remaining-minute": "118",
          "x-ratelimit-remaining-day": "19532",
          "x-ratelimit-limit-minute": "120",
          "x-ratelimit-limit-day": "20000",
        },
      ),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl);
    const response = await client.requestJson({ method: "GET", path: "documents" });
    expect(response.data).toEqual({ id: "d_1" });
    expect(response.meta).toEqual({ total: 1 });
    expect(response.requestId).toBe("req_1");
    expect(response.rateLimit.remainingMinute).toBe(118);
    expect(response.rateLimit.remainingDay).toBe(19532);
    expect(response.rateLimit.limitMinute).toBe(120);
    expect(response.rateLimit.limitDay).toBe(20000);
  });

  it("maps 401 → AuthenticationError", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(401, { success: false, message: "Invalid API key" }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 0);
    await expect(client.requestJson({ method: "GET", path: "documents" })).rejects.toBeInstanceOf(
      AuthenticationError,
    );
  });

  it("maps 404 → NotFoundError", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(404, { success: false, message: "Not found" }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 0);
    await expect(client.requestJson({ method: "GET", path: "documents/xyz" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("maps 422 → ValidationError with field map", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(422, {
        success: false,
        message: "Validation error",
        errors: { title: ["Required"] },
        requestId: "req_v",
      }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 0);
    try {
      await client.requestJson({ method: "POST", path: "documents", json: {} });
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      const v = err as ValidationError;
      expect(v.errors).toEqual({ title: ["Required"] });
      expect(v.requestId).toBe("req_v");
    }
  });

  it("maps 429 → RateLimitError with retryAfter + window", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(
        429,
        { success: false, message: "Rate limit exceeded" },
        { "retry-after": "9999", "x-ratelimit-window": "minute" },
      ),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 0);
    try {
      await client.requestJson({ method: "GET", path: "documents" });
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(RateLimitError);
      const r = err as RateLimitError;
      expect(r.retryAfter).toBe(9999);
      expect(r.window).toBe("minute");
    }
  });

  it("retries on 429 with short Retry-After", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls <= 2) {
        return mockJsonResponse(
          429,
          { success: false, message: "slow down" },
          { "retry-after": "0" },
        );
      }
      return mockJsonResponse(200, { success: true, data: { ok: true } });
    }) as unknown as FetchFn;

    const client = makeClient(fetchImpl, 3);
    const response = await client.requestJson({ method: "GET", path: "documents" });
    expect(response.data).toEqual({ ok: true });
    expect(calls).toBe(3);
  });

  it("does not retry on 429 with excessive Retry-After", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(
        429,
        { success: false, message: "nope" },
        { "retry-after": "3600" },
      ),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 3);
    await expect(client.requestJson({ method: "GET", path: "documents" })).rejects.toBeInstanceOf(
      RateLimitError,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("retries on 5xx and surfaces the final error after retries", async () => {
    const fetchImpl = vi.fn(async () =>
      mockJsonResponse(503, { success: false, message: "still busy" }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 2);
    try {
      await client.requestJson({ method: "GET", path: "documents" });
      throw new Error("expected throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(503);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("wraps transport errors as SigningStudioError", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as FetchFn;
    const client = makeClient(fetchImpl, 0);
    await expect(client.requestJson({ method: "GET", path: "documents" })).rejects.toBeInstanceOf(
      SigningStudioError,
    );
  });

  it("normalizes boolean query params to string true/false", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain("hard=true");
      return mockJsonResponse(200, { success: true, data: null });
    }) as unknown as FetchFn;
    const client = makeClient(fetchImpl);
    await client.requestJson({ method: "DELETE", path: "documents/xyz", query: { hard: true } });
  });

  it("returns raw bytes for binary requests", async () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // '%PDF'
    const fetchImpl = vi.fn(async () =>
      mockBinaryResponse(200, pdf, { "content-type": "application/pdf" }),
    ) as unknown as FetchFn;
    const client = makeClient(fetchImpl);
    const bytes = await client.requestBinary({
      method: "GET",
      path: "documents/x/download",
      query: { redirect: "1" },
    });
    expect(bytes).toEqual(pdf);
  });
});
