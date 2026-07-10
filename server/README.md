# GrowEasy CSV Importer — Backend (`server/`)

This is the **Express + TypeScript** backend for the GrowEasy AI CSV Importer. It runs as a local HTTP gateway that orchestrates direct S3 uploads, SQS batch queuing, DynamoDB job tracking, and an in-process Lambda-style SQS worker that uses AI to map CSV rows to the GrowEasy CRM schema.

---

## Architecture

```mermaid
graph LR
    subgraph Express["Express API (port 4000)"]
        A["/api/upload/presign"] --> B["upload.controller.ts"]
        C["/api/import/start"] --> D["import.controller.ts"]
        E["/api/import/:id/status"] --> D
        F["/api/import/:id/result"] --> D
    end

    subgraph Workers["Background Worker"]
        W["sqs-worker.ts\nLong-poll loop"]
    end

    subgraph Lambdas["Lambda Handlers (in-process)"]
        L1["csv-initiator/index.ts\nParse CSV, create DDB job, enqueue SQS"]
        L2["batch-mapper/index.ts\nAI map, save S3, update DDB, finalize"]
    end

    subgraph AWS["LocalStack (port 4566)"]
        S1["S3: raw-uploads"]
        S2["S3: results"]
        Q["SQS: csv-batch-queue"]
        DLQ["SQS DLQ: csv-batch-dlq"]
        DB["DynamoDB: csv-importer-jobs"]
        Q --> DLQ
    end

    subgraph AI["AI Provider"]
        F1["ai-provider.factory.ts"]
        P1["OpenAI"]
        P2["Gemini"]
        P3["Grok"]
        P4["OpenRouter"]
        F1 --> P1 & P2 & P3 & P4
    end

    D --> L1
    L1 --> S1 & DB & Q
    W --> Q
    W --> L2
    L2 --> F1
    L2 --> S2 & DB
    B --> S1
```

---

## Project Structure

```
server/
├── src/
│   ├── app.ts                 # Express app: middleware + route mounting
│   ├── server.ts              # HTTP listen + SQS worker bootstrap + SIGTERM
│   ├── config/
│   │   └── env.ts             # Zod-validated environment config with defaults
│   ├── controllers/
│   │   ├── upload.controller.ts     # Presigned PUT URL generation
│   │   └── import.controller.ts     # startImport / getJobStatus / getJobResult
│   ├── lambdas/
│   │   ├── csv-initiator/
│   │   │   └── index.ts       # S3Event handler: stream+parse CSV → DDB → SQS
│   │   └── batch-mapper/
│   │       └── index.ts       # SQSEvent handler: AI map → S3 → DDB → finalize
│   ├── middlewares/
│   │   └── error-handler.ts   # Centralized Express error handler
│   ├── routes/
│   │   ├── upload.route.ts
│   │   └── import.route.ts
│   ├── services/
│   │   ├── ai/
│   │   │   ├── ai-provider.factory.ts    # Factory: selects provider from env
│   │   │   ├── ai-provider.interface.ts  # AiProvider interface
│   │   │   ├── response-validator.ts     # parseAiJson + validateAndNormalizeBatch
│   │   │   ├── prompts/
│   │   │   │   └── system-prompt.md      # LLM system prompt
│   │   │   ├── providers/
│   │   │   │   ├── openai.provider.ts
│   │   │   │   ├── gemini.provider.ts
│   │   │   │   ├── grok.provider.ts
│   │   │   │   └── openrouter.provider.ts
│   │   │   └── schema/
│   │   │       └── crm-json-schema.ts    # JSON schema for AI structured output
│   │   ├── aws/
│   │   │   ├── s3.service.ts             # putS3Object, getS3ObjectStream, saveS3Json, presign
│   │   │   ├── sqs.service.ts            # sqsClient, sendSQSMessage
│   │   │   └── dynamodb.service.ts       # putDynamoItem, getDynamoItem, updateDynamoItem
│   │   └── jobs/
│   │       └── sqs-worker.ts             # startSqsWorker / stopSqsWorker loop
│   ├── types/
│   │   └── crm-record.ts       # Zod schemas: CrmRecordSchema, AiBatchResponseSchema
│   └── utils/
│       ├── logger.ts            # Pino logger (JSON structured)
│       ├── error.ts             # NotFoundError, ValidationError classes
│       └── retry.ts             # retryWithBackoff(fn, {retries, minTimeoutMs})
├── scripts/
│   └── localstack-init.sh      # Docker exec AWS CLI: create S3/SQS/DDB resources
├── tests/
│   └── unit/
├── docker-compose.yml           # LocalStack Pro container definition
├── .env                         # Runtime secrets (not committed)
├── jest.config.js
├── tsconfig.json
└── package.json
```

