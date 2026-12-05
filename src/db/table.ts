import type { CreateTableCommandInput } from "@aws-sdk/client-dynamodb";

/**
 * Single-table design.
 *
 * | Entity        | PK                 | SK            | GSI1PK          | GSI1SK      |
 * |---------------|--------------------|---------------|-----------------|-------------|
 * | Session       | SESSION#<id>       | META          | OWNER#<ownerId> | <updatedAt> |
 * | Rate counter  | RATE#<key>         | W#<window>    | -               | -           |
 *
 * Access patterns:
 *  - get session by id                    -> GetItem(PK, SK)
 *  - list a user's sessions, newest first -> Query GSI1 (GSI1PK), ScanIndexForward=false
 *  - count AI calls in a time window      -> UpdateItem ADD with condition (atomic)
 *
 * GSI1 uses an INCLUDE projection of the summary attributes only, so listing
 * never reads the full story text (cheaper RCUs, smaller index).
 *
 * Provisioned 5/5 + GSI 5/5 keeps the table inside the AWS always-free tier
 * (25 RCU / 25 WCU per region). On-demand mode is not free-tier eligible.
 */
export const GSI1 = "GSI1";

export const SUMMARY_ATTRIBUTES = [
  "id",
  "leaderName",
  "company",
  "momentTitle",
  "status",
  "roundsPlayed",
  "maxRounds",
  "updatedAt",
] as const;

export const TTL_ATTRIBUTE = "expiresAt";

export function tableDefinition(tableName: string, capacity = 5): CreateTableCommandInput {
  const throughput = { ReadCapacityUnits: capacity, WriteCapacityUnits: capacity };
  return {
    TableName: tableName,
    BillingMode: "PROVISIONED",
    ProvisionedThroughput: throughput,
    AttributeDefinitions: [
      { AttributeName: "PK", AttributeType: "S" },
      { AttributeName: "SK", AttributeType: "S" },
      { AttributeName: "GSI1PK", AttributeType: "S" },
      { AttributeName: "GSI1SK", AttributeType: "S" },
    ],
    KeySchema: [
      { AttributeName: "PK", KeyType: "HASH" },
      { AttributeName: "SK", KeyType: "RANGE" },
    ],
    GlobalSecondaryIndexes: [
      {
        IndexName: GSI1,
        KeySchema: [
          { AttributeName: "GSI1PK", KeyType: "HASH" },
          { AttributeName: "GSI1SK", KeyType: "RANGE" },
        ],
        Projection: { ProjectionType: "INCLUDE", NonKeyAttributes: [...SUMMARY_ATTRIBUTES] },
        ProvisionedThroughput: throughput,
      },
    ],
  };
}
