import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { AppError } from "@/domain/errors";
import { toSummary, type Session, type SessionSummary } from "@/domain/types";
import type { RateLimiter, SessionRepository } from "./repo";
import { GSI1, SUMMARY_ATTRIBUTES, TTL_ATTRIBUTE } from "./table";

export interface DynamoConfig {
  tableName: string;
  region: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export function createDocumentClient(cfg: DynamoConfig): DynamoDBDocumentClient {
  const credentials =
    cfg.accessKeyId && cfg.secretAccessKey
      ? { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }
      : cfg.endpoint
        ? { accessKeyId: "local", secretAccessKey: "local" } // DynamoDB Local accepts anything
        : undefined; // fall back to the default AWS provider chain
  const client = new DynamoDBClient({
    region: cfg.region,
    endpoint: cfg.endpoint,
    credentials,
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 2_000, requestTimeout: 5_000 },
  });
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: { removeUndefinedValues: true },
  });
}

const sessionKey = (id: string) => ({ PK: `SESSION#${id}`, SK: "META" });

/** By name, not instanceof: robust to duplicated SDK copies across bundles. */
const isConditionalCheckFailed = (e: unknown) =>
  (e as { name?: unknown })?.name === "ConditionalCheckFailedException";

type SessionItem = Session & Record<string, unknown>;

function toItem(session: Session): SessionItem {
  const summary = toSummary(session);
  return {
    ...sessionKey(session.id),
    GSI1PK: `OWNER#${session.ownerId}`,
    GSI1SK: session.updatedAt,
    entity: "Session",
    ...session,
    // Denormalized for the GSI1 INCLUDE projection.
    leaderName: summary.leaderName,
    company: summary.company,
    momentTitle: summary.momentTitle,
    roundsPlayed: summary.roundsPlayed,
  };
}

function fromItem(item: Record<string, unknown>): Session {
  const s = item as SessionItem;
  return {
    id: s.id,
    ownerId: s.ownerId,
    leader: s.leader,
    turningPoints: s.turningPoints,
    chosenTurningPointId: s.chosenTurningPointId,
    rounds: s.rounds,
    maxRounds: s.maxRounds,
    status: s.status,
    realityCheck: s.realityCheck,
    shared: s.shared,
    version: s.version,
    busyUntil: s.busyUntil,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

export class DynamoSessionRepository implements SessionRepository {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async get(id: string, opts: { consistent?: boolean } = {}): Promise<Session | undefined> {
    const res = await this.doc.send(
      new GetCommand({ TableName: this.tableName, Key: sessionKey(id), ConsistentRead: opts.consistent ?? true }),
    );
    return res.Item ? fromItem(res.Item) : undefined;
  }

  async save(session: Session, expectedVersion: number): Promise<void> {
    try {
      await this.doc.send(
        new PutCommand({
          TableName: this.tableName,
          Item: toItem(session),
          ...(expectedVersion === 0
            ? { ConditionExpression: "attribute_not_exists(PK)" }
            : {
                ConditionExpression: "#v = :expected",
                ExpressionAttributeNames: { "#v": "version" },
                ExpressionAttributeValues: { ":expected": expectedVersion },
              }),
        }),
      );
    } catch (e) {
      if (isConditionalCheckFailed(e)) {
        throw new AppError("CONFLICT", "This story was updated elsewhere. Reload to continue.", { cause: e });
      }
      throw e;
    }
  }

  async listByOwner(ownerId: string, limit: number): Promise<SessionSummary[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: GSI1,
        KeyConditionExpression: "GSI1PK = :pk",
        ExpressionAttributeValues: { ":pk": `OWNER#${ownerId}` },
        ScanIndexForward: false,
        Limit: limit,
      }),
    );
    return (res.Items ?? []).map((item) => {
      const picked = Object.fromEntries(SUMMARY_ATTRIBUTES.map((k) => [k, item[k]]));
      return picked as unknown as SessionSummary;
    });
  }

  async delete(id: string, ownerId: string): Promise<void> {
    try {
      await this.doc.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: sessionKey(id),
          ConditionExpression: "ownerId = :owner",
          ExpressionAttributeValues: { ":owner": ownerId },
        }),
      );
    } catch (e) {
      if (isConditionalCheckFailed(e)) return; // not yours / already gone
      throw e;
    }
  }
}

export class DynamoRateLimiter implements RateLimiter {
  constructor(
    private readonly doc: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<boolean> {
    const nowSec = Math.floor(Date.now() / 1000);
    const window = Math.floor(nowSec / windowSeconds);
    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: { PK: `RATE#${key}`, SK: `W#${window}` },
          UpdateExpression: "ADD #c :one SET #ttl = if_not_exists(#ttl, :exp)",
          ConditionExpression: "attribute_not_exists(#c) OR #c < :limit",
          ExpressionAttributeNames: { "#c": "count", "#ttl": TTL_ATTRIBUTE },
          ExpressionAttributeValues: {
            ":one": 1,
            ":limit": limit,
            ":exp": (window + 1) * windowSeconds + 3600,
          },
        }),
      );
      return true;
    } catch (e) {
      if (isConditionalCheckFailed(e)) return false;
      throw e;
    }
  }
}
