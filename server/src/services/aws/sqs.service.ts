import { SQSClient, SendMessageCommand } from "@aws-sdk/client-sqs";
import { env } from "../../config/env.ts";

export const sqsClient = new SQSClient({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
  endpoint: env.AWS_ENDPOINT_URL,
});

export async function sendSQSMessage(queueUrl: string, body: unknown): Promise<void> {
  const command = new SendMessageCommand({
    QueueUrl: queueUrl,
    MessageBody: JSON.stringify(body),
  });

  await sqsClient.send(command);
}
