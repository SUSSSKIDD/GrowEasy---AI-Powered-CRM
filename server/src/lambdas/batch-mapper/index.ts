import { getAiProvider } from "../../services/ai/ai-provider.factory";
import { parseAiJson, validateAndNormalizeBatch } from "../../services/ai/response-validator";
import { getDynamoItem, updateDynamoItem, putDynamoItem } from "../../services/aws/dynamodb.service";
import { saveS3Json, getS3ObjectStream } from "../../services/aws/s3.service";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";
import { retryWithBackoff } from "../../utils/retry";
import { RawCsvRow } from "../../types/crm-record";

interface SQSEvent {
  Records: Array<{
    body: string;
  }>;
}

interface SQSMessageBody {
  jobId: string;
  batchIndex: number;
  totalBatches: number;
  headers: string[];
  rows: RawCsvRow[];
}

export async function handler(event: SQSEvent): Promise<void> {
  for (const record of event.Records) {
    let body: SQSMessageBody;
    try {
      body = JSON.parse(record.body) as SQSMessageBody;
    } catch (err) {
      logger.error({ body: record.body, err }, "Failed to parse SQS message body");
      continue;
    }

    const { jobId, batchIndex, totalBatches, headers, rows } = body;
    logger.info({ jobId, batchIndex }, "Processing batch mapper task");

    try {
      // 1. Idempotency Check: check if this batch is already processed
      const existingBatch = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, `BATCH#${batchIndex}`);
      if (existingBatch && existingBatch.status === "COMPLETED") {
        logger.info({ jobId, batchIndex }, "Batch already completed. Skipping duplicate execution.");
        continue;
      }

      // 2. Map fields using the AI Provider wrapper inside retry helper
      const aiProvider = getAiProvider();
      const rawAiText = await retryWithBackoff(
        async () => {
          return await aiProvider.mapBatch(headers, rows, {
            jobId,
            batchIndex,
            totalBatchesInJob: totalBatches,
          });
        },
        { retries: 3, minTimeoutMs: 20000 }
      );

      // 3. Parse and Validate
      const parsedJson = parseAiJson(rawAiText);
      const validationResult = validateAndNormalizeBatch(parsedJson, rows);

      // 4. Save individual batch result to S3
      const batchResultKey = `results/${jobId}/batch-${batchIndex}.json`;
      await saveS3Json(env.S3_RESULTS_BUCKET, batchResultKey, validationResult);

      // 5. Save batch state in DynamoDB
      await putDynamoItem(env.DYNAMODB_TABLE_NAME, {
        PK: `JOB#${jobId}`,
        SK: `BATCH#${batchIndex}`,
        status: "COMPLETED",
        importedCount: validationResult.imported.length,
        skippedCount: validationResult.skipped.length,
        updatedAt: new Date().toISOString(),
      });

      // 6. Atomically update job metadata status in DynamoDB
      await updateDynamoItem(
        env.DYNAMODB_TABLE_NAME,
        `JOB#${jobId}`,
        "METADATA",
        "ADD doneBatches :incVal, processedRows :rowsCount SET updatedAt = :now",
        {},
        {
          ":incVal": 1,
          ":rowsCount": rows.length,
          ":now": new Date().toISOString(),
        }
      );

      // 7. Check if Job is fully completed to finalize
      const metadata = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, "METADATA");
      if (metadata && metadata.doneBatches === metadata.totalBatches) {
        logger.info({ jobId }, "All batches completed. Compiling final results...");
        await compileFinalResults(jobId, metadata.totalBatches, metadata.totalRows);
      }
    } catch (error) {
      logger.error({ jobId, batchIndex, error: (error as Error).message }, "Error processing batch mapper task");
      
      // Update batch status to FAILED in DB
      await putDynamoItem(env.DYNAMODB_TABLE_NAME, {
        PK: `JOB#${jobId}`,
        SK: `BATCH#${batchIndex}`,
        status: "FAILED",
        error: (error as Error).message,
        updatedAt: new Date().toISOString(),
      }).catch((dbErr) => {
        logger.error({ jobId, batchIndex, dbErr }, "Failed to write failed status to DynamoDB");
      });

      // Update metadata status to done_with_errors if last batch
      const metadata = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, "METADATA");
      if (metadata) {
        const nextDone = metadata.doneBatches + 1;
        if (nextDone === metadata.totalBatches) {
          await updateDynamoItem(
            env.DYNAMODB_TABLE_NAME,
            `JOB#${jobId}`,
            "METADATA",
            "SET doneBatches = doneBatches + :incVal, #statusAttr = :newStatus, updatedAt = :now",
            {
              "#statusAttr": "status",
            },
            {
              ":incVal": 1,
              ":newStatus": "done_with_errors",
              ":now": new Date().toISOString(),
            }
          ).catch((dbErr) => {
            logger.error({ jobId, dbErr }, "Failed to update metadata doneBatches on error");
          });
        }
      }

      throw error;
    }
  }
}

async function compileFinalResults(jobId: string, totalBatches: number, totalRows: number): Promise<void> {
  const finalImported: any[] = [];
  const finalSkipped: any[] = [];

  for (let i = 0; i < totalBatches; i++) {
    const key = `results/${jobId}/batch-${i}.json`;
    try {
      const stream = await getS3ObjectStream(env.S3_RESULTS_BUCKET, key);
      if (stream) {
        // Read stream into buffer
        const chunks: Buffer[] = [];
        for await (const chunk of stream as any) {
          chunks.push(Buffer.from(chunk));
        }
        const fileContent = Buffer.concat(chunks).toString("utf-8");
        const batchData = JSON.parse(fileContent);
        finalImported.push(...(batchData.imported || []));
        finalSkipped.push(...(batchData.skipped || []));
      }
    } catch (err) {
      logger.error({ jobId, batchIndex: i, err }, "Failed to read/parse batch result from S3 during consolidation");
    }
  }

  // Save merged JSON output
  await saveS3Json(env.S3_RESULTS_BUCKET, `results/${jobId}/final.json`, {
    jobId,
    summary: {
      totalRows,
      totalImported: finalImported.length,
      totalSkipped: finalSkipped.length,
    },
    records: finalImported,
    skipped: finalSkipped,
  });

  // Update status in DynamoDB to done
  await updateDynamoItem(
    env.DYNAMODB_TABLE_NAME,
    `JOB#${jobId}`,
    "METADATA",
    "SET #statusAttr = :newStatus, updatedAt = :now",
    {
      "#statusAttr": "status", // status is a DynamoDB reserved keyword, so we use expression name mapping
    },
    {
      ":newStatus": "done",
      ":now": new Date().toISOString(),
    }
  );

  logger.info({ jobId }, "Job finalized and merged successfully.");
}
