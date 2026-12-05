export type ErrorCode =
  | "VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNKNOWN_LEADER"
  | "RATE_LIMITED"
  | "AI_UNAVAILABLE"
  | "AI_BAD_OUTPUT"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNKNOWN_LEADER: 422,
  RATE_LIMITED: 429,
  AI_BAD_OUTPUT: 502,
  AI_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/**
 * Brand instead of `instanceof`: Next.js bundles server code per route, so the
 * same class can exist several times in one process (the services singleton
 * on globalThis may come from another bundle than the code catching the
 * error). `Symbol.for` is shared process-wide, so the check works everywhere.
 */
const BRAND = Symbol.for("turning-point.AppError");

/** Expected, user-facing failure. Message is safe to show in the UI. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly [BRAND] = true;

  constructor(code: ErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export const isAppError = (e: unknown): e is AppError =>
  typeof e === "object" && e !== null && (e as Record<symbol, unknown>)[BRAND] === true;
