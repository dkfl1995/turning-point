import { createHmac } from "node:crypto";

/**
 * Opaque per-network key for rate limiting. Vercel sets x-real-ip and
 * overwrites x-forwarded-for, so clients can't spoof it there.
 *
 * Keyed with a server secret (HMAC), not a plain hash: there are only 2^32
 * IPv4 addresses, so an unkeyed hash, or one salted with a value that is
 * public in the repo, can be reversed by trying them all in seconds. With the
 * secret, a leaked rate-limit row says nothing about who made the request.
 */
export function clientKey(req: Request, secret: string): string | undefined {
  const ip =
    req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!ip) return undefined;
  return createHmac("sha256", secret).update(ip).digest("base64url").slice(0, 22);
}

/**
 * The HMAC secret: RATE_LIMIT_SECRET if set, otherwise derived from the Gemini
 * key (already a server-only secret on every real deploy, so no extra variable
 * is needed). Domain-separated, so the derived value can't be used as the key.
 * Local demos without any key get a fixed dev value; they also have no real IPs.
 */
export function deriveIpKeySecret(rateLimitSecret?: string, geminiApiKey?: string): string {
  if (rateLimitSecret) return rateLimitSecret;
  if (geminiApiKey) return createHmac("sha256", geminiApiKey).update("turning-point/ip-key/v1").digest("base64url");
  return "local-dev-only";
}
