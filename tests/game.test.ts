import { describe, expect, it, vi } from "vitest";
import { MockStoryEngine } from "@/ai/mock";
import { AppError } from "@/domain/errors";
import { toDTO } from "@/domain/types";
import { makeGame, OTHER, OWNER } from "./helpers";

async function expectCode(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

describe("GameService: happy path", () => {
  it("plays a full story: create -> choose -> 3 decisions -> reality check", async () => {
    const { game } = makeGame();

    const created = await game.createSession(OWNER, "tim cook");
    expect(created.status).toBe("choosing");
    expect(created.leader.name).toBe("Tim Cook");
    expect(created.turningPoints).toHaveLength(3);
    expect(created.turningPoints.map((t) => t.id)).toEqual(["tp1", "tp2", "tp3"]);
    expect(created.version).toBe(1);

    const chosen = await game.chooseMoment(created.id, OWNER, "tp2");
    expect(chosen.status).toBe("deciding");
    expect(chosen.chosenTurningPointId).toBe("tp2");
    expect(chosen.rounds).toHaveLength(1);
    expect(chosen.rounds[0].decision).toBeUndefined();

    const r1 = await game.decide(created.id, OWNER, 0, "Invest everything in the new product");
    expect(r1.status).toBe("deciding");
    expect(r1.rounds).toHaveLength(2);
    expect(r1.rounds[0].outcome?.headline).toContain("Goes All In");
    expect(r1.rounds[1].decision).toBeUndefined();

    const r2 = await game.decide(created.id, OWNER, 1, "Wait and see");
    expect(r2.rounds).toHaveLength(3);

    const done = await game.decide(created.id, OWNER, 2, "Expand into Asia");
    expect(done.status).toBe("finished");
    expect(done.rounds).toHaveLength(3);
    expect(done.rounds.every((r) => r.decision && r.outcome)).toBe(true);
    expect(done.realityCheck?.alignmentScore).toBe(64);
    expect(done.version).toBe(9); // each AI step: claim + result

    // Persisted, not just returned.
    const reloaded = await game.getOwned(created.id, OWNER);
    expect(reloaded).toEqual(done);
  });

  it("lists only the caller's stories, newest first, as summaries", async () => {
    const { game } = makeGame();
    const a = await game.createSession(OWNER, "Satya Nadella");
    const b = await game.createSession(OWNER, "Indra Nooyi");
    await game.createSession(OTHER, "Jeff Bezos");
    await game.chooseMoment(a.id, OWNER, "tp1"); // a becomes most recent

    const list = await game.list(OWNER);
    expect(list.map((s) => s.id)).toEqual([a.id, b.id]);
    expect(list[0]).toMatchObject({ leaderName: "Satya Nadella", status: "deciding", roundsPlayed: 0, maxRounds: 3 });
    expect(list[0].momentTitle).toBeDefined();
    expect(list[1].momentTitle).toBeUndefined();
  });

  it("respects configured maxRounds", async () => {
    const { game } = makeGame({ config: { maxRounds: 1 } });
    const s = await game.createSession(OWNER, "Reed Hastings");
    await game.chooseMoment(s.id, OWNER, "tp1");
    const done = await game.decide(s.id, OWNER, 0, "Launch streaming now");
    expect(done.status).toBe("finished");
    expect(done.rounds).toHaveLength(1);
  });
});

describe("GameService: invariants and failure modes", () => {
  it("rejects unknown leaders without saving anything", async () => {
    const { game } = makeGame();
    await expectCode(game.createSession(OWNER, "Nobody Special"), "UNKNOWN_LEADER");
    expect(await game.list(OWNER)).toEqual([]);
  });

  it("rejects a 'recognized' answer with too few turning points", async () => {
    const engine = new MockStoryEngine();
    vi.spyOn(engine, "suggestTurningPoints").mockResolvedValue({
      recognized: true,
      reason: "",
      leader: { name: "X", company: "Y", role: "CEO", summary: "" },
      turningPoints: [{ title: "Only one", year: "2000", teaser: "..." }],
    });
    const { game } = makeGame({ engine });
    await expectCode(game.createSession(OWNER, "X"), "UNKNOWN_LEADER");
  });

  it("hides other people's stories (404, not 403)", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await expectCode(game.getOwned(s.id, OTHER), "NOT_FOUND");
    await expectCode(game.chooseMoment(s.id, OTHER, "tp1"), "NOT_FOUND");
    await expectCode(game.setShared(s.id, OTHER, true), "NOT_FOUND");
    await expectCode(game.delete(s.id, OTHER), "NOT_FOUND");
  });

  it("enforces the state machine", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await expectCode(game.decide(s.id, OWNER, 0, "Too early"), "CONFLICT");
    await expectCode(game.chooseMoment(s.id, OWNER, "tp9"), "VALIDATION");
    await game.chooseMoment(s.id, OWNER, "tp1");
    await expectCode(game.chooseMoment(s.id, OWNER, "tp2"), "CONFLICT");
  });

  it("treats a duplicate submit for an already-played round as a conflict", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    await game.decide(s.id, OWNER, 0, "Invest");
    await expectCode(game.decide(s.id, OWNER, 0, "Invest"), "CONFLICT");
    const after = await game.getOwned(s.id, OWNER);
    expect(after.rounds).toHaveLength(2); // round 2 was not played with the duplicate text
  });

  it("rejects decisions once the story is finished", async () => {
    const { game } = makeGame({ config: { maxRounds: 1 } });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    await game.decide(s.id, OWNER, 0, "Invest");
    await expectCode(game.decide(s.id, OWNER, 1, "One more"), "CONFLICT");
  });

  it("leaves the story untouched when the AI fails mid-round", async () => {
    const engine = new MockStoryEngine();
    const { game } = makeGame({ engine });
    const s = await game.createSession(OWNER, "Tim Cook");
    const chosen = await game.chooseMoment(s.id, OWNER, "tp1");
    vi.spyOn(engine, "advance").mockRejectedValueOnce(new AppError("AI_UNAVAILABLE", "down"));

    await expectCode(game.decide(s.id, OWNER, 0, "Invest"), "AI_UNAVAILABLE");
    // Same story (only the lock version moved), and the AI-step lease is released.
    const after = await game.getOwned(s.id, OWNER);
    expect(after.busyUntil).toBeUndefined();
    expect({ ...after, version: chosen.version }).toEqual(chosen);

    // and the same round can simply be retried
    const retried = await game.decide(s.id, OWNER, 0, "Invest");
    expect(retried.rounds).toHaveLength(2);
  });

  it("detects concurrent writes with optimistic locking", async () => {
    const { game, repo } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    const stale = await repo.get(s.id);
    await game.decide(s.id, OWNER, 0, "Invest"); // someone else wins the race

    await expect(repo.save({ ...stale!, shared: true }, stale!.version)).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "CONFLICT",
    );
  });

  it("clamps and rounds the alignment score from the model", async () => {
    const engine = new MockStoryEngine();
    vi.spyOn(engine, "conclude").mockImplementation(async (ctx) => {
      const real = await new MockStoryEngine().conclude(ctx);
      return { ...real, realityCheck: { ...real.realityCheck, alignmentScore: 140.6 } };
    });
    const { game } = makeGame({ engine, config: { maxRounds: 1 } });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    const done = await game.decide(s.id, OWNER, 0, "Invest");
    expect(done.realityCheck?.alignmentScore).toBe(100);
  });
});

