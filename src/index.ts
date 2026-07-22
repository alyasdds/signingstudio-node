export { SigningStudio, type ClientOptions } from "./client.js";
export { Documents } from "./resources/documents.js";
export { Templates, type PdfInput } from "./resources/templates.js";
export { verifyWebhook } from "./webhooks.js";
export {
  SigningStudioError,
  ApiError,
  AuthenticationError,
  NotFoundError,
  ValidationError,
  RateLimitError,
} from "./errors/index.js";
export type * from "./types.js";
