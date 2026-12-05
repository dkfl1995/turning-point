import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import type { z } from "zod";
import { AppError } from "@/domain/errors";
import type { Scenario } from "@/domain/types";
import { errorFields, log } from "@/server/log";
import type { DecisionContext, MomentContext, StoryEngine } from "./engine";
import {
  advancePrompt,
  concludePrompt,
  openScenarioPrompt,
  SYSTEM_PROMPT,
  turningPointsPrompt,
} from "./prompts";
import {
  AdvanceOutputSchema,
  ConcludeOutputSchema,
  ScenarioSchema,
  toResponseJsonSchema,
  TurningPointsOutputSchema,
  type AdvanceOutput,
  type ConcludeOutput,
  type TurningPointsOutput,
} from "./schemas";

export interface GenerateRequest {
  model: string;
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  temperature: number;
  /** "low" for narrative steps (speed); unset keeps the model's default thinking (factual steps). */
  thinking?: "low";
}

const MAX_OUTPUT_TOKENS = 8192;

/** Thin seam over the SDK so retry/validation logic is unit-testable. */
export type GenerateFn = (req: GenerateRequest) => Promise<string | undefined>;

export function geminiGenerateFn(apiKey: string, timeoutMs: number): GenerateFn {
  // Stable API version, pinned: the "-latest" aliases only exist on v1beta and
  // move under you; model ids are pinned too (see env.ts).
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1", httpOptions: { timeout: timeoutMs } });
  return async (req) => {
    const res = await ai.models.generateContent({
      model: req.model,
      contents: req.prompt,
      config: {
        systemInstruction: req.system,
        responseMimeType: "application/json",
        responseJsonSchema: req.jsonSchema,
        temperature: req.temperature,
        // Bounds latency and cost if the model rambles (thinking tokens count
        // too, so not tighter); the schema's character caps bound what's stored.
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        ...(req.thinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      },
    });
    return res.text;
  };
}

const MAX_ATTEMPTS = 3;
/** Bad output is retried once: every attempt spends free-tier quota. */
const MAX_BAD_OUTPUTS = 2;
/** No new attempt starts after this, so the worst case stays inside the 60 s function limit. */
const ATTEMPT_DEADLINE_MS = 30_000;

function statusOf(e: unknown): number | undefined {
  const status = (e as { status?: unknown })?.status;
  return typeof status === "number" ? status : undefined;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e ?? ""));
const isTimeout = (e: unknown) => e instanceof Error && /timeout|timed out|abort/i.test(e.message);

