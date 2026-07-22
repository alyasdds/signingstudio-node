/**
 * Minimal Express-style webhook receiver.
 *
 * The important bits are:
 *   1. Register `express.raw({ type: "application/json" })` on this route
 *      so req.body arrives as a Buffer — a parsed & re-serialized body
 *      won't verify.
 *   2. Only after `verifyWebhook` returns true, parse the JSON and act
 *      on the event.
 */
import express from "express";
import { verifyWebhook, type WebhookPayload } from "../src/index.js";

const app = express();
const SECRET = process.env.SIGNING_STUDIO_WEBHOOK_SECRET ?? "whs_your_secret_here";

app.post(
  "/webhooks/signing-studio",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const signature = req.header("X-DDS-Signature");
    if (!verifyWebhook(req.body, signature ?? null, SECRET)) {
      res.status(401).json({ error: "invalid signature" });
      return;
    }
    const payload = JSON.parse(req.body.toString("utf8")) as WebhookPayload;

    switch (payload.event) {
      case "document.sent":
      case "document.viewed":
      case "document.signed":
      case "document.declined":
      case "document.completed":
        console.log(`[${payload.event}] document ${payload.data.document.id}`);
        break;
    }

    res.status(200).json({ received: true });
  },
);

app.listen(3000, () => console.log("Listening on :3000"));
