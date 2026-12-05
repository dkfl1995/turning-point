import type { Leader, Round, Scenario, TurningPoint } from "@/domain/types";
import type { AdvanceOutput, ConcludeOutput, TurningPointsOutput } from "./schemas";

export interface MomentContext {
  leader: Leader;
  turningPoint: TurningPoint;
  maxRounds: number;
}

export interface DecisionContext extends MomentContext {
  /** All rounds so far; the last one is the round being decided now. */
  rounds: Round[];
  decision: string;
}

/**
 * Port for the AI narrator. The game service depends only on this interface,
 * so the real model (Gemini) and the deterministic mock are interchangeable.
 */
export interface StoryEngine {
  readonly name: string;
  suggestTurningPoints(leaderName: string): Promise<TurningPointsOutput>;
  openScenario(ctx: MomentContext): Promise<Scenario>;
  /** Outcome of the current decision + the next dilemma. */
  advance(ctx: DecisionContext): Promise<AdvanceOutput>;
  /** Outcome of the final decision + the reality check against real history. */
  conclude(ctx: DecisionContext): Promise<ConcludeOutput>;
}
