import { describe, expect, it, vi } from "vitest";
import { HttpClient, type FetchFn } from "../src/http.js";
import { Documents } from "../src/resources/documents.js";

/**
 * Every Documents method should hit the right verb + path. Response
 * parsing is tested in http.test.ts; this suite just watches the outgoing
 * request shape.
 */
function makeDocuments(handler: (url: string, opts: unknown) => Promise<unknown>): {
  documents: Documents;
  calls: Array<{ url: string; opts: { method: string; headers: Record<string, string>; body?: unknown } }>;
} {
  const calls: Array<{ url: string; opts: { method: string; headers: Record<string, string>; body?: unknown } }> = [];
  const fetchImpl = vi.fn(async (url: string, opts: unknown) => {
    calls.push({ url, opts: opts as { method: string; headers: Record<string, string>; body?: unknown } });
    return handler(url, opts);
  }) as unknown as FetchFn;

  const http = new HttpClient({
    apiKey: "sk_test",
    baseUrl: "https://api.example.com",
    maxRetries: 0,
    requestTimeoutMs: 5_000,
    userAgent: "test/1",
    fetchImpl,
  });
  return { documents: new Documents(http), calls };
}

function mockJson(status: number, body: unknown, headers: Record<string, string> = {}): Promise<unknown> {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return Promise.resolve({
    statusCode: status,
    headers,
    trailers: {},
    opaque: null,
    body: {
      async text() {
        return text;
      },
      async *[Symbol.asyncIterator]() {
        yield Buffer.from(text);
      },
    },
    context: {},
  });
}

describe("Documents", () => {
  it("list() sends query params", async () => {
    const { documents, calls } = makeDocuments(() =>
      mockJson(200, { success: true, data: [], meta: { total: 0, limit: 50, offset: 0, view: "active" } }),
    );
    await documents.list({ status: "sent", view: "active", limit: 25 });
    expect(calls[0]!.url).toContain("/api/v1/documents");
    expect(calls[0]!.url).toContain("status=sent");
    expect(calls[0]!.url).toContain("view=active");
    expect(calls[0]!.url).toContain("limit=25");
  });

  it("send() POSTs a JSON body", async () => {
    const { documents, calls } = makeDocuments(() =>
      mockJson(201, { success: true, data: { id: "d_1", title: "Doc" } }),
    );
    await documents.send({
      template_id: "t_1",
      title: "Doc",
      recipients: [{ name: "A", email: "a@b.c" }],
    });
    expect(calls[0]!.opts.method).toBe("POST");
    expect(calls[0]!.opts.headers["content-type"]).toBe("application/json");
    const body = JSON.parse(calls[0]!.opts.body as string);
    expect(body.template_id).toBe("t_1");
    expect(body.recipients[0].email).toBe("a@b.c");
  });

  it("delete({ hard: true }) appends hard=true", async () => {
    const { documents, calls } = makeDocuments(() =>
      mockJson(200, { success: true, data: { success: true, mode: "hard" } }),
    );
    await documents.delete("d_1", { hard: true });
    expect(calls[0]!.opts.method).toBe("DELETE");
    expect(calls[0]!.url).toContain("hard=true");
  });

  it("remind() targets the recipient endpoint", async () => {
    const { documents, calls } = makeDocuments(() =>
      mockJson(200, { success: true, data: { success: true, signing_url: "https://x" } }),
    );
    await documents.remind("d_1", "r_2");
    expect(calls[0]!.url).toContain("/documents/d_1/recipients/r_2/remind");
    expect(calls[0]!.opts.method).toBe("POST");
  });
});
