import { z } from "zod";

/**
 * Schemas for everything the LLM returns. They are used twice:
 *  1. converted to JSON Schema and sent to Gemini as `responseJsonSchema`
 *     (constrained decoding, so the model *should* comply), and
 *  2. to validate the parsed response (so we never trust that it did).
 */

/**
 * Non-empty string with a hard character cap. Caps are ~2x the length the
 * description asks for: they never trim a normal answer, but stop a player
 * from inflating what gets stored and shown.
 */
const text = (max: number, description: string) =>
  z.string().trim().min(1).max(max).describe(description);

export const ScenarioSchema = z.object({
  title: text(80, "Short scene title, max 8 words."),
  narrative: text(
    1600,
    "Second person, present tense, 90-140 words, 2 short paragraphs separated by a blank line.",
  ),
  stakes: z
    .array(text(140, "A terse stake, max 12 words."))
    .min(1)
    .max(4)
    .describe("2-3 things at stake right now."),
  question: text(240, "One direct question to the player ending with '?'."),
});

export const ConsequenceSchema = z.object({
  label: text(
    48,
    "Metric-like effect, max 4 words, e.g. 'Investor confidence'.",
  ),
  direction: z
    .enum(["up", "down", "neutral"])
    .describe("Which way this metric moved."),
  effect: z
    .enum(["good", "bad", "mixed"])
    .describe(
      "Whether that movement is good or bad for the player's company, e.g. 'Regulatory scrutiny' up = bad.",
    ),
});

export const OutcomeSchema = z.object({
  headline: text(140, "Punchy newspaper-style headline, max 12 words."),
  narrative: text(
    1400,
    "What happens because of the decision. 70-120 words, second person.",
  ),
  consequences: z
    .array(ConsequenceSchema)
    .min(1)
    .max(5)
    .describe("2-4 effects."),
});

export const TurningPointsOutputSchema = z.object({
  recognized: z
    .boolean()
    .describe(
      "True only for a real, well-known business leader with documented career decisions.",
    ),
  reason: z
    .string()
    .max(300)
    .describe(
      "If not recognized: one short, friendly sentence why. Otherwise empty.",
    ),
  leader: z.object({
    name: z
      .string()
      .max(80)
      .describe("Correctly spelled full name. Empty if not recognized."),
    company: z
      .string()
      .max(80)
      .describe("Company most associated with the turning points."),
    role: z.string().max(100).describe("Role, e.g. 'CEO of Apple'."),
    summary: z
      .string()
      .max(300)
      .describe("One sentence, max 30 words, who they are."),
  }),
  turningPoints: z
    .array(
      z.object({
        title: text(80, "Max 8 words."),
        year: text(20, "Year or short range, e.g. '2016' or '1997-98'."),
        teaser: text(
          300,
          "One sentence, max 25 words, framing the dilemma without revealing the outcome.",
        ),
      }),
    )
    .max(3)
    .describe(
      "3 real turning points (at least 2), chronological. Empty if not recognized.",
    ),
});

export const AdvanceOutputSchema = z.object({
  outcome: OutcomeSchema,
  nextScenario: ScenarioSchema,
});

export const RealityCheckSchema = z.object({
  whatReallyHappened: text(
    1200,
    "60-100 words of real, well-documented history only.",
  ),
  comparison: text(
    1000,
    "40-80 words comparing the player's choices with the real ones, addressing 'you'.",
  ),
  archetype: text(
    60,
    "2-4 word leadership archetype for the player, e.g. 'The Patient Builder'.",
  ),
  alignmentScore: z
    .number()
    .min(0)
    .max(100)
    .describe(
      "0-100: how closely the player's choices matched the real leader's.",
    ),
  lesson: text(300, "One-sentence takeaway."),
});

export const ConcludeOutputSchema = z.object({
  outcome: OutcomeSchema,
  realityCheck: RealityCheckSchema,
});

export type TurningPointsOutput = z.infer<typeof TurningPointsOutputSchema>;
export type AdvanceOutput = z.infer<typeof AdvanceOutputSchema>;
export type ConcludeOutput = z.infer<typeof ConcludeOutputSchema>;

/** String-length keywords stay on our side: zod enforces them, and Gemini's JSON Schema subset may not. */
const LOCAL_ONLY_KEYS = new Set(["$schema", "minLength", "maxLength"]);

function stripLocalKeys(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripLocalKeys);
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([k]) => !LOCAL_ONLY_KEYS.has(k))
        .map(([k, v]) => [k, stripLocalKeys(v)]),
    );
  }
  return node;
}

/** JSON Schema for Gemini's `responseJsonSchema`. */
export function toResponseJsonSchema(
  schema: z.ZodType,
): Record<string, unknown> {
  return stripLocalKeys(z.toJSONSchema(schema)) as Record<string, unknown>;
}
