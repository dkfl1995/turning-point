import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { clientKey, deriveIpKeySecret } from "@/server/client-key";

const req = (headers: Record<string, string>) => new Request("https://example.test/api", { headers });

describe("clientKey (per-IP rate-limit key)", () => {
  it("is stable per IP and secret, and differs across IPs and secrets", () => {
    const a = clientKey(req({ "x-real-ip": "203.0.113.7" }), "secret-one-xxxxxxxx");
    expect(a).toMatch(/^[\w-]{22}$/);
    expect(clientKey(req({ "x-real-ip": "203.0.113.7" }), "secret-one-xxxxxxxx")).toBe(a);
    expect(clientKey(req({ "x-real-ip": "203.0.113.8" }), "secret-one-xxxxxxxx")).not.toBe(a);
    expect(clientKey(req({ "x-real-ip": "203.0.113.7" }), "secret-two-xxxxxxxx")).not.toBe(a);
  });

  it("can't be reversed with the public salt the old version used", () => {
    const ip = "203.0.113.7";
    const oldStyle = createHash("sha256").update(`turning-point:${ip}`).digest("base64url").slice(0, 22);
    expect(clientKey(req({ "x-real-ip": ip }), "secret-one-xxxxxxxx")).not.toBe(oldStyle);
  });

  it("prefers x-real-ip, falls back to the first x-forwarded-for hop, and is absent without either", () => {
    const viaRealIp = clientKey(req({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "10.0.0.1" }), "s".repeat(16));
    const viaForwarded = clientKey(req({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }), "s".repeat(16));
    expect(viaRealIp).toBe(viaForwarded);
    expect(clientKey(req({}), "s".repeat(16))).toBeUndefined();
  });
});

describe("deriveIpKeySecret", () => {
  it("uses RATE_LIMIT_SECRET when set", () => {
    expect(deriveIpKeySecret("explicit-secret-123", "gemini-key")).toBe("explicit-secret-123");
  });

  it("otherwise derives a value from the Gemini key without exposing the key itself", () => {
    const derived = deriveIpKeySecret(undefined, "gemini-key");
    expect(derived).not.toContain("gemini-key");
    expect(derived).toBe(deriveIpKeySecret(undefined, "gemini-key"));
    expect(derived).not.toBe(deriveIpKeySecret(undefined, "another-key"));
  });
});