describe("GameService: duplicate submits", () => {
  it("runs one AI call when the same decision is submitted twice at once", async () => {
    const engine = new MockStoryEngine();
    const { game } = makeGame({ engine });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    const advance = vi.spyOn(engine, "advance");

    const results = await Promise.allSettled([
      game.decide(s.id, OWNER, 0, "Invest"),
      game.decide(s.id, OWNER, 0, "Invest"),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toSatisfy((e) => e instanceof AppError && e.code === "CONFLICT");
    expect(advance).toHaveBeenCalledTimes(1);
    expect((await game.getOwned(s.id, OWNER)).rounds).toHaveLength(2);
  });

  it("runs one AI call when the same moment is picked twice at once", async () => {
    const engine = new MockStoryEngine();
    const { game } = makeGame({ engine });
    const s = await game.createSession(OWNER, "Tim Cook");
    const open = vi.spyOn(engine, "openScenario");

    await Promise.allSettled([game.chooseMoment(s.id, OWNER, "tp1"), game.chooseMoment(s.id, OWNER, "tp1")]);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("refuses a step while another one holds the lease, without spending AI budget", async () => {
    const engine = new MockStoryEngine();
    const { game, repo } = makeGame({ engine, config: { userAiCallsPerHour: 3 } });
    const s = await game.createSession(OWNER, "Tim Cook");
    const chosen = await game.chooseMoment(s.id, OWNER, "tp1");
    await repo.save({ ...chosen, busyUntil: "2999-01-01T00:00:00.000Z", version: chosen.version + 1 }, chosen.version);
    const advance = vi.spyOn(engine, "advance");

    await expectCode(game.decide(s.id, OWNER, 0, "Invest"), "CONFLICT");
    expect(advance).not.toHaveBeenCalled();
  });

  it("lets the step run again once a stale lease (function died mid-step) has expired", async () => {
    const { game, repo } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    const chosen = await game.chooseMoment(s.id, OWNER, "tp1");
    await repo.save({ ...chosen, busyUntil: "2000-01-01T00:00:00.000Z", version: chosen.version + 1 }, chosen.version);

    const played = await game.decide(s.id, OWNER, 0, "Invest");
    expect(played.rounds).toHaveLength(2);
    expect(played.busyUntil).toBeUndefined();
  });

  it("releases the lease when the AI budget is spent", async () => {
    const { game } = makeGame({ config: { userAiCallsPerHour: 2 } });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");

    await expectCode(game.decide(s.id, OWNER, 0, "Invest"), "RATE_LIMITED");
    expect((await game.getOwned(s.id, OWNER)).busyUntil).toBeUndefined();
  });
});

describe("GameService: AI budget", () => {
  it("rate-limits AI calls per user before calling the model", async () => {
    const engine = new MockStoryEngine();
    const spy = vi.spyOn(engine, "suggestTurningPoints");
    const { game } = makeGame({ engine, config: { userAiCallsPerHour: 2 } });
    await game.createSession(OWNER, "A Leader");
    await game.createSession(OWNER, "B Leader");
    await expectCode(game.createSession(OWNER, "C Leader"), "RATE_LIMITED");
    expect(spy).toHaveBeenCalledTimes(2);
    // other users are unaffected
    await expect(game.createSession(OTHER, "D Leader")).resolves.toBeDefined();
  });

  it("rate-limits per network address, so dropping the owner cookie doesn't reset it", async () => {
    const { game } = makeGame({ config: { userAiCallsPerHour: 100, ipAiCallsPerHour: 2 } });
    // A script that discards cookies gets a fresh owner id on every request.
    await game.createSession(crypto.randomUUID(), "A Leader", "ip-1");
    await game.createSession(crypto.randomUUID(), "B Leader", "ip-1");
    await expectCode(game.createSession(crypto.randomUUID(), "C Leader", "ip-1"), "RATE_LIMITED");
    await expect(game.createSession(crypto.randomUUID(), "D Leader", "ip-2")).resolves.toBeDefined();
  });

  it("enforces a global daily cap across users", async () => {
    const { game } = makeGame({ config: { globalAiCallsPerDay: 1 } });
    await game.createSession(OWNER, "A Leader");
    await expectCode(game.createSession(OTHER, "B Leader"), "RATE_LIMITED");
  });

  it("does not spend budget on requests that fail validation", async () => {
    const { game } = makeGame({ config: { userAiCallsPerHour: 2 } });
    const s = await game.createSession(OWNER, "Tim Cook"); // 1
    await expectCode(game.decide(s.id, OWNER, 0, "too early"), "CONFLICT"); // free
    await expectCode(game.chooseMoment(s.id, OWNER, "nope"), "VALIDATION"); // free
    await expect(game.chooseMoment(s.id, OWNER, "tp1")).resolves.toBeDefined(); // 2
  });
});

describe("play another moment (fork)", () => {
  it("starts a fresh story for the same leader without calling the AI", async () => {
    const engine = new MockStoryEngine();
    const { game } = makeGame({ engine });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp2");
    const spy = vi.spyOn(engine, "suggestTurningPoints");

    const fork = await game.fork(s.id, OWNER);
    expect(spy).not.toHaveBeenCalled();
    expect(fork.id).not.toBe(s.id);
    expect(fork).toMatchObject({ status: "choosing", rounds: [], shared: false, leader: s.leader });
    expect(fork.turningPoints).toEqual(s.turningPoints);
    expect(fork.chosenTurningPointId).toBeUndefined();
    expect((await game.list(OWNER)).map((x) => x.id)).toContain(fork.id);
  });

  it("only forks your own stories", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await expectCode(game.fork(s.id, OTHER), "NOT_FOUND");
  });
});

describe("sharing", () => {
  it("only exposes stories the owner explicitly shared", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    await expectCode(game.getShared(s.id), "NOT_FOUND");

    const shared = await game.setShared(s.id, OWNER, true);
    expect(shared.shared).toBe(true);
    expect(shared.updatedAt).toBe(s.updatedAt); // sharing does not reorder the list
    await expect(game.getShared(s.id)).resolves.toMatchObject({ id: s.id });

    await game.setShared(s.id, OWNER, false);
    await expectCode(game.getShared(s.id), "NOT_FOUND");
  });

  it("DTOs never leak the owner id or lock version", async () => {
    const { game } = makeGame();
    const s = await game.createSession(OWNER, "Tim Cook");
    const dto = toDTO(s) as Record<string, unknown>;
    expect(dto.ownerId).toBeUndefined();
    expect(dto.version).toBeUndefined();
    expect(dto).not.toHaveProperty("busyUntil");
    expect(JSON.stringify(dto)).not.toContain(OWNER);
  });
});
