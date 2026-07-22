import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook } from "../src/webhooks.js";

const SECRET = "whs_test_secret";
const BODY = '{"event":"document.signed","data":{},"timestamp":"2026-07-20T00:00:00Z"}';

function sign(body: string, secret = SECRET): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

describe("verifyWebhook", () => {
  it("accepts the correctly-signed body with sha256= prefix", () => {
    expect(verifyWebhook(BODY, `sha256=${sign(BODY)}`, SECRET)).toBe(true);
  });

  it("accepts a bare hex signature (no prefix)", () => {
    expect(verifyWebhook(BODY, sign(BODY), SECRET)).toBe(true);
  });

  it("rejects a tampered body", () => {
    const sig = `sha256=${sign(BODY)}`;
    const tampered = BODY.replace("signed", "declined");
    expect(verifyWebhook(tampered, sig, SECRET)).toBe(false);
  });

  it("rejects a signature with the wrong secret", () => {
    const sig = `sha256=${sign(BODY, "wrong_secret")}`;
    expect(verifyWebhook(BODY, sig, SECRET)).toBe(false);
  });

  it("rejects null / empty / malformed headers", () => {
    expect(verifyWebhook(BODY, null, SECRET)).toBe(false);
    expect(verifyWebhook(BODY, "", SECRET)).toBe(false);
    expect(verifyWebhook(BODY, "garbage", SECRET)).toBe(false);
    expect(verifyWebhook(BODY, "sha256=", SECRET)).toBe(false);
    expect(verifyWebhook(BODY, "sha256=abc123", SECRET)).toBe(false);
  });

  it("rejects non-hex characters in the signature", () => {
    expect(verifyWebhook(BODY, `sha256=${"g".repeat(64)}`, SECRET)).toBe(false);
  });

  it("throws on an empty secret", () => {
    expect(() => verifyWebhook(BODY, "sha256=" + "0".repeat(64), "")).toThrow(TypeError);
  });

  it("accepts Buffer input for the raw body", () => {
    const buf = Buffer.from(BODY, "utf8");
    const sig = `sha256=${sign(BODY)}`;
    expect(verifyWebhook(buf, sig, SECRET)).toBe(true);
  });
});
