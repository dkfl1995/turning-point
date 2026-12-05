import type { StoryEngine } from "@/ai/engine";
import { MockStoryEngine } from "@/ai/mock";
import { InMemoryRateLimiter, InMemorySessionRepository } from "@/db/memory";
import type { RateLimiter, SessionRepository } from "@/db/repo";
import { GameService, type GameConfig } from "@/domain/game";

export const OWNER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";

// Module-level so ids stay unique across games sharing one table in a test file.
let id = 0;

export function makeGame(
  overrides: Partial<{ engine: StoryEngine; repo: SessionRepository; limiter: RateLimiter; config: Partial<GameConfig> }> = {},
) {
  const repo = overrides.repo ?? new InMemorySessionRepository();
  const engine = overrides.engine ?? new MockStoryEngine();
  let tick = 0;
  const game = new GameService({
    repo,
    engine,
    limiter: overrides.limiter ?? new InMemoryRateLimiter(),
    config: {
      maxRounds: 3,
      listLimit: 20,
      userAiCallsPerHour: 100,
      ipAiCallsPerHour: 300,
      globalAiCallsPerDay: 1000,
      ...overrides.config,
    },
    // Deterministic clock and ids make ordering assertions stable.
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
  });
  return { game, repo, engine };
}
