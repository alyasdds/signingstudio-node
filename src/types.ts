/**
 * Response types for the Signing Studio v1 REST API.
 *
 * These interfaces mirror the exact JSON shapes the server returns. The
 * runtime SDK does no coercion beyond parsing the outer `{ success, data,
 * meta }` envelope — callers that receive an object shaped by these types
 * are looking at what the server actually sent.
 *
 * Field-level nullability follows the server: `string | null` means the
 * server may emit `null`; a missing `| null` means the server always emits
 * the field. Optionality (`?`) is only used when the SDK builds a request
 * object; response types are exhaustive.
 */

// ── Documents ────────────────────────────────────────────────────────────

export type DocumentStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "completed"
  | "declined"
  | "cancelled"
  | "expired";

export type RecipientStatus =
  | "pending"
  | "sent"
  | "viewed"
  | "signed"
  | "declined";

export type ListView = "active" | "archived" | "deleted" | "all";

/**
 * Fields on the list endpoint — a lighter subset than the detail view.
 * See {@link DocumentDetail} for the full shape.
 */
export interface DocumentListItem {
  id: string;
  title: string;
  status: DocumentStatus;
  file_name: string;
  page_count: number;
  created_at: string;
  sent_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
  is_archived: 0 | 1;
  is_deleted: 0 | 1;
  template_id: string | null;
}

export interface DocumentListParams {
  status?: DocumentStatus;
  view?: ListView;
  limit?: number;
  offset?: number;
}

export interface DocumentListMeta {
  total: number;
  limit: number;
  offset: number;
  view: string;
}

export interface DocumentListResponse {
  data: DocumentListItem[];
  meta: DocumentListMeta;
}

// Fields on the detail view.

export type FieldType =
  | "signature"
  | "initials"
  | "text"
  | "date"
  | "checkbox"
  | "radio"
  | "dropdown"
  | "email"
  | "phone"
  | "label";

export interface DocumentField {
  id: string;
  document_id: string;
  field_type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string | null;
  name: string | null;
  placeholder: string | null;
  required: 0 | 1;
  readonly: 0 | 1;
  signer_index: number;
  options: string | null;
  value: string | null;
}

export interface Recipient {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  signing_order: number;
  status: RecipientStatus;
  viewed_at: string | null;
  signed_at: string | null;
  declined_at: string | null;
  decline_reason: string | null;
  role: string | null;
  delivery: Array<"email" | "sms">;
  /** Always null on the detail view. Use `remind()` to mint a fresh URL. */
  signing_url: null;
  signing_url_expires_at: string | null;
  signing_url_used: boolean;
}

export interface DocumentTemplateSummary {
  id: string;
  name: string;
  signer_count: number;
  signers: TemplateSigner[];
  delivery_methods: Array<"email" | "sms" | "webhook">;
  webhook_id: number | null;
  default_subject: string | null;
  default_message: string | null;
}

export interface DocumentDetail {
  id: string;
  title: string;
  status: DocumentStatus;
  message: string | null;
  email_subject: string | null;
  instructions: string | null;
  email_from_name: string | null;
  email_from_address: string | null;
  email_body_template: string | null;
  sms_body_template: string | null;
  file_name: string;
  file_size: number;
  page_count: number;
  expires_at: string | null;
  sent_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  is_archived: 0 | 1;
  is_deleted: 0 | 1;
  reminder_enabled: 0 | 1;
  reminder_interval_days: number | null;
  last_reminder_sent_at: string | null;
  created_by_name: string | null;
  fields: DocumentField[];
  recipients: Recipient[];
  fileUrl: string;
  template: DocumentTemplateSummary | null;
}

export interface DocumentProgress {
  document_id: string;
  status: DocumentStatus;
  sent_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
  progress: {
    total: number;
    signed: number;
    declined: number;
    viewed: number;
    pending: number;
    percent_complete: number;
  };
  recipients: Array<
    Pick<
      Recipient,
      | "id"
      | "name"
      | "email"
      | "signing_order"
      | "status"
      | "viewed_at"
      | "signed_at"
      | "declined_at"
      | "decline_reason"
    >
  >;
}

/** One row from the audit log. */
export interface ActivityEntry {
  id: number;
  account_id: number;
  user_id: number | null;
  entity_type: "document" | "signing";
  entity_id: number;
  action: string;
  metadata: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  user_name: string | null;
  user_email: string | null;
}

// Send-payload shape.

