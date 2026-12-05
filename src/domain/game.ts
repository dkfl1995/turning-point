import type { StoryEngine } from "@/ai/engine";
import type { RateLimiter, SessionRepository } from "@/db/repo";
import { AppError } from "./errors";
import { chosenTurningPoint, type Round, type Scenario, type Session, type SessionSummary } from "./types";

/** How long a claimed AI step blocks duplicates: longer than the 60 s function limit. */
const AI_LEASE_MS = 90_000;

/** The story without its AI-step lease. */
function withoutLease(session: Session): Session {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { busyUntil, ...rest } = session;
  return rest;
}

export interface GameConfig {
  maxRounds: number;
  listLimit: number;
  /** AI calls one browser (owner cookie) may trigger per hour. */
  userAiCallsPerHour: number;
  /**
   * AI calls one network address may trigger per hour. The owner cookie is
   * client-controlled (drop it and you get a fresh one), so this is the limit
   * a script can't reset.
   */
  ipAiCallsPerHour: number;
  /** AI calls the whole deployment may make per day (protects the free LLM quota). */
  globalAiCallsPerDay: number;
}

export interface GameDeps {
  repo: SessionRepository;
  engine: StoryEngine;
  limiter: RateLimiter;
  config: GameConfig;
  now?: () => Date;
  newId?: () => string;
}

/**
 * Application service: owns the story state machine and its invariants.
 * Route handlers stay thin (parse -> call -> serialize); everything that
 * matters for correctness lives here and is covered by unit tests.
 */
export class GameService {
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(private readonly deps: GameDeps) {
    this.now = deps.now ?? (() => new Date());
    this.newId = deps.newId ?? (() => crypto.randomUUID());
  }

  private get cfg() {
    return this.deps.config;
  }

  /** `clientKey` is an opaque per-network key (hashed IP); absent in tests and local dev. */
  private async spendAiBudget(ownerId: string, clientKey?: string): Promise<void> {
    const { limiter } = this.deps;
    const slowDown = "You're on a roll! Take a short break and try again in a few minutes.";
    if (clientKey && !(await limiter.consume(`IP#${clientKey}`, this.cfg.ipAiCallsPerHour, 3600))) {
      throw new AppError("RATE_LIMITED", slowDown);
    }
    if (!(await limiter.consume(`USER#${ownerId}`, this.cfg.userAiCallsPerHour, 3600))) {
      throw new AppError("RATE_LIMITED", slowDown);
    }
    if (!(await limiter.consume("GLOBAL", this.cfg.globalAiCallsPerDay, 86_400))) {
      throw new AppError("RATE_LIMITED", "Turning Point has used today's free AI budget. Please come back tomorrow.");
    }
  }

  /**
   * Claims the story for one AI step (a conditional write), so a double click
   * or a scripted burst gets a 409 instead of a second, paid AI call. Runs
   * before the budget is spent: the duplicate costs nothing.
   */
  private async claim(session: Session): Promise<Session> {
    const now = this.now().getTime();
    if (session.busyUntil && Date.parse(session.busyUntil) > now) {
      throw new AppError("CONFLICT", "Still working on your last move. Give it a few seconds, then reload.");
    }
    const claimed: Session = {
      ...session,
      busyUntil: new Date(now + AI_LEASE_MS).toISOString(),
      version: session.version + 1,
    };
    await this.deps.repo.save(claimed, session.version); // a concurrent claim loses here with CONFLICT
    return claimed;
  }

  /** Best effort after a failed AI step; if this write fails too, the lease simply expires. */
  private async release(claimed: Session): Promise<void> {
    try {
      await this.deps.repo.save({ ...withoutLease(claimed), version: claimed.version + 1 }, claimed.version);
    } catch {
      // ignored on purpose
    }
  }

  async createSession(ownerId: string, leaderName: string, clientKey?: string): Promise<Session> {
    await this.spendAiBudget(ownerId, clientKey);
    const out = await this.deps.engine.suggestTurningPoints(leaderName);

    if (!out.recognized || !out.leader.name.trim() || out.turningPoints.length < 2) {
      throw new AppError(
        "UNKNOWN_LEADER",
        out.reason?.trim() || `We couldn't find enough history on "${leaderName}". Try another well-known business leader.`,
      );
    }

    const ts = this.now().toISOString();
    const session: Session = {
      id: this.newId(),
      ownerId,
      leader: out.leader,
      turningPoints: out.turningPoints.slice(0, 3).map((tp, i) => ({ id: `tp${i + 1}`, ...tp })),
      rounds: [],
      maxRounds: this.cfg.maxRounds,
      status: "choosing",
      shared: false,
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    };
    await this.deps.repo.save(session, 0);
    return session;
  }

  /** Owner-only read. Missing and foreign sessions look the same (404) to avoid id probing. */
  async getOwned(id: string, ownerId: string): Promise<Session> {
    const session = await this.deps.repo.get(id);
    if (!session || session.ownerId !== ownerId) {
      throw new AppError("NOT_FOUND", "Story not found.");
    }
    return session;
  }