/** Rate limited or overloaded ("high demand" 503s are common on the free tier). */
function isTransient(e: unknown): boolean {
  const status = statusOf(e);
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

/** The model can't serve us right now, but another model might: transient, missing/retired model, or too slow. */
function isUnavailable(e: unknown): boolean {
  return isTransient(e) || statusOf(e) === 404 || isTimeout(e);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SHORT_COOLDOWN_MS = 20_000;

/**
 * How long to stop sending requests to a model after this error. Gemini's
 * 429s carry a RetryInfo delay: seconds for a per-minute limit, hours once a
 * free-tier daily quota is spent (it resets at midnight Pacific).
 */
export function cooldownMs(e: unknown): number {
  const status = statusOf(e);
  if (status === 429) {
    const delay = /retryDelay[^0-9]*(\d+(?:\.\d+)?)s/.exec(messageOf(e));
    return delay ? Math.min(Number(delay[1]) * 1000, 24 * HOUR) : MINUTE;
  }
  if (status === 404) return HOUR; // retired or unknown model
  if (status !== undefined && status >= 500) return SHORT_COOLDOWN_MS; // demand spike
  return 0;
}

/** Long enough that "try again in a minute" would be a lie. */
const isQuotaSpent = (ms: number) => ms > 15 * MINUTE;

export function parseModelJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

export interface GeminiEngineOptions {
  /** Preferred model first. Each model has its own free-tier quota and capacity. */
  models: string[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export class GeminiStoryEngine implements StoryEngine {
  readonly name = "gemini";
  /** model -> epoch ms until which it is skipped. Per server instance, which is enough to stop hammering a spent quota. */
  private readonly coolingUntil = new Map<string, number>();

  constructor(
    private readonly generate: GenerateFn,
    private readonly opts: GeminiEngineOptions,
  ) {
    if (opts.models.length === 0) throw new Error("GeminiStoryEngine needs at least one model");
  }

  private sleep(ms: number) {
    return this.opts.sleep ? this.opts.sleep(ms) : new Promise((r) => setTimeout(r, ms));
  }

  private now() {
    return this.opts.now ? this.opts.now() : Date.now();
  }

  private available(exclude: Set<string>): string | undefined {
    const now = this.now();
    return this.opts.models.find((m) => !exclude.has(m) && (this.coolingUntil.get(m) ?? 0) <= now);
  }

  /**
   * One structured-output call, up to 3 attempts, none started after 30 s:
   *  - model unavailable (429/5xx/404/timeout) -> it cools down (see cooldownMs) and the
   *    next model in the chain is tried at once; with no other model left, a short-lived
   *    failure is retried on the same model after a pause;
   *  - output that fails JSON parsing or schema validation -> retried once on the same model.
   * A model whose daily quota is spent is skipped until its quota resets, without a request.
   */
  private async call<S extends z.ZodType>(
    op: string,
    schema: S,
    prompt: string,
    temperature: number,
    thinking?: "low",
  ): Promise<z.infer<S>> {
    const jsonSchema = toResponseJsonSchema(schema);
    const tried = new Set<string>();
    const began = this.now();
    let model = this.available(tried);
    let lastError: unknown;
    let lastCooldown = 0;
    let badOutputs = 0;

    if (!model) return this.fail(undefined, this.longestCooldown());

    for (let attempt = 1; attempt <= MAX_ATTEMPTS && model; attempt++) {
      if (attempt > 1 && this.now() - began > ATTEMPT_DEADLINE_MS) break;
      tried.add(model);
      const started = this.now();
      let raw: string | undefined;
      try {
        raw = await this.generate({ model, system: SYSTEM_PROMPT, prompt, jsonSchema, temperature, thinking });
      } catch (e) {
        lastError = e;
        lastCooldown = cooldownMs(e);
        log("warn", "ai_call_failed", {
          op,
          model,
          attempt,
          ms: this.now() - started,
          cooldownMs: lastCooldown,
          ...errorFields(e),
        });
        if (!isUnavailable(e)) break; // 400 bad request, 403 bad key: another try won't help
        if (lastCooldown > 0) this.coolingUntil.set(model, this.now() + lastCooldown);
        const next = this.available(tried);
        if (next) {
          model = next;
          continue;
        }
        // Last model standing and the hiccup looks short (demand spike, brief rate limit): pause, retry it.
        if (isTransient(e) && lastCooldown <= SHORT_COOLDOWN_MS && attempt < MAX_ATTEMPTS) {
          await this.sleep(statusOf(e) === 429 ? 2000 : 600);
          continue;
        }
        break;
      }

      try {
        const parsed = schema.safeParse(parseModelJson(raw ?? ""));
        if (parsed.success) {
          log("info", "ai_call_ok", { op, model, attempt, ms: this.now() - started });
          return parsed.data;
        }
        lastError = parsed.error;
      } catch (e) {
        lastError = e;
      }
      lastCooldown = 0;
      log("warn", "ai_bad_output", { op, model, attempt, ...errorFields(lastError) });
      if (++badOutputs >= MAX_BAD_OUTPUTS) break;
    }

    return this.fail(lastError, lastCooldown);
  }

  private longestCooldown(): number {
    const now = this.now();
    return Math.max(0, ...this.opts.models.map((m) => (this.coolingUntil.get(m) ?? 0) - now));
  }

  private fail(lastError: unknown, cooldown: number): never {
    // Every model in the chain has spent its free daily quota.
    if (isQuotaSpent(cooldown) && !this.available(new Set())) {
      throw new AppError(
        "AI_UNAVAILABLE",
        "Turning Point has used today's free AI quota. Please come back tomorrow.",
        { cause: lastError },
      );
    }
    if (statusOf(lastError) === 429) {
      throw new AppError(
        "AI_UNAVAILABLE",
        "The AI narrator hit its free-tier rate limit. Give it a minute and try again.",
        { cause: lastError },
      );
    }
    // Includes "every model is cooling down after a demand spike" (no request was sent).
    if (lastError === undefined || statusOf(lastError) !== undefined || isTimeout(lastError)) {
      throw new AppError("AI_UNAVAILABLE", "The AI narrator is very busy right now. Please try again in a moment.", {
        cause: lastError,
      });
    }
    throw new AppError("AI_BAD_OUTPUT", "The AI narrator lost the plot. Please try again.", { cause: lastError });
  }

  // Factual steps (turning points, reality check) keep the model's default
  // thinking: in testing, minimal thinking misdated real events. Narrative
  // steps use low thinking, which roughly halves latency.

  suggestTurningPoints(leaderName: string): Promise<TurningPointsOutput> {
    // Low temperature: this step is about factual recall, not creativity.
    return this.call("turning_points", TurningPointsOutputSchema, turningPointsPrompt(leaderName), 0.3);
  }

  openScenario(ctx: MomentContext): Promise<Scenario> {
    return this.call("open_scenario", ScenarioSchema, openScenarioPrompt(ctx), 0.8, "low");
  }

  advance(ctx: DecisionContext): Promise<AdvanceOutput> {
    return this.call("advance", AdvanceOutputSchema, advancePrompt(ctx), 0.9, "low");
  }

  conclude(ctx: DecisionContext): Promise<ConcludeOutput> {
    return this.call("conclude", ConcludeOutputSchema, concludePrompt(ctx), 0.6);
  }
}
