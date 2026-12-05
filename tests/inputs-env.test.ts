import { describe, expect, it } from "vitest";
import { CreateSessionInput, DecisionInput, SessionIdParam } from "@/domain/inputs";
import { loadEnv } from "@/server/env";

describe("API input validation", () => {
  it.each(["Tim Cook", "Indra Nooyi", "Jean-Marc O'Neil", "Ma Huateng", "Ренат Ахметов", "Procter & Gamble"])(
    "accepts leader name %s",
    (leaderName) => expect(CreateSessionInput.safeParse({ leaderName }).success).toBe(true),
  );

  it.each(["", " ", "x", "<script>", "Tim Cook; DROP TABLE", "a".repeat(81), "OWNER#123"])(
    "rejects leader name %j",
    (leaderName) => expect(CreateSessionInput.safeParse({ leaderName }).success).toBe(false),
  );

  it("trims names and decisions", () => {
    expect(CreateSessionInput.parse({ leaderName: "  Tim Cook  " }).leaderName).toBe("Tim Cook");
    expect(DecisionInput.parse({ roundIndex: 0, decision: "  Invest  " }).decision).toBe("Invest");
  });

  it("bounds decisions", () => {
    expect(DecisionInput.safeParse({ roundIndex: 0, decision: "ok" }).success).toBe(false);
    expect(DecisionInput.safeParse({ roundIndex: 0, decision: "x".repeat(601) }).success).toBe(false);
    expect(DecisionInput.safeParse({ roundIndex: -1, decision: "Invest" }).success).toBe(false);
    expect(DecisionInput.safeParse({ roundIndex: 0.5, decision: "Invest" }).success).toBe(false);
  });

  it("only accepts UUID session ids (they become DynamoDB keys)", () => {
    expect(SessionIdParam.safeParse("00000000-0000-4000-8000-000000000001").success).toBe(true);
    expect(SessionIdParam.safeParse("../etc").success).toBe(false);
    expect(SessionIdParam.safeParse("abc#META").success).toBe(false);
  });
});

describe("environment resolution", () => {
  it("defaults to mock AI + memory DB with no configuration", () => {
    const env = loadEnv({});
    expect(env).toMatchObject({
      aiProvider: "mock",
      dbProvider: "memory",
      MAX_ROUNDS: 3,
      GEMINI_MODEL: "gemini-3.5-flash",
      GEMINI_FALLBACK_MODELS: ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"],
    });
    expect(loadEnv({ GEMINI_FALLBACK_MODELS: "none" }).GEMINI_FALLBACK_MODELS).toEqual([]);
    expect(loadEnv({ GEMINI_FALLBACK_MODELS: " a-model , b-model ," }).GEMINI_FALLBACK_MODELS).toEqual(["a-model", "b-model"]);
  });

  it("switches to real providers when credentials are present", () => {
    const env = loadEnv({ GEMINI_API_KEY: "k", DDB_ACCESS_KEY_ID: "a", DDB_SECRET_ACCESS_KEY: "s" });
    expect(env).toMatchObject({ aiProvider: "gemini", dbProvider: "dynamo" });
  });

  it("treats empty strings as unset", () => {
    expect(loadEnv({ GEMINI_API_KEY: "", DDB_ENDPOINT: "" })).toMatchObject({ aiProvider: "mock", dbProvider: "memory" });
  });

  it("refuses silent demo fallbacks on a hosted (Vercel) deploy", () => {
    expect(() => loadEnv({ VERCEL: "1", DDB_ACCESS_KEY_ID: "a", DDB_SECRET_ACCESS_KEY: "s" })).toThrow(/GEMINI_API_KEY/);
    expect(() => loadEnv({ VERCEL: "1", GEMINI_API_KEY: "k" })).toThrow(/DDB_ACCESS_KEY_ID/);
    expect(loadEnv({ VERCEL: "1", AI_PROVIDER: "mock", DB_PROVIDER: "memory" })).toMatchObject({
      aiProvider: "mock",
      dbProvider: "memory",
    });
  });

  it("fails fast on contradictory config", () => {
    expect(() => loadEnv({ AI_PROVIDER: "gemini" })).toThrow(/GEMINI_API_KEY/);
    expect(() => loadEnv({ MAX_ROUNDS: "99" })).toThrow(/MAX_ROUNDS/);
  });
});
