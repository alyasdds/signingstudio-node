/**
 * Send a document from a template and print its id + status.
 *
 * Run:
 *   SIGNING_STUDIO_API_KEY=sk_live_... npx tsx examples/send-document.ts
 */
import { SigningStudio, RateLimitError, ValidationError } from "../src/index.js";

const client = new SigningStudio({
  apiKey: process.env.SIGNING_STUDIO_API_KEY ?? "sk_live_your_key_here",
});

try {
  const doc = await client.documents.send({
    template_id: "11111111-2222-3333-4444-555555555555",
    title: "Master Services Agreement — Acme",
    subject: "Please sign: MSA (Acme)",
    message: "Hi Alex — please sign at your convenience.",
    expires_at: new Date(Date.now() + 14 * 86_400_000).toISOString(),
    recipients: [{ name: "Alex Doe", email: "alex@acme.com", signing_order: 0 }],
    prefill_values: [{ field_name: "company", value: "Acme Inc." }],
  });
  console.log(`Sent document ${doc.id} (${doc.status}).`);
} catch (err) {
  if (err instanceof ValidationError) {
    console.error("Validation failed:");
    for (const [field, messages] of Object.entries(err.errors)) {
      console.error(`  ${field}: ${messages.join("; ")}`);
    }
    process.exit(1);
  }
  if (err instanceof RateLimitError) {
    console.error(`Rate limited (${err.window ?? "unknown"}). Retry in ${err.retryAfter ?? 0}s.`);
    process.exit(1);
  }
  throw err;
}
