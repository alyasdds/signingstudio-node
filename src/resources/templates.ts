import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { Blob, FormData as UndiciFormData } from "undici";
import type { HttpClient } from "../http.js";
import type {
  PresignedUrl,
  SuccessAck,
  TemplateDetail,
  TemplateFieldInput,
  TemplateHistoryEntry,
  TemplateListItem,
  TemplateMetadata,
  TemplateField,
} from "../types.js";

/** Anything the SDK accepts as a PDF payload. */
export type PdfInput =
  | string                   // filesystem path
  | Uint8Array | Buffer      // raw bytes
  | Blob                     // web Blob
  | { path: string }         // explicit path wrapper
  | { data: Uint8Array | Buffer; filename?: string; contentType?: string };

/**
 * Templates resource — create / update / version PDF templates.
 *
 * PDF upload constraints (server-enforced, 400 on violation):
 *   - Max 50 MB per file
 *   - `application/pdf` only
 *   - Multipart form field must be `file` — the SDK sets this for you
 */
export class Templates {
  constructor(private readonly http: HttpClient) {}

  async list(): Promise<TemplateListItem[]> {
    const response = await this.http.requestJson<TemplateListItem[]>({
      method: "GET",
      path: "templates",
    });
    return response.data ?? [];
  }

  /**
   * Create a new template from a PDF plus metadata.
   *
   * The `pdf` argument can be a filesystem path, a Uint8Array/Buffer of
   * raw bytes, a Blob, or an object with an explicit filename. See
   * {@link PdfInput}.
   */
  async create(
    pdf: PdfInput,
    metadata: TemplateMetadata,
    options: { filename?: string } = {},
  ): Promise<TemplateDetail> {
    const form = await this.buildPdfForm(pdf, options.filename, metadata);
    const response = await this.http.requestJson<TemplateDetail>({
      method: "POST",
      path: "templates",
      form,
    });
    return response.data;
  }

  async get(id: string): Promise<TemplateDetail> {
    return (
      await this.http.requestJson<TemplateDetail>({
        method: "GET",
        path: `templates/${encodeURIComponent(id)}`,
      })
    ).data;
  }

  async update(id: string, metadata: TemplateMetadata): Promise<TemplateDetail> {
    return (
      await this.http.requestJson<TemplateDetail>({
        method: "PATCH",
        path: `templates/${encodeURIComponent(id)}`,
        json: metadata,
      })
    ).data;
  }

  /**
   * Soft-delete. There is no hard-delete on this route; contact support
   * if you need permanent removal.
   */
  async delete(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "DELETE",
        path: `templates/${encodeURIComponent(id)}`,
      })
    ).data;
  }

  async pdfUrl(id: string): Promise<PresignedUrl> {
    return (
      await this.http.requestJson<PresignedUrl>({
        method: "GET",
        path: `templates/${encodeURIComponent(id)}/pdf`,
      })
    ).data;
  }

  async downloadPdf(id: string): Promise<Uint8Array> {
    return await this.http.requestBinary({
      method: "GET",
      path: `templates/${encodeURIComponent(id)}/pdf`,
      query: { redirect: "1" },
    });
  }

  /**
   * Replace the template's PDF. Prior versions are kept in history —
   * download via {@link historyPdfUrl}.
   */
  async replacePdf(
    id: string,
    pdf: PdfInput,
    options: { filename?: string } = {},
  ): Promise<TemplateDetail> {
    const form = await this.buildPdfForm(pdf, options.filename);
    return (
      await this.http.requestJson<TemplateDetail>({
        method: "PUT",
        path: `templates/${encodeURIComponent(id)}/pdf`,
        form,
      })
    ).data;
  }

  /**
   * Replace ALL fields on the template. The server deletes existing rows
   * and inserts the supplied set — the SDK does not support partial
   * updates because the server doesn't.
   */
  async setFields(id: string, fields: TemplateFieldInput[]): Promise<TemplateField[]> {
    const response = await this.http.requestJson<TemplateField[]>({
      method: "PUT",
      path: `templates/${encodeURIComponent(id)}/fields`,
      json: { fields },
    });
    return response.data ?? [];
  }

  async duplicate(id: string): Promise<TemplateDetail> {
    return (
      await this.http.requestJson<TemplateDetail>({
        method: "POST",
        path: `templates/${encodeURIComponent(id)}/duplicate`,
      })
    ).data;
  }

  async archive(id: string): Promise<SuccessAck> {
    return (
      await this.http.requestJson<SuccessAck>({
        method: "POST",
        path: `templates/${encodeURIComponent(id)}/archive`,
      })
    ).data;
  }

  async history(id: string): Promise<TemplateHistoryEntry[]> {
    const response = await this.http.requestJson<TemplateHistoryEntry[]>({
      method: "GET",
      path: `templates/${encodeURIComponent(id)}/history`,
    });
    return response.data ?? [];
  }

  async historyPdfUrl(templateId: string, historyId: number): Promise<PresignedUrl> {
    return (
      await this.http.requestJson<PresignedUrl>({
        method: "GET",
        path: `templates/${encodeURIComponent(templateId)}/history/${historyId}/pdf`,
      })
    ).data;
  }

  async downloadHistoryPdf(templateId: string, historyId: number): Promise<Uint8Array> {
    return await this.http.requestBinary({
      method: "GET",
      path: `templates/${encodeURIComponent(templateId)}/history/${historyId}/pdf`,
      query: { redirect: "1" },
    });
  }

  /**
   * Build the multipart form: PDF blob under field name `file` (required
   * by the server) + JSON-encoded scalar/array metadata fields.
   *
   * Nested arrays/objects (like `signers`, `delivery_methods`) are
   * serialized with JSON.stringify so they survive the form-data trip —
   * the server route unwraps them.
   */
  private async buildPdfForm(
    pdf: PdfInput,
    filenameOverride?: string,
    metadata?: TemplateMetadata,
  ): Promise<UndiciFormData> {
    const form = new UndiciFormData();
    if (metadata) {
      for (const [key, value] of Object.entries(metadata)) {
        if (value === undefined || value === null) continue;
        const encoded =
          typeof value === "string" ? value : JSON.stringify(value);
        form.append(key, encoded);
      }
    }
    const { blob, filename } = await this.resolvePdf(pdf, filenameOverride);
    form.append("file", blob, filename);
    return form;
  }

  private async resolvePdf(
    pdf: PdfInput,
    override: string | undefined,
  ): Promise<{ blob: Blob; filename: string }> {
    if (typeof pdf === "string") {
      const data = await readFile(pdf);
      return {
        blob: new Blob([data], { type: "application/pdf" }),
        filename: override ?? basename(pdf),
      };
    }
    if (pdf instanceof Uint8Array) {
      return {
        blob: new Blob([pdf], { type: "application/pdf" }),
        filename: override ?? "template.pdf",
      };
    }
    if (pdf instanceof Blob) {
      return { blob: pdf, filename: override ?? "template.pdf" };
    }
    if ("path" in pdf) {
      const data = await readFile(pdf.path);
      return {
        blob: new Blob([data], { type: "application/pdf" }),
        filename: override ?? basename(pdf.path),
      };
    }
    return {
      blob: new Blob([pdf.data], { type: pdf.contentType ?? "application/pdf" }),
      filename: override ?? pdf.filename ?? "template.pdf",
    };
  }
}

/**
 * Tiny filename helper — avoids pulling in `node:path` for one call and
 * works with both `/` and `\` separators (Windows friendliness).
 */
function basename(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}
