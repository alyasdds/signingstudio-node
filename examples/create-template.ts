/**
 * Upload a PDF, create a template row, then attach fields on top of it.
 */
import { SigningStudio } from "../src/index.js";

const client = new SigningStudio({
  apiKey: process.env.SIGNING_STUDIO_API_KEY ?? "sk_live_your_key_here",
});

const template = await client.templates.create(
  "./msa.pdf",
  {
    name: "MSA v2",
    description: "Standard master services agreement",
    signer_count: 1,
    delivery_methods: ["email"],
    signers: [{ role: "Customer", delivery: ["email"], email_subject: "Please sign: MSA" }],
  },
  { filename: "msa-v2.pdf" },
);

await client.templates.setFields(template.id, [
  {
    field_type: "signature",
    page: 1,
    x: 60, y: 82, width: 30, height: 6,
    signer_index: 0,
    required: true,
  },
  {
    field_type: "text",
    page: 1,
    x: 10, y: 20, width: 30, height: 4,
    signer_index: 0,
    name: "company",
    label: "Company name",
    required: true,
  },
]);

console.log(`Template ready: ${template.id}`);
