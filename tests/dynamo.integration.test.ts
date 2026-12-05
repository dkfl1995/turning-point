/**
 * Runs the repository against a real DynamoDB engine (DynamoDB Local).
 * Skipped unless DDB_TEST_ENDPOINT is set, e.g.
 *
 *   npm run db:local && DDB_TEST_ENDPOINT=http://localhost:8000 npm test
 *
 * CI runs it with a dynamodb-local service container.
 */
import { CreateTableCommand, DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MockStoryEngine } from "@/ai/mock";
import { createDocumentClient, DynamoRateLimiter, DynamoSessionRepository } from "@/db/dynamo";
import { tableDefinition } from "@/db/table";
import { AppError } from "@/domain/errors";
import { toSummary } from "@/domain/types";
import { makeGame, OTHER, OWNER } from "./helpers";

const endpoint = process.env.DDB_TEST_ENDPOINT;
const tableName = `turning-point-test-${process.pid}`;

describe.skipIf(!endpoint)("DynamoDB repository (integration)", () => {
  const doc = createDocumentClient({ tableName, region: "us-east-1", endpoint });
  const repo = new DynamoSessionRepository(doc, tableName);
  const limiter = new DynamoRateLimiter(doc, tableName);

  beforeAll(async () => {
    await doc.send(new CreateTableCommand(tableDefinition(tableName)));
  });

  afterAll(async () => {
    await doc.send(new DeleteTableCommand({ TableName: tableName }));
  });

  it("round-trips a full story through the real engine", async () => {
    const { game } = makeGame({ repo, limiter });
    const s = await game.createSession(OWNER, "Tim Cook");
    await game.chooseMoment(s.id, OWNER, "tp1");
    await game.decide(s.id, OWNER, 0, "Invest in the product");
    await game.decide(s.id, OWNER, 1, "Hold steady");
    const done = await game.decide(s.id, OWNER, 2, "Expand abroad");

    const stored = await repo.get(s.id);
    expect(stored).toEqual(done);
    expect(stored?.status).toBe("finished");
  });

  it("enforces optimistic locking with a condition expression", async () => {
    const { game } = makeGame({ repo, limiter });
    const s = await game.createSession(OWNER, "Satya Nadella");
    // Creating the same id twice must fail (attribute_not_exists).
    await expect(repo.save(s, 0)).rejects.toSatisfy((e) => e instanceof AppError && e.code === "CONFLICT");
    // Stale version must fail.
    await game.chooseMoment(s.id, OWNER, "tp1");
    await expect(repo.save({ ...s, shared: true }, s.version)).rejects.toSatisfy(
      (e) => e instanceof AppError && e.code === "CONFLICT",
    );
  });

  it("lets only one of two simultaneous submits call the AI (lease via conditional write)", async () => {
    const engine = new MockStoryEngine();
    const { game } = makeGame({ repo, limiter, engine });
    const s = await game.createSession(OWNER, "Mary Barra");
    await game.chooseMoment(s.id, OWNER, "tp1");
    const advance = vi.spyOn(engine, "advance");

    const results = await Promise.allSettled([
      game.decide(s.id, OWNER, 0, "Recall every car"),
      game.decide(s.id, OWNER, 0, "Recall every car"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(advance).toHaveBeenCalledTimes(1);

    const stored = await repo.get(s.id);
    expect(stored?.rounds).toHaveLength(2);
    expect(stored?.busyUntil).toBeUndefined();
  });

  it("lists by owner through GSI1, newest first, with only summary attributes", async () => {
    const { game } = makeGame({ repo, limiter });
    const owner = "33333333-3333-4333-8333-333333333333";
    const a = await game.createSession(owner, "Indra Nooyi");
    const b = await game.createSession(owner, "Reed Hastings");
    await game.createSession(OTHER, "Jeff Bezos");
    await game.chooseMoment(a.id, owner, "tp2");

    const list = await repo.listByOwner(owner, 10);
    expect(list.map((x) => x.id)).toEqual([a.id, b.id]);
    expect(list[0]).toMatchObject({ leaderName: "Indra Nooyi", status: "deciding", roundsPlayed: 0, maxRounds: 3 });
    // Same summary as the domain computes (the in-memory adapter), values included.
    expect(list[0]).toStrictEqual(toSummary((await repo.get(a.id))!));
    expect(list[0].company).toBe("Indra Industries");
  });

  it("deletes only when the caller owns the story", async () => {
    const { game } = makeGame({ repo, limiter });
    const s = await game.createSession(OWNER, "Howard Schultz");
    await repo.delete(s.id, OTHER);
    expect(await repo.get(s.id)).toBeDefined();
    await repo.delete(s.id, OWNER);
    expect(await repo.get(s.id)).toBeUndefined();
  });

  it("rate limiter counts atomically and stops at the limit", async () => {
    const key = `test-${Date.now()}`;
    const results = await Promise.all(Array.from({ length: 8 }, () => limiter.consume(key, 5, 3600)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });
});
