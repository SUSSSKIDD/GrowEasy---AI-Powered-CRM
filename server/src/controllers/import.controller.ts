import { Request, Response, NextFunction } from "express";
import { getDynamoItem } from "../services/aws/dynamodb.service";
import { getS3ObjectStream } from "../services/aws/s3.service";
import { env } from "../config/env";
import { logger } from "../utils/logger";
import { NotFoundError, ValidationError } from "../utils/error";
import { handler as csvInitiatorHandler } from "../lambdas/csv-initiator/index";

export async function startImport(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { jobId } = req.body;
  logger.info({ jobId }, "Starting S3 stream parsing and SQS chunking sequence");

  try {
    const metadata = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, "METADATA");
    if (!metadata) {
      throw new NotFoundError(`Import job with ID ${jobId} not found`);
    }

    // Call the csv-initiator handler directly to stream the uploaded file, split it into batches, and write to SQS
    const s3Key = `raw-uploads/${jobId}.csv`;
    await csvInitiatorHandler({
      Records: [
        {
          s3: {
            bucket: { name: env.S3_UPLOAD_BUCKET },
            object: { key: s3Key, size: 0 },
          },
        },
      ],
    });

    res.status(202).json({
      jobId,
      status: "queued",
    });
  } catch (error) {
    logger.error({ jobId, error: (error as Error).message }, "Error starting CSV import job");
    next(error);
  }
}

export async function getJobStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { jobId } = req.params;
  logger.info({ jobId }, "Retrieving job status from DynamoDB");

  try {
    const metadata = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, "METADATA");
    if (!metadata) {
      throw new NotFoundError(`Import job with ID ${jobId} not found`);
    }

    res.status(200).json({
      jobId: metadata.jobId,
      status: metadata.status,
      filename: metadata.filename,
      progress: {
        totalRows: metadata.totalRows || 0,
        processedRows: metadata.processedRows || 0,
        batchesDone: metadata.doneBatches || 0,
        batchesTotal: metadata.totalBatches || 0,
      },
      createdAt: metadata.createdAt,
    });
  } catch (error) {
    next(error);
  }
}

export async function getJobResult(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { jobId } = req.params;
  logger.info({ jobId }, "Retrieving finalized results from S3");

  try {
    const metadata = await getDynamoItem(env.DYNAMODB_TABLE_NAME, `JOB#${jobId}`, "METADATA");
    if (!metadata) {
      throw new NotFoundError(`Import job with ID ${jobId} not found`);
    }

    if (metadata.status !== "done") {
      throw new ValidationError(`Job ${jobId} is currently in state '${metadata.status}' and is not finalized yet.`);
    }

    const key = `results/${jobId}/final.json`;
    const stream = await getS3ObjectStream(env.S3_RESULTS_BUCKET, key);
    if (!stream) {
      throw new NotFoundError(`Final results for job ${jobId} could not be retrieved from S3`);
    }

    // Read S3 stream into JSON
    const chunks: Buffer[] = [];
    for await (const chunk of stream as any) {
      chunks.push(Buffer.from(chunk));
    }
    const finalData = JSON.parse(Buffer.concat(chunks).toString("utf-8"));

    res.status(200).json(finalData);
  } catch (error) {
    next(error);
  }
}
