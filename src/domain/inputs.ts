import { z } from "zod";

/** Validation for everything a browser can send. Limits keep prompts small and abuse cheap. */

export const LEADER_NAME_MAX = 80;
export const DECISION_MIN = 3;
export const DECISION_MAX = 600;

export const CreateSessionInput = z.object({
  leaderName: z
    .string()
    .trim()
    .min(2, "Enter a name.")
    .max(LEADER_NAME_MAX, `Keep it under ${LEADER_NAME_MAX} characters.`)
    .regex(/^[\p{L}\p{M}\s.'’\-&,]+$/u, "Use letters only, e.g. Tim Cook."),
});

export const ChooseMomentInput = z.object({
  turningPointId: z.string().min(1).max(16),
});

export const DecisionInput = z.object({
  roundIndex: z.number().int().min(0).max(50),
  decision: z
    .string()
    .trim()
    .min(DECISION_MIN, "Tell us a bit more about what you would do.")
    .max(DECISION_MAX, `Keep it under ${DECISION_MAX} characters.`),
});

export const ShareInput = z.object({
  shared: z.boolean(),
});

/** Session ids are UUIDs; reject anything else before it reaches a DB key. */
export const SessionIdParam = z.uuid();