export interface SendPrefillValue {
  /** Either `field_id` (uuid) OR `field_name` must be set. */
  field_id?: string;
  field_name?: string;
  value: string;
}

export interface SendRecipient {
  name: string;
  email: string;
  phone?: string;
  /** 0-indexed. First to sign in a sequential chain is `0`. */
  signing_order?: number;
  role?: string;
  email_subject?: string;
  email_body_template?: string;
  sms_body_template?: string;
  email_from_name?: string;
}

export interface SendDocumentPayload {
  template_id: string;
  title: string;
  message?: string;
  subject?: string;
  expires_at?: string;
  recipients: SendRecipient[];
  prefill_values?: SendPrefillValue[];
  instructions?: string;
  email_from_name?: string;
  email_from_address?: string;
  email_body_template?: string;
  sms_body_template?: string;
}

export interface RemindResponse {
  success: true;
  signing_url: string;
}

export interface SuccessAck {
  success: true;
}

export interface DeleteResponse extends SuccessAck {
  mode: "soft" | "hard";
}

export interface PresignedUrl {
  url: string;
}

// ── Templates ────────────────────────────────────────────────────────────

export interface TemplateSigner {
  role?: string;
  default_name?: string;
  default_email?: string;
  delivery?: Array<"email" | "sms">;
  email_subject?: string;
  email_body_template?: string;
  sms_body_template?: string;
  email_from_name?: string;
}

export interface TemplateListItem {
  id: string;
  name: string;
  description: string | null;
  file_name: string;
  page_count: number;
  created_at: string;
  signer_count: number;
  delivery_methods: Array<"email" | "sms" | "webhook">;
  is_archived: 0 | 1;
  created_by_name: string | null;
}

export interface TemplateField {
  id: string;
  field_type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string | null;
  name: string | null;
  placeholder: string | null;
  required: 0 | 1;
  readonly: 0 | 1;
  signer_index: number;
  options: string | null;
}

export interface TemplateDetail {
  id: string;
  name: string;
  description: string | null;
  file_key: string;
  file_name: string;
  file_size: number;
  page_count: number;
  signer_count: number;
  signers: TemplateSigner[];
  delivery_methods: Array<"email" | "sms" | "webhook">;
  webhook_id: number | null;
  default_subject: string | null;
  default_message: string | null;
  email_from_name: string | null;
  email_from_address: string | null;
  email_body_template: string | null;
  sms_body_template: string | null;
  default_instructions: string | null;
  is_archived: 0 | 1;
  is_deleted: 0 | 1;
  created_at: string;
  updated_at: string;
  created_by_name: string | null;
  fields: TemplateField[];
  fileUrl: string;
}

/** Metadata payload accepted by create + update. */
export interface TemplateMetadata {
  name?: string;
  description?: string;
  signer_count?: number;
  signers?: TemplateSigner[];
  delivery_methods?: Array<"email" | "sms" | "webhook">;
  webhook_id?: number | null;
  default_subject?: string;
  default_message?: string;
  email_from_name?: string;
  email_from_address?: string;
  email_body_template?: string;
  sms_body_template?: string;
  default_instructions?: string;
}

/**
 * Field-editing shape. Wider than {@link TemplateField} — the input allows
 * `options` as a real array (server-side it's persisted as a JSON string).
 */
export interface TemplateFieldInput {
  field_type: FieldType;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  readonly?: boolean;
  signer_index?: number;
  options?: string[];
}

export interface TemplateHistoryEntry {
  id: number;
  file_name: string;
  file_size: number;
  page_count: number;
  replaced_at: string;
  replaced_by_name: string | null;
}

// ── Webhooks (receiver side) ─────────────────────────────────────────────

export type WebhookEvent =
  | "document.sent"
  | "document.viewed"
  | "document.signed"
  | "document.declined"
  | "document.completed";

export interface WebhookPayload {
  event: WebhookEvent;
  data: {
    document: {
      id: string;
      title: string;
      status: DocumentStatus;
      template_id: string | null;
      sent_at: string | null;
      completed_at: string | null;
    };
    download_url: string | null;
    download_expires_in_seconds: number;
    recipients: Array<
      Pick<
        Recipient,
        | "id"
        | "name"
        | "email"
        | "signing_order"
        | "status"
        | "viewed_at"
        | "signed_at"
        | "declined_at"
        | "decline_reason"
      >
    >;
    // Event-specific extras — the SDK doesn't narrow these further; consult
    // README.md for the per-event fields.
    [k: string]: unknown;
  };
  timestamp: string;
}
