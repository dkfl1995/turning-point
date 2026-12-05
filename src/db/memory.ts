import { AppError } from "@/domain/errors";
import { toSummary, type Session, type SessionSummary } from "@/domain/types";
import type { RateLimiter, SessionRepository } from "./repo";

/** In-process implementation for tests and zero-setup local dev. Not for production. */
export class InMemorySessionRepository implements SessionRepository {
  private readonly items = new Map<string, Session>();

  async get(id: string): Promise<Session | undefined> {
    const s = this.items.get(id);
    return s ? structuredClone(s) : undefined;
  }

  async save(session: Session, expectedVersion: number): Promise<void> {
    const current = this.items.get(session.id);
    const currentVersion = current?.version ?? 0;
    if (currentVersion !== expectedVersion) {
      throw new AppError("CONFLICT", "This story was updated elsewhere. Reload to continue.");
    }
    this.items.set(session.id, structuredClone(session));
  }

  async listByOwner(ownerId: string, limit: number): Promise<SessionSummary[]> {
    return [...this.items.values()]
      .filter((s) => s.ownerId === ownerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(toSummary);
  }

  async delete(id: string, ownerId: string): Promise<void> {
    if (this.items.get(id)?.ownerId === ownerId) this.items.delete(id);
  }
}

export class InMemoryRateLimiter implements RateLimiter {
  private readonly counters = new Map<string, number>();

  async consume(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const window = Math.floor(Date.now() / 1000 / windowSeconds);
    const k = `${key}#${window}`;
    const next = (this.counters.get(k) ?? 0) + 1;
    if (next > limit) return false;
    this.counters.set(k, next);
    return true;
  }
}
