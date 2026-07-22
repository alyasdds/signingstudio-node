import { createHmac, timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

/**
 * Verify an incoming Signing Studio webhook delivery.
 *
 * The server signs the raw JSON body with HMAC-SHA256 keyed on the
 * webhook's secret and sends it as `X-DDS-Signature: sha256=<hex>`.
 *
 * Usage (Express-style example):
 *
 *   import express from "express";
 *   import { verifyWebhook } from "@signingstudio/sdk";
 *
 *   const app = express();
 *   app.post("/webhooks/signing-studio",
 *     express.raw({ type: "application/json" }),  // do NOT pre-parse
 *     (req, res) => {
 *       const ok = verifyWebhook(req.body, req.get("X-DDS-Signature"), SECRET);
 *       if (!ok) return res.status(401).end();
 *       const payload = JSON.parse(req.body.toString("utf8"));
 *       // ...act on payload.event
 *       res.status(200).end();
 *     }
 *   );
 *
 * You MUST pass the RAW body — a parsed & re-serialized body will fail
 * verification, even if it looks identical.
 */
export function verifyWebhook(
  rawBody: string | Uint8Array | Buffer,
  header: string | null | undefined,
  secret: string,
): boolean {
  if (!secret || typeof secret !== "string") {
    throw new TypeError("verifyWebhook: secret must be a non-empty string");
  }
  if (header == null || header === "") return false;

  const received = header.startsWith("sha256=") ? header.slice("sha256=".length) : header;
  // Hex is length-fixed; a fast-fail rejects payloads mangled in transit
  // before we spend cycles on the HMAC.
  if (received.length !== 64 || !/^[0-9a-f]+$/i.test(received)) return false;

  const bodyBuf =
    typeof rawBody === "string"
      ? Buffer.from(rawBody, "utf8")
      : Buffer.from(rawBody);
  const expected = createHmac("sha256", secret).update(bodyBuf).digest("hex");

  const receivedBuf = Buffer.from(received, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (receivedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(expectedBuf, receivedBuf);
}
