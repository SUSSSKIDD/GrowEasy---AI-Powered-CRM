import { parse } from "csv-parse";
import { getS3ObjectStream } from "../../services/aws/s3.service";
import { putDynamoItem } from "../../services/aws/dynamodb.service";
import { sendSQSMessage } from "../../services/aws/sqs.service";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

interface S3Event {
  Records: Array<{
    s3: {
      bucket: { name: string };
      object: { key: string; size: number };
    };
  }>;
}

export async function handler(event: S3Event): Promise<void> {
  for (const record of event.Records) {
    const bucket = record.s3.bucket.name;
    const key = record.s3.object.key;
    
    // Extract jobId from key: raw-uploads/{jobId}.csv
    const match = key.match(/raw-uploads\/(.+)\.csv$/);
    const jobId = match ? match[1] : `job_${Date.now()}`;

    logger.info({ jobId, bucket, key }, "Initiating CSV parsing job from S3 trigger");

    try {
      const s3Stream = await getS3ObjectStream(bucket, key);
      if (!s3Stream) {
        throw new Error(`Failed to retrieve object stream for S3 key: ${key}`);
      }

      const rows: Record<string, string>[] = [];
      let headers: string[] = [];

      const parser = (s3Stream as any).pipe(
        parse({
          columns: true, // treats first row as headers, returns objects
          skip_empty_lines: true,
          trim: true,
        })
      );

      // Extract headers from the parser properties once columns are resolved
      parser.on("headers", (headerList: string[]) => {
        headers = headerList;
      });

      for await (const row of parser) {
        rows.push(row);
      }

      const totalRows = rows.length;
      const batchSize = env.BATCH_SIZE;
      const totalBatches = Math.ceil(totalRows / batchSize);

      logger.info({ jobId, totalRows, totalBatches }, "Parsed CSV successfully. Enqueuing batches...");

      // Initialize Job Metadata in DynamoDB
      await putDynamoItem(env.DYNAMODB_TABLE_NAME, {
        PK: `JOB#${jobId}`,
        SK: "METADATA",
        jobId,
        status: totalRows === 0 ? "done" : "mapping",
        filename: key.split("/").pop() || "leads.csv",
        totalRows,
        processedRows: 0,
        totalBatches,
        doneBatches: 0,
        createdAt: new Date().toISOString(),
      });

      if (totalRows === 0) {
        logger.warn({ jobId }, "Uploaded CSV is empty. Job marked completed.");
        return;
      }

      // Slice and push batches to SQS
      for (let i = 0; i < totalBatches; i++) {
        const start = i * batchSize;
        const end = start + batchSize;
        const batchRows = rows.slice(start, end);

        const sqsMessage = {
          jobId,
          batchIndex: i,
          totalBatches,
          headers,
          rows: batchRows,
        };

        await sendSQSMessage(env.SQS_BATCH_QUEUE_URL, sqsMessage);
      }

      logger.info({ jobId, enqueuedBatches: totalBatches }, "All batches successfully enqueued to SQS.");
    } catch (error) {
      logger.error({ jobId, error: (error as Error).message }, "Error initiating CSV processing job");
      
      // Update DynamoDB job status to failed
      await putDynamoItem(env.DYNAMODB_TABLE_NAME, {
        PK: `JOB#${jobId}`,
        SK: "METADATA",
        jobId,
        status: "failed",
        error: (error as Error).message,
        updatedAt: new Date().toISOString(),
      }).catch((dbErr) => {
        logger.error({ jobId, dbErr }, "Failed to write error status to DynamoDB");
      });

      throw error;
    }
  }
}
