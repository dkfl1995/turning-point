import "server-only";
import { GeminiStoryEngine, geminiGenerateFn } from "@/ai/gemini";
import { MockStoryEngine } from "@/ai/mock";
import type { StoryEngine } from "@/ai/engine";
import { createDocumentClient, DynamoRateLimiter, DynamoSessionRepository } from "@/db/dynamo";
import { InMemoryRateLimiter, InMemorySessionRepository } from "@/db/memory";
import type { RateLimiter, SessionRepository } from "@/db/repo";
import { GameService } from "@/domain/game";
import { deriveIpKeySecret } from "./client-key";
import { loadEnv } from "./env";
import { log } from "./log";

export interface Services {
  game: GameService;
  info: { ai: string; models?: string[]; db: string };
  /** HMAC key for per-IP rate-limit keys. Server-only: never put it in `info`. */
  ipKeySecret: string;
}

function build(): Services {
  const env = loadEnv();

  const engine: StoryEngine =
    env.aiProvider === "gemini"
      ? new GeminiStoryEngine(geminiGenerateFn(env.GEMINI_API_KEY!, env.AI_TIMEOUT_MS), {
          models: [env.GEMINI_MODEL, ...env.GEMINI_FALLBACK_MODELS],
        })
      : new MockStoryEngine(env.MOCK_DELAY_MS);

  let repo: SessionRepository;
  let limiter: RateLimiter;
  if (env.dbProvider === "dynamo") {
    const doc = createDocumentClient({
      tableName: env.DDB_TABLE,
      region: env.DDB_REGION,
      endpoint: env.DDB_ENDPOINT,
      accessKeyId: env.DDB_ACCESS_KEY_ID,
      secretAccessKey: env.DDB_SECRET_ACCESS_KEY,
    });
    repo = new DynamoSessionRepository(doc, env.DDB_TABLE);
    limiter = new DynamoRateLimiter(doc, env.DDB_TABLE);
  } else {
    repo = new InMemorySessionRepository();
    limiter = new InMemoryRateLimiter();
  }

  const info = {
    ai: env.aiProvider,
    models: env.aiProvider === "gemini" ? [env.GEMINI_MODEL, ...env.GEMINI_FALLBACK_MODELS] : undefined,
    db: env.dbProvider,
  };
  if (process.env.NODE_ENV === "production" && (info.ai === "mock" || info.db === "memory")) {
    log("warn", "non_production_providers", info);
  }
  log("info", "services_ready", info);

  return {
    game: new GameService({
      repo,
      engine,
      limiter,
      config: {
        maxRounds: env.MAX_ROUNDS,
        listLimit: 20,
        userAiCallsPerHour: env.USER_AI_CALLS_PER_HOUR,
        ipAiCallsPerHour: env.IP_AI_CALLS_PER_HOUR,
        globalAiCallsPerDay: env.GLOBAL_AI_CALLS_PER_DAY,
      },
    }),
    info,
    ipKeySecret: deriveIpKeySecret(env.RATE_LIMIT_SECRET, env.GEMINI_API_KEY),
  };
}

// Cached on globalThis so dev hot-reloads keep the in-memory store and warm
// serverless instances reuse SDK clients (and their keep-alive connections).
const g = globalThis as typeof globalThis & { __turningPoint?: Services };

export function services(): Services {
  g.__turningPoint ??= build();
  return g.__turningPoint;
}
