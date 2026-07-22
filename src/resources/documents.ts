import type { HttpClient } from "../http.js";
import type {
  ActivityEntry,
  DeleteResponse,
  DocumentDetail,
  DocumentListParams,
  DocumentListResponse,
  DocumentProgress,
  PresignedUrl,
  RemindResponse,
  SendDocumentPayload,
  SuccessAck,
} from "../types.js";

/**
 * Documents resource — send documents from templates, poll status,
 * download completed PDFs, remind signers.
 *
 * Every method returns the parsed data payload. If you need the full
 * envelope (rate-limit headers, request id) drop down to
 * `client.http.requestJson`.
 */
export class Documents {
  constructor(private readonly http: HttpClient) {}

  /**
   * List documents. All parameters are optional.
   *
   * The `view` toggle controls which lifecycle bucket to read from:
   *   - `active`   (default) — non-archived, non-deleted
   *   - `archived` — archived only
   *   - `deleted`  — soft-deleted only
   *   - `all`      — active + archived, still excludes trash
   */
  async list(params: DocumentListParams = {}): Promise<DocumentListResponse> {
    const response = await this.http.requestJson<DocumentListResponse["data"]>({
      method: "GET",
      path: "documents",
      query: {
        status: params.status,
        view: params.view,
        limit: params.limit,
        offset: params.offset,
      },
    });
    return {
      data: response.data ?? [],
      meta: (response.meta as unknown as DocumentListResponse["meta"]) ?? {
        total: 0,
        limit: 50,
        offset: 0,
        view: params.view ?? "active",
      },
    };
  }

  /**
   * Send a new document built from a template.
   *
   * Server-side rules to be aware of (surfaced as {@link import("../errors/index.js").ValidationError}):
   *   - `template_id` is required.
   *   - At least one recipient must be supplied.
   *   - `prefill_values[]` needs either `field_id` or `field_name` + `value`.
   *   - Signature / initials fields can't be prefilled.
   *   - Any template field that is both required AND readonly must be prefilled.
   *
   * Successful sends count against the account's monthly document quota.
   */
  async send(payload: SendDocumentPayload): Promise<DocumentDetail> {
    const response = await this.http.requestJson<DocumentDetail>({
      method: "POST",
      path: "documents",
      json: payload,
    });
    return response.data;
  }

  async get(id: string): Promise<DocumentDetail> {
    const response = await this.http.requestJson<DocumentDetail>({
      method: "GET",
      path: `documents/${encodeURIComponent(id)}`,
    });
    return response.data;
  }

  /**
   * Delete a document. `hard: true` also purges the file from storage.
   * Only valid on cancelled / completed / declined / expired documents;
   * cancel first if the document is still in flight.
   */
  async delete(id: string, options: { hard?: boolean } = {}): Promise<DeleteResponse> {
    const response = await this.http.requestJson<DeleteResponse>({
      method: "DELETE",
      path: `documents/${encodeURIComponent(id)}`,
      query: options.hard ? { hard: "true" } : undefined,
    });
    return response.data;
  }

  async restore(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "POST",
        path: `documents/${encodeURIComponent(id)}/restore`,
      })
    ).data;
  }

  async archive(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "POST",
        path: `documents/${encodeURIComponent(id)}/archive`,
      })
    ).data;
  }

  async unarchive(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "POST",
        path: `documents/${encodeURIComponent(id)}/unarchive`,
      })
    ).data;
  }

  async cancel(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "POST",
        path: `documents/${encodeURIComponent(id)}/cancel`,
      })
    ).data;
  }

  /**
   * Read the current signing progress — cheaper than {@link get} when
   * polling. Returns overall counts plus per-recipient state, no field
   * or template data.
   */
  async progress(id: string): Promise<DocumentProgress> {
    return (
      await this.http.requestJson<DocumentProgress>({
        method: "GET",
        path: `documents/${encodeURIComponent(id)}/progress`,
      })
    ).data;
  }

  /**
   * Get a presigned download URL for the document PDF. For completed
   * documents this is the flattened final PDF plus the audit-trail page;
   * while in flight it's the in-progress snapshot (or source PDF if no
   * signatures yet).
   */
  async downloadUrl(id: string): Promise<PresignedUrl> {
    return (
      await this.http.requestJson<PresignedUrl>({
        method: "GET",
        path: `documents/${encodeURIComponent(id)}/download`,
      })
    ).data;
  }

  /**
   * Fetch the document PDF as raw bytes in one call (follows the presigned
   * URL redirect server-side). Handy for saving straight to disk.
   */
  async downloadPdf(id: string): Promise<Uint8Array> {
    return await this.http.requestBinary({
      method: "GET",
      path: `documents/${encodeURIComponent(id)}/download`,
      query: { redirect: "1" },
    });
  }

  async activity(id: string): Promise<ActivityEntry[]> {
    const response = await this.http.requestJson<ActivityEntry[]>({
      method: "GET",
      path: `documents/${encodeURIComponent(id)}/activity`,
    });
    return response.data ?? [];
  }

  /**
   * Re-send the signing invite (or first invite, if it hasn't gone out
   * yet) to a specific recipient. Response includes a freshly-minted
   * signing URL — this is the only endpoint where a URL is returned in
   * plaintext, so capture it if you need to relay it out-of-band.
   */
  async remind(documentId: string, recipientId: string): Promise<RemindResponse> {
    return (
      await this.http.requestJson<RemindResponse>({
        method: "POST",
        path: `documents/${encodeURIComponent(documentId)}/recipients/${encodeURIComponent(recipientId)}/remind`,
      })
    ).data;
  }
}
