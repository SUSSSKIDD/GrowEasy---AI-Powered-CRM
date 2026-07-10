import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  
  // AWS / LocalStack
  AWS_REGION: z.string().default("ap-south-1"),
  AWS_ACCESS_KEY_ID: z.string().default("test"),
  AWS_SECRET_ACCESS_KEY: z.string().default("test"),
  AWS_ENDPOINT_URL: z.string().optional(),
  
  // S3 / SQS / DynamoDB Resources
  S3_UPLOAD_BUCKET: z.string().default("csv-importer-raw-uploads"),
  S3_RESULTS_BUCKET: z.string().default("csv-importer-results"),
  SQS_BATCH_QUEUE_URL: z.string().default("http://sqs.ap-south-1.localhost.localstack.cloud:4566/000000000000/csv-batch-queue"),
  DYNAMODB_TABLE_NAME: z.string().default("csv-importer-jobs"),
  
  // Processing
  BATCH_SIZE: z.coerce.number().default(30),
  MAX_CONCURRENCY: z.coerce.number().default(5),
  
  // AI Provider Selection
  AI_PROVIDER: z.enum(["openai", "gemini", "grok", "openrouter"]).default("openai"),
  
  // Provider API Keys
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GROK_API_KEY: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  
  // Provider Specific Models
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  GEMINI_MODEL: z.string().default("gemini-1.5-flash"),
  GROK_MODEL: z.string().default("grok-2"),
  OPENROUTER_MODEL: z.string().default("meta-llama/llama-3.1-8b-instruct:free"),
});

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment configuration:", JSON.stringify(parsed.error.format(), null, 2));
  process.exit(1);
}

export const env = parsed.data;
