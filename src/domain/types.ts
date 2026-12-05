/**
 * Core domain model. A "story session" is one playthrough: a leader, the
 * turning point the player picked, and the rounds of decisions they made.
 *
 * State machine:
 *   choosing  --chooseMoment-->  deciding  --decide (n-1 times)-->  deciding
 *   deciding  --decide (last round)-->  finished
 */

export type SessionStatus = "choosing" | "deciding" | "finished";

export interface Leader {
  name: string;
  company: string;
  role: string;
  summary: string;
}

export interface TurningPoint {
  id: string;
  title: string;
  year: string;
  teaser: string;
}

export interface Scenario {
  title: string;
  narrative: string;
  stakes: string[];
  question: string;
}

export type Direction = "up" | "down" | "neutral";

export type Effect = "good" | "bad" | "mixed";

export interface Consequence {
  label: string;
  /** Which way the metric moved ("Regulatory scrutiny" up). */
  direction: Direction;
  /** Whether that is good or bad for the player. Optional: stories saved before it existed lack it. */
  effect?: Effect;
}

export interface Outcome {
  headline: string;
  narrative: string;
  consequences: Consequence[];
}

export interface Round {
  index: number;
  scenario: Scenario;
  decision?: string;
  outcome?: Outcome;
  decidedAt?: string;
}

export interface RealityCheck {
  whatReallyHappened: string;
  comparison: string;
  archetype: string;
  /** 0-100: how closely the player's path matched the leader's real choices. */
  alignmentScore: number;
  lesson: string;
}

export interface Session {
  id: string;
  ownerId: string;
  leader: Leader;
  turningPoints: TurningPoint[];
  chosenTurningPointId?: string;
  rounds: Round[];
  maxRounds: number;
  status: SessionStatus;
  realityCheck?: RealityCheck;
  shared: boolean;
  /** Optimistic-locking counter; incremented on every write. */
  version: number;
  /**
   * Set (ISO time) while an AI step runs for this story, so a duplicate submit
   * gets a 409 instead of starting a second, paid AI call. Expires on its own
   * if the function dies mid-step.
   */
  busyUntil?: string;
  createdAt: string;
  updatedAt: string;
}

/** Lightweight projection used for the "your stories" list. */
export interface SessionSummary {
  id: string;
  leaderName: string;
  company: string;
  momentTitle?: string;
  status: SessionStatus;
  roundsPlayed: number;
  maxRounds: number;
  updatedAt: string;
}

export function chosenTurningPoint(session: Session): TurningPoint | undefined {
  return session.turningPoints.find((tp) => tp.id === session.chosenTurningPointId);
}

export function roundsPlayed(session: Session): number {
  return session.rounds.filter((r) => r.outcome).length;
}

export function toSummary(session: Session): SessionSummary {
  return {
    id: session.id,
    leaderName: session.leader.name,
    company: session.leader.company,
    momentTitle: chosenTurningPoint(session)?.title,
    status: session.status,
    roundsPlayed: roundsPlayed(session),
    maxRounds: session.maxRounds,
    updatedAt: session.updatedAt,
  };
}

/** Public shape sent to browsers: never leaks ownerId or the lock version/lease. */
export type SessionDTO = Omit<Session, "ownerId" | "version" | "busyUntil">;

export function toDTO(session: Session): SessionDTO {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { ownerId, version, busyUntil, ...rest } = session;
  return rest;
}