---

## Running Locally

### Prerequisites
- Docker Desktop running
- LocalStack Pro container started (see root `run-project.sh` or below)

### Start

```bash
# 1. Start LocalStack
docker-compose up -d

# 2. Provision AWS resources
chmod +x scripts/localstack-init.sh
./scripts/localstack-init.sh

# 3. Install deps + start
npm install
npm run dev
```

Server starts at **http://localhost:4000**

### Other scripts

```bash
npm run build       # Compile TypeScript to dist/
npm start           # Run compiled dist/server.js
npm test            # Run all Jest tests
npm run test:watch  # Jest watch mode
npm run test:unit   # Unit tests only
npm run test:validator  # Run src/test-validator.ts manually
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | Express server port |
| `NODE_ENV` | `development` | Environment |
| `AWS_REGION` | `ap-south-1` | AWS region |
| `AWS_ACCESS_KEY_ID` | `test` | LocalStack mock key |
| `AWS_SECRET_ACCESS_KEY` | `test` | LocalStack mock secret |
| `AWS_ENDPOINT_URL` | `http://localhost:4566` | LocalStack endpoint |
| `S3_UPLOAD_BUCKET` | `csv-importer-raw-uploads` | Raw CSV bucket |
| `S3_RESULTS_BUCKET` | `csv-importer-results` | Batch + final result bucket |
| `SQS_BATCH_QUEUE_URL` | *(LocalStack SQS URL)* | Main processing queue |
| `DYNAMODB_TABLE_NAME` | `csv-importer-jobs` | Job tracking table |
| `BATCH_SIZE` | `5` | Rows per AI call (lower = safer on rate limits) |
| `THROTTLE_DELAY_MS` | `35000` | ms pause between batches (Groq TPM safety) |
| `AI_PROVIDER` | `openai` | `openai` \| `gemini` \| `grok` \| `openrouter` |
| `OPENAI_API_KEY` | — | OpenAI secret key |
| `GEMINI_API_KEY` | — | Google AI API key |
| `GROK_API_KEY` | — | Groq API key |
| `OPENROUTER_API_KEY` | — | OpenRouter API key |
| `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model name |
| `GEMINI_MODEL` | `gemini-1.5-flash` | Gemini model name |
| `GROK_MODEL` | `qwen/qwen3-32b` | Grok/Groq model name |
| `OPENROUTER_MODEL` | `meta-llama/llama-3.1-8b-instruct:free` | OpenRouter model |

---

## API Reference

### POST `/api/upload/presign`

Generates a presigned S3 PUT URL so the browser can upload directly to S3.

**Request Body:**
```json
{ "filename": "leads.csv", "jobId": "job_1234567890" }
```

**Response `200`:**
```json
{
  "presignedUrl": "http://localhost:4566/csv-importer-raw-uploads/raw-uploads/job_1234.csv?...",
  "jobId": "job_1234567890",
  "key": "raw-uploads/job_1234567890.csv"
}
```

---

### POST `/api/import/start`

Streams the uploaded CSV from S3, parses it, writes a DynamoDB job record, and enqueues batches to SQS.

**Request Body:**
```json
{ "jobId": "job_1234567890" }
```

**Response `202`:**
```json
{ "jobId": "job_1234567890", "status": "queued" }
```

---

### GET `/api/import/:jobId/status`

Reads live job metadata from DynamoDB.

**Response `200`:**
```json
{
  "jobId": "job_1234567890",
  "status": "mapping",
  "filename": "leads.csv",
  "progress": {
    "totalRows": 50,
    "processedRows": 25,
    "batchesDone": 5,
    "batchesTotal": 10
  },
  "createdAt": "2026-07-10T09:00:00.000Z"
}
```

**Status values:**
| Value | Meaning |
|---|---|
| `uploading` | Presigned URL issued, waiting for S3 PUT |
| `queued` | Batches sent to SQS, worker not yet started |
| `mapping` | Worker is actively processing batches |
| `done` | All batches completed, final.json saved |
| `done_with_errors` | Some batches failed, partial results available |
| `failed` | CSV parsing or critical error |

---

### GET `/api/import/:jobId/result`

Only accessible when `status === "done"`. Streams `final.json` from S3.

**Response `200`:**
```json
{
  "jobId": "job_1234567890",
  "summary": {
    "totalRows": 50,
    "totalImported": 47,
    "totalSkipped": 3
  },
  "records": [
    {
      "name": "Amit Sharma",
      "email": "amit@example.com",
      "crm_status": "GOOD_LEAD_FOLLOW_UP",
      ...
    }
  ],
  "skipped": [
    {
      "rowIndex": 12,
      "reason": "no email or mobile number found",
      "raw": { "Name": "Unknown", "Phone": "" }
    }
  ]
}
```

---

## Lambda Handlers

### `csv-initiator/index.ts`

Receives an `S3Event` (or is called directly with a synthetic event from `import.controller.ts`). Responsibilities:
1. Stream the raw CSV from S3 using `getS3ObjectStream()`
2. Parse it with `csv-parse` into `rows[]` + `headers[]`
3. Write a `METADATA` record to DynamoDB with `status=mapping`
4. Slice rows into batches of `BATCH_SIZE` and send each as an SQS message

### `batch-mapper/index.ts`

Receives an `SQSEvent`. Responsibilities:
1. **Idempotency check** — if `BATCH#n` is already `COMPLETED` in DDB, skip
2. Call the configured AI provider's `mapBatch()` with retry backoff
3. Parse AI JSON response with `parseAiJson()`, validate with `validateAndNormalizeBatch()`
4. Save `batch-n.json` to S3 results bucket
5. Write `BATCH#n` record to DynamoDB as `COMPLETED`
6. Atomically increment `doneBatches` on the `METADATA` record
7. If all batches done: merge all `batch-n.json` files → save `final.json` → set `status=done`

---

## SQS Worker

`sqs-worker.ts` runs a background long-polling loop inside the Express process:

```
startSqsWorker()
  └─ while (running)
       ├─ ReceiveMessage (WaitTimeSeconds=5)
       ├─ batchMapperHandler({ Records: [{ body }] })
       ├─ DeleteMessage
       └─ sleep(THROTTLE_DELAY_MS)
```

- Started at server boot in `server.ts`
- Stopped gracefully on `SIGTERM`
- Throttle delay prevents Groq / free-tier TPM exhaustion

---

## Rate Limiting

| Layer | Config | Default |
|---|---|---|
| Express API | 100 req / 15 min / IP | `express-rate-limit` |
| AI batch throttle | pause between each batch | `THROTTLE_DELAY_MS=35000` |
| AI retry backoff | 3 retries, 20s min delay | `retryWithBackoff` |
| SQS DLQ | after 3 failed receives | `csv-batch-dlq` |

---

## Testing

```bash
npm test                  # All Jest tests
npm run test:watch        # Watch mode
npm run test:unit         # Unit tests in tests/unit/
npm run test:validator    # Run test-validator.ts (AI response validation)
```

Tests use `ts-jest` with `NODE_ENV=test`. AWS services are mocked or use LocalStack depending on test type.
