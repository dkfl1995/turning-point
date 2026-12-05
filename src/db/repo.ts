import type { Session, SessionSummary } from "@/domain/types";

/**
 * Persistence port. Implementations must enforce optimistic locking:
 * `save(session, expectedVersion)` succeeds only if the stored version still
 * equals `expectedVersion` (or the item does not exist when it is `0`), and
 * throws `AppError("CONFLICT")` otherwise.
 */
export interface SessionRepository {
  /** Strongly consistent by default; pass `consistent: false` for cheap public reads. */
  get(id: string, opts?: { consistent?: boolean }): Promise<Session | undefined>;
  save(session: Session, expectedVersion: number): Promise<void>;
  listByOwner(ownerId: string, limit: number): Promise<SessionSummary[]>;
  delete(id: string, ownerId: string): Promise<void>;
}

/**
 * Fixed-window counter, used to cap AI calls per user and globally (the
 * Gemini free tier is the scarce resource). Returns false once over limit.
 */
export interface RateLimiter {
  consume(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}
