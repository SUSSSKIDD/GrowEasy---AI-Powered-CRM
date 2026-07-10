import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { env } from "../../config/env";

const rawClient = new DynamoDBClient({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
  endpoint: env.AWS_ENDPOINT_URL,
});

export const dynamoDocClient = DynamoDBDocumentClient.from(rawClient, {
  marshallOptions: {
    removeUndefinedValues: true,
  },
});

export async function putDynamoItem(table: string, item: Record<string, any>): Promise<void> {
  const command = new PutCommand({
    TableName: table,
    Item: item,
  });

  await dynamoDocClient.send(command);
}

export async function getDynamoItem(table: string, pk: string, sk: string): Promise<Record<string, any> | null> {
  const command = new GetCommand({
    TableName: table,
    Key: { PK: pk, SK: sk },
  });

  const response = await dynamoDocClient.send(command);
  return response.Item ?? null;
}

export async function updateDynamoItem(
  table: string,
  pk: string,
  sk: string,
  updateExpression: string,
  expressionAttributeNames: Record<string, string>,
  expressionAttributeValues: Record<string, any>
): Promise<void> {
  const hasNames = Object.keys(expressionAttributeNames).length > 0;
  
  const command = new UpdateCommand({
    TableName: table,
    Key: { PK: pk, SK: sk },
    UpdateExpression: updateExpression,
    ...(hasNames && { ExpressionAttributeNames: expressionAttributeNames }),
    ExpressionAttributeValues: expressionAttributeValues,
  });

  await dynamoDocClient.send(command);
}
