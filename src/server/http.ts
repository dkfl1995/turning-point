import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import type { z } from "zod";
import { AppError, isAppError } from "@/domain/errors";
import { SessionIdParam } from "@/domain/inputs";
import { errorFields, log } from "./log";

/**
 * Anonymous identity: a random UUID in an httpOnly cookie. No sign-up needed
 * to save and resume stories; the trade-off (clearing cookies loses access)
 * is documented in the README.
 */
const OWNER_COOKIE = "tp_uid";
const ONE_YEAR = 60 * 60 * 24 * 365;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read-only lookup (Server Components and GET handlers). */
export async function currentOwnerId(): Promise<string | undefined> {
  const value = (await cookies()).get(OWNER_COOKIE)?.value;
  return value && UUID_RE.test(value) ? value : undefined;
}

/** Returns the caller's owner id, issuing the cookie on first write. Route Handlers only. */
export async function ensureOwnerId(): Promise<string> {
  const existing = await currentOwnerId();
  if (existing) return existing;
  const id = crypto.randomUUID();
  (await cookies()).set(OWNER_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR,
  });
  return id;
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Opaque per-network key for rate limiting. Vercel sets x-real-ip and
 * overwrites x-forwarded-for, so clients can't spoof it there. Hashed so raw
 * IP addresses are never stored.
 */
export function clientKey(req: Request): string | undefined {
  const ip =
    req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!ip) return undefined;
  return createHash("sha256").update(`turning-point:${ip}`).digest("base64url").slice(0, 22);
}

/**
 * CSRF defence in depth for state-changing routes, on top of the SameSite=Lax
 * cookie: browsers label cross-site requests with Sec-Fetch-Site, so refuse them.
 */
export function assertNotCrossSite(req: Request): void {
  if (req.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError("FORBIDDEN", "Cross-site requests are not allowed.");
  }
}

const MAX_BODY_BYTES = 8 * 1024;

/**
 * Strict JSON body parsing for state-changing routes. The media type must be
 * exactly application/json (not merely contain it): that is not a
 * CORS-safelisted type, so a cross-origin page can't send it without a preflight.
 */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  assertNotCrossSite(req);
  const mediaType = req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new AppError("VALIDATION", "Expected a JSON body.");
  }
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new AppError("VALIDATION", "Request is too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AppError("VALIDATION", "Malformed JSON.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new AppError("VALIDATION", parsed.error.issues[0]?.message ?? "Invalid input.");
  }
  return parsed.data;
}

export function parseSessionId(id: string): string {
  if (!SessionIdParam.safeParse(id).success) throw new AppError("NOT_FOUND", "Story not found.");
  return id;
}

/** Uniform error envelope: { error: { code, message } }. Unexpected errors never leak details. */
export async function handle(route: string, fn: () => Promise<Response>): Promise<Response> {
  const started = Date.now();
  try {
    const res = await fn();
    log("info", "request", { route, status: res.status, ms: Date.now() - started });
    return res;
  } catch (e) {
    if (isAppError(e)) {
      log(e.status >= 500 ? "error" : "info", "request_failed", {
        route,
        status: e.status,
        code: e.code,
        ms: Date.now() - started,
        ...(e.cause ? { cause: errorFields(e.cause) } : {}),
      });
      return json({ error: { code: e.code, message: e.message } }, e.status);
    }
    log("error", "request_crashed", { route, ms: Date.now() - started, ...errorFields(e) });
    return json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, 500);
  }
}