  /** Public read for share links: only sessions the owner explicitly shared. */
  async getShared(id: string): Promise<Session> {
    // Eventually consistent: half the read cost, and a public page can lag a second.
    const session = await this.deps.repo.get(id, { consistent: false });
    if (!session || !session.shared) throw new AppError("NOT_FOUND", "Story not found.");
    return session;
  }

  list(ownerId: string): Promise<SessionSummary[]> {
    return this.deps.repo.listByOwner(ownerId, this.cfg.listLimit);
  }

  async chooseMoment(id: string, ownerId: string, turningPointId: string, clientKey?: string): Promise<Session> {
    const session = await this.getOwned(id, ownerId);
    if (session.status !== "choosing") {
      throw new AppError("CONFLICT", "A moment was already chosen for this story. Reload to continue.");
    }
    const turningPoint = session.turningPoints.find((tp) => tp.id === turningPointId);
    if (!turningPoint) throw new AppError("VALIDATION", "Pick one of the suggested moments.");

    const claimed = await this.claim(session);
    let scenario: Scenario;
    try {
      await this.spendAiBudget(ownerId, clientKey);
      scenario = await this.deps.engine.openScenario({
        leader: session.leader,
        turningPoint,
        maxRounds: session.maxRounds,
      });
    } catch (e) {
      await this.release(claimed);
      throw e;
    }

    const next: Session = {
      ...withoutLease(claimed),
      chosenTurningPointId: turningPoint.id,
      rounds: [{ index: 0, scenario }],
      status: "deciding",
      version: claimed.version + 1,
      updatedAt: this.now().toISOString(),
    };
    await this.deps.repo.save(next, claimed.version);
    return next;
  }

  /**
   * Plays the current round. `roundIndex` makes the call safe to retry: a
   * duplicate submit for a round that was already played gets a 409 instead
   * of silently playing the next round with the same text.
   */
  async decide(
    id: string,
    ownerId: string,
    roundIndex: number,
    decision: string,
    clientKey?: string,
  ): Promise<Session> {
    const session = await this.getOwned(id, ownerId);
    const current = session.rounds.at(-1);
    if (session.status !== "deciding" || !current || current.decision !== undefined) {
      throw new AppError("CONFLICT", "This story isn't waiting for a decision. Reload to continue.");
    }
    if (roundIndex !== current.index) {
      throw new AppError("CONFLICT", "That round was already played. Reload to see the latest.");
    }
    const turningPoint = chosenTurningPoint(session);
    if (!turningPoint) throw new AppError("INTERNAL", "Story is missing its turning point.");

    const claimed = await this.claim(session);
    const ctx = {
      leader: session.leader,
      turningPoint,
      maxRounds: session.maxRounds,
      rounds: session.rounds,
      decision,
    };
    const ts = this.now().toISOString();
    const isFinal = session.rounds.length >= session.maxRounds;
    const past = session.rounds.slice(0, -1);
    const base: Session = { ...withoutLease(claimed), version: claimed.version + 1, updatedAt: ts };
    let next: Session;

    try {
      await this.spendAiBudget(ownerId, clientKey);
      if (isFinal) {
        const { outcome, realityCheck } = await this.deps.engine.conclude(ctx);
        const played: Round = { ...current, decision, outcome, decidedAt: ts };
        next = {
          ...base,
          rounds: [...past, played],
          status: "finished",
          realityCheck: {
            ...realityCheck,
            alignmentScore: Math.round(Math.min(100, Math.max(0, realityCheck.alignmentScore))),
          },
        };
      } else {
        const { outcome, nextScenario } = await this.deps.engine.advance(ctx);
        const played: Round = { ...current, decision, outcome, decidedAt: ts };
        next = {
          ...base,
          rounds: [...past, played, { index: current.index + 1, scenario: nextScenario }],
        };
      }
    } catch (e) {
      await this.release(claimed);
      throw e;
    }

    await this.deps.repo.save(next, claimed.version);
    return next;
  }

  /**
   * "Play another moment": a fresh story for the same leader, reusing the
   * turning points already researched. No AI call, so no budget spent, and the
   * leader name (AI-normalized) never goes back through user-input validation.
   */
  async fork(id: string, ownerId: string): Promise<Session> {
    const source = await this.getOwned(id, ownerId);
    const ts = this.now().toISOString();
    const session: Session = {
      id: this.newId(),
      ownerId,
      leader: source.leader,
      turningPoints: source.turningPoints,
      rounds: [],
      maxRounds: this.cfg.maxRounds,
      status: "choosing",
      shared: false,
      version: 1,
      createdAt: ts,
      updatedAt: ts,
    };
    await this.deps.repo.save(session, 0);
    return session;
  }

  async setShared(id: string, ownerId: string, shared: boolean): Promise<Session> {
    const session = await this.getOwned(id, ownerId);
    if (session.shared === shared) return session;
    // updatedAt is left alone on purpose: sharing shouldn't reorder "your stories".
    const next: Session = { ...session, shared, version: session.version + 1 };
    await this.deps.repo.save(next, session.version);
    return next;
  }

  async delete(id: string, ownerId: string): Promise<void> {
    await this.getOwned(id, ownerId);
    await this.deps.repo.delete(id, ownerId);
  }
}
