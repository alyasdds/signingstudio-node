import { HttpClient, type FetchFn } from "./http.js";
import { Documents } from "./resources/documents.js";
import { Templates } from "./resources/templates.js";

export interface ClientOptions {
  /** Your API key from Signing Studio → Settings → API Keys. Required. */
  apiKey: string;
  /** Override for staging / self-hosted deployments. Default: production. */
  baseUrl?: string;
  /** How many times to retry transient failures (429 short Retry-After, 5xx, network). Default 3. */
  maxRetries?: number;
  /** Full request-timeout in milliseconds — generous by default so a 50 MB PDF upload has time to finish. */
  requestTimeoutMs?: number;
  /** Custom User-Agent — replace or extend with your app's identifier. */
  userAgent?: string;
  /**
   * Test-only seam. Replace the transport with a mocked implementation
   * in the test suite. Undici's `request` fits by default.
   */
  fetchImpl?: FetchFn;
}

/**
 * Top-level entry point for the Signing Studio Node.js SDK.
 *
 *   import { SigningStudio } from "@signingstudio/sdk";
 *
 *   const client = new SigningStudio({ apiKey: process.env.SIGNING_STUDIO_API_KEY! });
 *   const doc = await client.documents.send({
 *     template_id: "…",
 *     title: "MSA — Acme",
 *     recipients: [{ name: "Alex", email: "alex@acme.com" }],
 *   });
 *
 * The Client is safe to reuse across concurrent requests. Undici keeps an
 * internal connection pool per host, which is the recommended shape for
 * long-running processes (workers, cron, servers).
 */
export class SigningStudio {
  readonly documents: Documents;
  readonly templates: Templates;
  /** Escape hatch — the raw HTTP layer for callers that need to consume
   *  headers (rate-limit remaining, request id) alongside the parsed data. */
  readonly http: HttpClient;

  constructor(options: ClientOptions) {
    if (!options.apiKey) {
      throw new TypeError("SigningStudio: `apiKey` is required");
    }
    this.http = new HttpClient({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl ?? "https://api.signingstudio.com",
      maxRetries: options.maxRetries ?? 3,
      requestTimeoutMs: options.requestTimeoutMs ?? 120_000,
      userAgent: options.userAgent ?? "signingstudio-node/1.0",
      fetchImpl: options.fetchImpl ?? (undefined as unknown as FetchFn),
    });
    this.documents = new Documents(this.http);
    this.templates = new Templates(this.http);
  }
}
