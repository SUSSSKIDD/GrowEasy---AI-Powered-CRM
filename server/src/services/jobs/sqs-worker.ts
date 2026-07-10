import { ReceiveMessageCommand, DeleteMessageCommand } from "@aws-sdk/client-sqs";
import { sqsClient } from "../aws/sqs.service";
import { handler as batchMapperHandler } from "../../lambdas/batch-mapper/index";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

let running = false;

export async function startSqsWorker(): Promise<void> {
  if (running) return;
  running = true;
  logger.info("📡 SQS Background Worker started, polling for batch messages...");

  while (running) {
    try {
      const response = await sqsClient.send(
        new ReceiveMessageCommand({
          QueueUrl: env.SQS_BATCH_QUEUE_URL,
          MaxNumberOfMessages: 1,
          WaitTimeSeconds: 5, // Wait up to 5s for long polling
        })
      );

      if (response.Messages && response.Messages.length > 0) {
        for (const message of response.Messages) {
          if (!message.Body) continue;

          logger.info({ messageId: message.MessageId }, "Received batch mapping task from SQS");
          
          // Trigger the batch mapper handler directly
          await batchMapperHandler({
            Records: [{ body: message.Body }],
          });

          // Delete processed message from SQS queue
          await sqsClient.send(
            new DeleteMessageCommand({
              QueueUrl: env.SQS_BATCH_QUEUE_URL,
              ReceiptHandle: message.ReceiptHandle!,
            })
          );
          
          logger.info({ messageId: message.MessageId }, "Successfully processed and deleted SQS batch task");

          // Throttling mechanism to prevent hitting low per-minute rate limits (e.g. Groq 6K/min)
          const throttleDelay = parseInt(process.env.THROTTLE_DELAY_MS || "20000", 10);
          if (throttleDelay > 0 && running) {
            logger.info(`Throttling for ${throttleDelay}ms to respect API rate limits...`);
            await new Promise((resolve) => setTimeout(resolve, throttleDelay));
          }
        }
      }
    } catch (error) {
      logger.error({ error: (error as Error).message }, "Error in SQS worker polling loop");
      // Backoff on failure
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

export function stopSqsWorker(): void {
  running = false;
  logger.info("🛑 SQS Background Worker stopped.");
}
