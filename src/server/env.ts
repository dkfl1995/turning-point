import { z } from "zod";

const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const EnvSchema = z.object({
  AI_PROVIDER: optional(z.enum(["gemini", "mock"])),
  GEMINI_API_KEY: optional(z.string()),
  // Pinned ids on the stable v1 API (see README "AI design" for how they were chosen).
  GEMINI_MODEL: optional(z.string()).transform((v) => v ?? "gemini-3.5-flash"),
  // Comma-separated, tried in order when the primary is overloaded, out of quota
  // or too slow. Each model has its own free-tier quota. "none" disables them.
  GEMINI_FALLBACK_MODELS: optional(z.string()).transform((v) =>
    v === "none"
      ? []
      : (v ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite")
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean),
  ),
  // Per attempt. No attempt starts after 30 s, so a call fits the 60 s function limit.
  AI_TIMEOUT_MS: optional(z.coerce.number().int().positive()).transform((v) => v ?? 20_000),
  MOCK_DELAY_MS: optional(z.coerce.number().int().min(0)).transform((v) => v ?? 700),

  DB_PROVIDER: optional(z.enum(["dynamo", "memory"])),
  DDB_TABLE: optional(z.string()).transform((v) => v ?? "turning-point"),
  DDB_REGION: optional(z.string()).transform((v) => v ?? "us-east-1"),
  DDB_ENDPOINT: optional(z.url()),
  // Not AWS_*: Vercel reserves those names for its own runtime.
  DDB_ACCESS_KEY_ID: optional(z.string()),
  DDB_SECRET_ACCESS_KEY: optional(z.string()),

  // Optional HMAC key for the per-IP rate-limit key (see client-key.ts).
  RATE_LIMIT_SECRET: optional(z.string().min(16, "use at least 16 characters")),

  MAX_ROUNDS: optional(z.coerce.number().int().min(1).max(8)).transform((v) => v ?? 3),
  USER_AI_CALLS_PER_HOUR: optional(z.coerce.number().int().positive()).transform((v) => v ?? 40),
  IP_AI_CALLS_PER_HOUR: optional(z.coerce.number().int().positive()).transform((v) => v ?? 120),
  GLOBAL_AI_CALLS_PER_DAY: optional(z.coerce.number().int().positive()).transform((v) => v ?? 1000),
});

export type Env = z.infer<typeof EnvSchema> & {
  aiProvider: "gemini" | "mock";
  dbProvider: "dynamo" | "memory";
};

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  const aiProvider = env.AI_PROVIDER ?? (env.GEMINI_API_KEY ? "gemini" : "mock");
  if (aiProvider === "gemini" && !env.GEMINI_API_KEY) {
    throw new Error("AI_PROVIDER=gemini requires GEMINI_API_KEY");
  }
  const dbProvider =
    env.DB_PROVIDER ?? (env.DDB_ENDPOINT || env.DDB_ACCESS_KEY_ID ? "dynamo" : "memory");

  // On a hosted deploy a missing variable must not silently become "mock AI +
  // per-instance memory" (stories vanishing between serverless instances).
  // The demo fallbacks are still available there, but only when asked for.
  if (source.VERCEL) {
    if (!env.AI_PROVIDER && aiProvider === "mock") {
      throw new Error("GEMINI_API_KEY is not set (or set AI_PROVIDER=mock to run the demo narrator on purpose)");
    }
    if (!env.DB_PROVIDER && dbProvider === "memory") {
      throw new Error("DDB_ACCESS_KEY_ID is not set (or set DB_PROVIDER=memory to use the in-memory store on purpose)");
    }
  }
  return { ...env, aiProvider, dbProvider };
}
