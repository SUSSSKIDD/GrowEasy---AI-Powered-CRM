import { Request, Response, NextFunction } from "express";
import { generatePresignedUploadUrl } from "../services/aws/s3.service";
import { putDynamoItem } from "../services/aws/dynamodb.service";
import { env } from "../config/env";
import { logger } from "../utils/logger";

export async function getPresignedUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const jobId = `job_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const key = `raw-uploads/${jobId}.csv`;

  logger.info({ jobId, key }, "Generating presigned S3 upload URL");

  try {
    const uploadUrl = await generatePresignedUploadUrl(key);

    // Seed the metadata record inside DynamoDB with status: uploading
    await putDynamoItem(env.DYNAMODB_TABLE_NAME, {
      PK: `JOB#${jobId}`,
      SK: "METADATA",
      jobId,
      status: "uploading",
      filename: req.query.filename as string || "leads.csv",
      createdAt: new Date().toISOString(),
    });

    res.status(200).json({
      uploadUrl,
      fileId: jobId,
      jobId,
    });
  } catch (error) {
    logger.error({ jobId, error: (error as Error).message }, "Error generating presigned URL");
    next(error);
  }
}
