# GrowEasy — AI-Powered CRM CSV Importer

> An enterprise-ready, event-driven pipeline that maps **any messy CSV file** (Facebook Ads exports, Google Ads sheets, Excel exports, etc.) into a unified GrowEasy CRM schema using AI — locally powered by **LocalStack**.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [System Architecture](#3-system-architecture)
4. [Data Flow — End-to-End](#4-data-flow--end-to-end)
5. [AI Provider System](#5-ai-provider-system)
6. [DynamoDB Data Model](#6-dynamodb-data-model)
7. [CRM Schema](#7-crm-schema)
8. [Project Structure](#8-project-structure)
9. [Prerequisites](#9-prerequisites)
10. [Getting Started](#10-getting-started)
11. [Environment Variables](#11-environment-variables)
12. [API Reference](#12-api-reference)
13. [Rate Limiting & Throttling](#13-rate-limiting--throttling)
14. [Testing](#14-testing)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. Project Overview

GrowEasy CSV Importer solves a common pain point in CRM workflows: incoming lead data from different marketing sources always arrives in a **different column format** with inconsistent naming, field order, and encoding.

Instead of manually writing field-mapping scripts for each source, this system uses an **LLM to intelligently infer** which column maps to which CRM field — even when headers are ambiguous, missing, or in a different language.

### Key Features

| Feature | Description |
|---|---|
| **AI-Powered Field Mapping** | LLM infers column-to-field mapping from raw CSV headers and row samples |
| **Any CSV Shape Accepted** | Works regardless of column order, naming, or extra/missing fields |
| **Pluggable AI Providers** | Switch between OpenAI, Gemini, Grok, or OpenRouter via a single env var |
| **Async Batch Processing** | Large CSVs are chunked into SQS-backed batches for sequential processing |
| **Idempotent Execution** | Each batch tracked in DynamoDB — re-runs skip already-completed batches |
| **Real-time Progress** | Frontend polls job status for live batch progress + ETA |
| **Rate Limit Safe** | Built-in retry + per-batch throttle delay respects model TPM limits |
| **LocalStack Ready** | Full AWS infrastructure (S3, SQS, DynamoDB) runs locally |
| **Tabular Preview** | Virtualized table preview of uploaded CSV before confirming import |
| **Skipped Row Tracking** | Rows without email or mobile are tracked, not silently lost |

---

## 2. Tech Stack

### Backend (`server/`)

| Layer | Technology |
|---|---|
| Runtime | Node.js 20 + TypeScript |
| API Gateway | Express.js 4 |
| Security | Helmet, CORS, express-rate-limit |
| AWS SDK | @aws-sdk/client-s3, @aws-sdk/client-sqs, @aws-sdk/client-dynamodb |
| Schema Validation | Zod |
| Logging | Pino (structured JSON logs) |
| CSV Parsing | csv-parse |
| Local AWS Infra | LocalStack Pro (Docker) |
| Testing | Jest + ts-jest |

### Frontend (`client/`)

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router, Turbopack) |
| Language | TypeScript |
| Styling | Tailwind CSS v3 |
| Animations | Framer Motion |
| Virtualization | TanStack Virtual |
| UI Components | shadcn/ui primitives (Radix UI, CVA) |
| Icons | Lucide React |

---

## 3. System Architecture

```mermaid
graph TB
    subgraph Browser["Browser — Next.js Client (port 3000)"]
        UI["Upload Page\npage.tsx"]
        FD["FileDropzone"]
        VT["VirtualizedTable"]
        AD["AnimatedDownload"]
    end

    subgraph Gateway["Express API Gateway (port 4000)"]
        UPL["/api/upload"]
        IMP["/api/import/start"]
        STA["/api/import/:id/status"]
        RES["/api/import/:id/result"]
        SQSWorker["SQS Background Worker"]
    end

    subgraph LocalStack["LocalStack — AWS Emulation (port 4566)"]
        S3U["S3: csv-importer-raw-uploads"]
        S3R["S3: csv-importer-results"]
        SQS["SQS: csv-batch-queue"]
        DLQ["SQS DLQ: csv-batch-dlq"]
        DDB["DynamoDB: csv-importer-jobs\nPK=JOB#id SK=METADATA|BATCH#n"]
        SQS -->|"maxReceive=3"| DLQ
    end

    subgraph Lambdas["Lambda Handlers (in-process)"]
        CI["csv-initiator\nParse CSV, enqueue batches"]
        BM["batch-mapper\nAI map, save results"]
    end

    subgraph AILayer["AI Provider Layer"]
        FAC["AiProvider Factory"]
        OAI["OpenAI"]
        GEM["Gemini"]
        GRK["Grok"]
        ORT["OpenRouter"]
        FAC --> OAI & GEM & GRK & ORT
    end

    FD -->|"1. Presigned URL"| UPL
    FD -->|"2. PUT CSV"| S3U
    FD -->|"3. POST /start"| IMP
    IMP --> CI
    CI --> S3U & DDB & SQS
    SQSWorker -->|"Long Poll"| SQS
    SQSWorker --> BM
    BM --> DDB & FAC & S3R
    UI -->|"Poll every 3s"| STA
    STA --> DDB
    UI -->|"Fetch results"| RES
    RES --> S3R
```

---

## 4. Data Flow — End-to-End

```mermaid
sequenceDiagram
    actor User
    participant UI as Next.js UI
    participant API as Express API (4000)
    participant S3u as S3 raw-uploads
    participant S3r as S3 results
    participant SQS as SQS Queue
    participant Worker as SQS Worker
    participant DDB as DynamoDB
    participant AI as AI Provider

    User->>UI: 1. Drop CSV file
    UI->>UI: Parse first 100 rows for preview
    UI->>UI: Display virtualized table preview

    User->>UI: 2. Click "Confirm & Map via AI"
    UI->>API: POST /api/upload/presign
    API->>S3u: Generate presigned PUT URL
    API-->>UI: presignedUrl + jobId
    UI->>S3u: PUT CSV (direct browser upload)
    UI->>API: POST /api/import/start
    API->>S3u: Stream + parse CSV
    API->>DDB: Write METADATA (status=mapping)
    loop For each batch
        API->>SQS: SendMessage (batchIndex, rows)
    end
    API-->>UI: 202 Accepted

    loop Poll every 3 seconds
        UI->>API: GET /api/import/:jobId/status
        API->>DDB: GetItem METADATA
        API-->>UI: status + progress
    end

    loop SQS Background Worker
        Worker->>SQS: ReceiveMessage (long poll)
        Worker->>DDB: Idempotency check BATCH#n
        Worker->>AI: mapBatch() with 3x retry + 20s backoff
        AI-->>Worker: JSON results array
        Worker->>Worker: validateAndNormalizeBatch()
        Worker->>S3r: Save batch-n.json
        Worker->>DDB: COMPLETED + ADD doneBatches+1
        Worker->>SQS: DeleteMessage
        Worker->>Worker: Throttle (THROTTLE_DELAY_MS)
        alt All batches done
            Worker->>S3r: Merge all batch JSONs
            Worker->>S3r: Save final.json
            Worker->>DDB: SET status=done
        end
    end

    UI->>API: GET /api/import/:jobId/result
    API->>S3r: Stream final.json
    API-->>UI: summary + records[] + skipped[]
    UI->>User: Display results + export CSV
```

---

## 5. AI Provider System

```mermaid
classDiagram
    class AiProvider {
        <<interface>>
        +mapBatch(headers, rows, context) Promise~string~
    }

    class AiProviderFactory {
        +getAiProvider() AiProvider
    }

    class OpenAiProvider {
        -client OpenAI
        -model string
        +mapBatch() Promise~string~
    }

    class GeminiProvider {
        -apiKey string
        -model string
        +mapBatch() Promise~string~
    }

    class GrokProvider {
        -client OpenAI
        -model string
        +mapBatch() Promise~string~
    }

    class OpenRouterProvider {
        -client OpenAI
        -model string
        +mapBatch() Promise~string~
    }

    class ResponseValidator {
        +parseAiJson(rawText) unknown
        +validateAndNormalizeBatch(json, rows) BatchValidationResult
    }

    AiProvider <|.. OpenAiProvider
    AiProvider <|.. GeminiProvider
    AiProvider <|.. GrokProvider
    AiProvider <|.. OpenRouterProvider
    AiProviderFactory --> AiProvider : creates
    ResponseValidator ..> BatchValidationResult : produces
```

The AI returns a strict JSON structure:

```json
{
  "results": [
    {
      "row_index": 0,
      "is_valid": true,
      "record": {
        "name": "Amit Sharma",
        "email": "amit@example.com",
        "crm_status": "GOOD_LEAD_FOLLOW_UP"
      }
    },
    {
      "row_index": 1,
      "is_valid": false,
      "skip_reason": "No email or mobile found"
    }
  ]
}
```

---

## 6. DynamoDB Data Model

```mermaid
erDiagram
    JOB_METADATA {
        string partition_key "JOB-jobId (Hash Key)"
        string sort_key "METADATA (Range Key)"
        string status "uploading | queued | mapping | done | failed"
        string filename
        number totalRows
        number processedRows
        number totalBatches
        number doneBatches
        string createdAt
    }

    BATCH_RECORD {
        string partition_key "JOB-jobId (Hash Key)"
        string sort_key "BATCH-n (Range Key)"
        string status "COMPLETED | FAILED"
        number importedCount
        number skippedCount
        string error
    }

    JOB_METADATA ||--o{ BATCH_RECORD : "tracks"
```

| Operation | Key Pattern |
|---|---|
| Create job | `PK=JOB#jobId`, `SK=METADATA` |
| Poll status | `GetItem PK=JOB#jobId SK=METADATA` |
| Mark batch done | `PutItem PK=JOB#jobId SK=BATCH#n` |
| Idempotency check | `GetItem PK=JOB#jobId SK=BATCH#n` |
| Atomic counter | `ADD doneBatches :1` expression |

---

## 7. CRM Schema

```typescript
{
  created_at: string;                   // ISO datetime or ""
  name: string;
  email: string;
  country_code: string;                 // e.g. "+91"
  mobile_without_country_code: string;
  company: string;
  city: string;
  state: string;
  country: string;
  lead_owner: string;
  crm_status: "GOOD_LEAD_FOLLOW_UP" | "DID_NOT_CONNECT" | "BAD_LEAD" | "SALE_DONE";
  crm_note: string;                     // Newlines escaped as \n
  data_source: "leads_on_demand" | "meridian_tower" | "eden_park" | "varah_swamy" | "sarjapur_plots";
  possession_time: string;
  description: string;
}
```

---

## 8. Project Structure

```
GroeEasy CSV/
├── run-project.sh              # One-shot stack boot script
├── README.md
├── system-prompt.md            # AI prompt (dev reference)
│
├── client/                     # Next.js Frontend
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx        # Main upload + progress + results page
│   │   │   ├── layout.tsx
│   │   │   └── globals.css
│   │   ├── components/
│   │   │   ├── table/VirtualizedTable.tsx
│   │   │   ├── ui/animated-download.tsx
│   │   │   ├── ui/button.tsx
│   │   │   ├── ui/hand-writing-text.tsx
│   │   │   └── upload/FileDropzone.tsx
│   │   ├── hooks/useCsvParser.ts
│   │   ├── lib/utils.ts
│   │   └── types/index.ts
│   ├── next.config.ts
│   ├── tailwind.config.ts
│   ├── tsconfig.json
│   └── package.json
│
└── server/                     # Express + Lambda Backend
    ├── src/
    │   ├── app.ts
    │   ├── server.ts
    │   ├── config/env.ts
    │   ├── controllers/
    │   │   ├── upload.controller.ts
    │   │   └── import.controller.ts
    │   ├── lambdas/
    │   │   ├── csv-initiator/index.ts
    │   │   └── batch-mapper/index.ts
    │   ├── middlewares/error-handler.ts
    │   ├── routes/
    │   ├── services/
    │   │   ├── ai/
    │   │   │   ├── ai-provider.factory.ts
    │   │   │   ├── ai-provider.interface.ts
    │   │   │   ├── response-validator.ts
    │   │   │   ├── prompts/system-prompt.md
    │   │   │   ├── providers/
    │   │   │   │   ├── openai.provider.ts
    │   │   │   │   ├── gemini.provider.ts
    │   │   │   │   ├── grok.provider.ts
    │   │   │   │   └── openrouter.provider.ts
    │   │   │   └── schema/crm-json-schema.ts
    │   │   ├── aws/
    │   │   │   ├── s3.service.ts
    │   │   │   ├── sqs.service.ts
    │   │   │   └── dynamodb.service.ts
    │   │   └── jobs/sqs-worker.ts
    │   ├── types/crm-record.ts
    │   └── utils/
    │       ├── logger.ts
    │       ├── error.ts
    │       └── retry.ts
    ├── scripts/localstack-init.sh
    ├── tests/unit/
    ├── docker-compose.yml
    ├── .env
    ├── jest.config.js
    ├── tsconfig.json
    └── package.json
```

---

## 9. Prerequisites

| Tool | Version | Purpose |
|---|---|---|
| Node.js | >= 20 | Runtime |
| npm | >= 10 | Package management |
| Docker Desktop | >= 4.x | LocalStack container |
| LocalStack Pro | via Docker | Local AWS emulation |
| curl | any | Health-check in boot script |

> **LocalStack Pro auth token** is required. Update `LOCALSTACK_AUTH_TOKEN` in `server/docker-compose.yml` if your token has expired.

---

## 10. Getting Started

### Quick Start (Recommended)

```bash
cd "GroeEasy CSV"
chmod +x run-project.sh
./run-project.sh
```

This boots the entire stack:
1. Starts LocalStack Pro via Docker Compose
2. Waits for LocalStack to be healthy at `http://localhost:4566`
3. Provisions S3, SQS, and DynamoDB resources
4. Starts Express API server on port **4000**
5. Starts Next.js frontend on port **3000**

Open **http://localhost:3000** in your browser.

---

### Manual Start

#### Step 1 — Start LocalStack

```bash
cd server
docker-compose up -d
# Verify healthy
curl http://localhost:4566/_localstack/health
```

#### Step 2 — Provision AWS Resources

```bash
chmod +x scripts/localstack-init.sh
./scripts/localstack-init.sh
```

Creates:
- S3 buckets: `csv-importer-raw-uploads`, `csv-importer-results`
- SQS queue: `csv-batch-queue` (+ DLQ with 3 retries)
- DynamoDB table: `csv-importer-jobs`

#### Step 3 — Start Backend

```bash
cd server
npm install
npm run dev
# Running at http://localhost:4000
```

#### Step 4 — Start Frontend

```bash
cd client
npm install
npm run dev
# Running at http://localhost:3000
```

---

## 11. Environment Variables

### Server (`server/.env`)

```env
PORT=4000
NODE_ENV=development

AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=test
AWS_SECRET_ACCESS_KEY=test
AWS_ENDPOINT_URL=http://localhost:4566

S3_UPLOAD_BUCKET=csv-importer-raw-uploads
S3_RESULTS_BUCKET=csv-importer-results
SQS_BATCH_QUEUE_URL=http://sqs.ap-south-1.localhost.localstack.cloud:4566/000000000000/csv-batch-queue
DYNAMODB_TABLE_NAME=csv-importer-jobs

BATCH_SIZE=5
MAX_CONCURRENCY=5
THROTTLE_DELAY_MS=35000

AI_PROVIDER=grok

OPENAI_API_KEY=sk-...
GEMINI_API_KEY=AIza...
GROK_API_KEY=gsk_...
OPENROUTER_API_KEY=sk-or-...

OPENAI_MODEL=gpt-4o-mini
GEMINI_MODEL=gemini-1.5-flash
GROK_MODEL=qwen/qwen3-32b
OPENROUTER_MODEL=meta-llama/llama-3.1-8b-instruct:free
```

### Client (`client/.env`)

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

---

## 12. API Reference

### Upload

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/upload/presign` | Generate presigned S3 PUT URL |

**Request:** `{ "filename": "leads.csv", "jobId": "job_123" }`  
**Response:** `{ "presignedUrl": "...", "jobId": "...", "key": "raw-uploads/..." }`

### Import

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/import/start` | Trigger CSV parse + SQS enqueue |
| `GET` | `/api/import/:jobId/status` | Poll progress |
| `GET` | `/api/import/:jobId/result` | Fetch final results (status=done only) |

**Status Response:**
```json
{
  "jobId": "job_123",
  "status": "mapping",
  "progress": { "totalRows": 50, "processedRows": 15, "batchesDone": 3, "batchesTotal": 10 }
}
```

**Result Response:**
```json
{
  "summary": { "totalRows": 50, "totalImported": 47, "totalSkipped": 3 },
  "records": [...],
  "skipped": [{ "rowIndex": 12, "reason": "no email or mobile found", "raw": {...} }]
}
```

---

## 13. Rate Limiting & Throttling

### Express Rate Limiter
- **100 requests per 15 minutes** per IP on all `/api/*` routes

### AI Provider Throttle
- `THROTTLE_DELAY_MS` (default `35000ms`) is inserted between each batch
- Designed for Groq's 6,000 TPM free-tier limit
- `BATCH_SIZE=5` + `THROTTLE_DELAY_MS=35000` = ~10 rows/min safely

### Retry
- Up to **3 retries** with **20s minimum backoff** on provider errors
- Failed messages after 3 attempts go to the SQS DLQ

---

## 14. Testing

```bash
cd server
npm test              # All tests
npm run test:watch    # Watch mode
npm run test:unit     # Unit tests only
npm run test:validator # AI validator tests
```

---

## 15. Troubleshooting

| Problem | Solution |
|---|---|
| LocalStack not healthy | Ensure Docker Desktop is running, check `docker ps` |
| Rate limit 429 | Increase `THROTTLE_DELAY_MS` or decrease `BATCH_SIZE` |
| Job stuck in "mapping" | SQS worker may have crashed — restart server |
| CORS errors on upload | Re-run `scripts/localstack-init.sh` |
| Only N/M rows imported | Rows missing both email AND mobile are excluded by design — check `skipped[]` |
