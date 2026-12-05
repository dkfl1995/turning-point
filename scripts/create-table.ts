/**
 * Creates the DynamoDB table (idempotent) and enables TTL for rate-limit counters.
 *
 *   npm run db:create                      # uses .env.local
 *   DDB_ENDPOINT=http://localhost:8000 npm run db:create   # DynamoDB Local
 */
import { config } from "dotenv";
import {
  CreateTableCommand,
  DescribeTableCommand,
  ResourceInUseException,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import { createDocumentClient } from "../src/db/dynamo";
import { tableDefinition, TTL_ATTRIBUTE } from "../src/db/table";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  const tableName = process.env.DDB_TABLE || "turning-point";
  const region = process.env.DDB_REGION || "us-east-1";
  const endpoint = process.env.DDB_ENDPOINT || undefined;
  const capacity = Number(process.env.DDB_CAPACITY || 5);

  const doc = createDocumentClient({
    tableName,
    region,
    endpoint,
    accessKeyId: process.env.DDB_ACCESS_KEY_ID,
    secretAccessKey: process.env.DDB_SECRET_ACCESS_KEY,
  });

  console.log(`Creating table "${tableName}" in ${endpoint ?? region} (capacity ${capacity}/${capacity})…`);
  try {
    await doc.send(new CreateTableCommand(tableDefinition(tableName, capacity)));
  } catch (e) {
    if (!(e instanceof ResourceInUseException)) throw e;
    console.log("Table already exists, skipping create.");
  }
  await waitUntilTableExists({ client: doc, maxWaitTime: 120 }, { TableName: tableName });

  try {
    await doc.send(
      new UpdateTimeToLiveCommand({
        TableName: tableName,
        TimeToLiveSpecification: { AttributeName: TTL_ATTRIBUTE, Enabled: true },
      }),
    );
  } catch (e) {
    // Already enabled -> ValidationException; DynamoDB Local may not support TTL changes.
    console.log(`TTL not changed: ${(e as Error).message}`);
  }

  const { Table } = await doc.send(new DescribeTableCommand({ TableName: tableName }));
  console.log(`Ready: ${Table?.TableName} (${Table?.TableStatus}), GSIs: ${Table?.GlobalSecondaryIndexes?.map((g) => g.IndexName).join(", ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
