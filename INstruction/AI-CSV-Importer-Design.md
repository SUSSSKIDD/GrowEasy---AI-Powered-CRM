# AI-Powered CRM CSV Importer — Technical Design & Implementation Plan

**Project:** GrowEasy — AI CSV Importer Assignment
**Prepared for:** Software Developer Intern / Full-Time Submission
**Author:** Engineering Design Doc (v1.0)

---

## 1. Problem Statement

Build a system that ingests **any CSV** — regardless of column names, ordering, or structure — and uses an LLM to intelligently map its contents into the fixed GrowEasy CRM schema. The hard problem isn't CSV parsing; it's **robust, ambiguous-field mapping at scale**, with large files, unreliable AI responses, and production-grade error handling.

This document defines the system design, architecture, folder structure, API contracts, AI prompting strategy, and scaling approach before a single line of code is written — the way a senior engineer would scope a project before building it.

---

## 2. Goals & Non-Goals

### Goals
- Accept arbitrary CSV structures (Facebook Ads, Google Ads, Excel exports, manual sheets, real-estate CRM exports, etc.)
- Map fields to the CRM schema using an LLM, with high accuracy on ambiguous/messy data
- Handle **large CSVs** (tens of thousands of rows) without OOM crashes or timeouts
- Be resilient to AI provider failures, rate limits, and partial batch failures
- Be provider-agnostic for the LLM (OpenAI, Gemini, Grok via xAI, or any OpenAI-compatible endpoint via OpenRouter)
- Ship clean, typed, testable, documented code

### Non-Goals
- Building a full CRM (only the importer)
- Persisting leads permanently (stateless by default, DB optional)
- Supporting non-CSV formats (XLSX conversion can be a bonus, not core)

---

## 3. High-Level Architecture

```
                        ┌───────────────────────────┐
                        │        Next.js UI          │
                        │  Upload → Preview → Confirm │
                        │      → Result Table        │
                        └────────────┬───────────────┘
                                     │ REST (multipart/JSON)
                                     ▼
                        ┌───────────────────────────┐
                        │     Express API Gateway    │
                        │  /api/upload  /api/import   │
                        │  /api/import/:jobId/status  │
                        └────────────┬───────────────┘
                                     │
                 ┌───────────────────┼─────────────────────┐
                 ▼                   ▼                     ▼
        ┌──────────────┐   ┌──────────────────┐   ┌──────────────────┐
        │  CSV Stream   │   │   Job Queue       │   │  In-memory /     │
        │  Parser       │   │  (BullMQ + Redis) │   │  Redis Job Store │
        │ (streaming,   │   │  batches of rows  │   │  (status/progress)│
        │  not full-load)│  └────────┬─────────┘   └──────────────────┘
        └──────┬────────┘            │
               │                     ▼
               │           ┌───────────────────────┐
               │           │   Worker Process(es)   │
               │           │  - batch rows (25-50)  │
               │           │  - call AI provider     │
               │           │  - validate + normalize │
               │           │  - retry w/ backoff     │
               │           └──────────┬─────────────┘
               │                      ▼
               │           ┌───────────────────────┐
               └──────────►│   AI Provider Adapter  │
                           │  OpenAI | Gemini | Grok │
                           │  | OpenRouter (unified) │
                           └───────────────────────┘
```

**Key design decision:** large CSVs are never fully loaded into memory or sent to the LLM in one shot. The file is streamed off disk, chunked into row-batches, and processed asynchronously through a queue so the HTTP request never blocks on AI latency.

---

## 4. Why a Job Queue (and not a synchronous request)?

A CSV with 50,000 rows split into batches of 30 rows/AI-call is ~1,700 AI calls. At even 2s/call that's ~55 minutes — far beyond any HTTP timeout. So:

1. `POST /api/import` accepts the file, stores it (temp disk/S3), creates a **job**, returns `202 Accepted` + `jobId` immediately.
2. A background worker (BullMQ backed by Redis) processes the job: stream-parse → batch → AI-map → validate → accumulate results.
3. Frontend polls `GET /api/import/:jobId/status` (or subscribes via Server-Sent Events / WebSocket) for live progress.
4. On completion, `GET /api/import/:jobId/result` returns the final structured JSON (parsed + skipped counts).

This is the same pattern used by real bulk-import systems (Stripe, Intercom, HubSpot CSV imports) — synchronous "upload and wait" does not scale.

For smaller files (<500 rows) the same pipeline can optionally short-circuit to a synchronous response for a snappier demo UX, but the underlying code path stays identical — no special-casing logic duplication.

---

## 5. Frontend (Next.js)

### 5.1 Flow
| Step | Behavior |
|---|---|
| Upload | Drag-and-drop + file picker (`react-dropzone`). Client-side validation: `.csv` mimetype, max size guard (e.g. 25MB — reject with a clear message above that, or route to chunked upload). |
| Preview | Parse **client-side** with `papaparse` in streaming mode, show first N rows (e.g. 100) in a virtualized table. No AI call yet — pure UX. |
| Confirm | Explicit "Confirm & Import" button. Only this triggers upload to backend. |
| Processing | Show progress bar / step indicator polling job status (`queued → parsing → mapping → done/failed`). |
| Result | Second virtualized table: parsed CRM records, skipped records with reason, totals (imported/skipped). Allow CSV/JSON export of results. |

### 5.2 Component Structure
```
frontend/
├── app/
│   ├── page.tsx                     # Upload + orchestration page
│   ├── layout.tsx
│   └── api/                         # (optional) BFF proxy routes to backend
├── components/
│   ├── upload/
│   │   ├── FileDropzone.tsx
│   │   └── UploadProgress.tsx
│   ├── table/
│   │   ├── VirtualizedTable.tsx     # react-virtual / TanStack Virtual
│   │   ├── PreviewTable.tsx
│   │   └── ResultTable.tsx
│   ├── ui/                          # shadcn/ui primitives
│   └── ImportSummaryCard.tsx        # totals: imported/skipped
├── hooks/
│   ├── useCsvParser.ts              # client-side papaparse wrapper
│   ├── useImportJob.ts              # polling / SSE hook
│   └── useFileValidation.ts
├── lib/
│   ├── api-client.ts                # typed fetch wrapper
│   └── types.ts                     # shared CRM record types (or via shared package)
├── styles/
└── tests/
```

### 5.3 Frontend Engineering Notes
- Use **TanStack Table + TanStack Virtual** (or `react-window`) for both preview and result tables — required for large CSVs (10k+ rows render smoothly).
- Sticky headers via CSS `position: sticky` on `<thead>`, container with fixed height + overflow scroll for both axes.
- All async states modeled explicitly: `idle | uploading | queued | parsing | mapping | success | error` — rendered as a stepper, not just a spinner.
- Error boundaries around the table components; malformed CSV shows a friendly message, not a crash.
- Dark mode via CSS variables + `next-themes` (bonus point, low effort, high polish).

---

## 6. Backend (Node.js + Express + TypeScript)

### 6.1 Folder Structure
```
backend/
├── src/
│   ├── config/
│   │   └── env.ts                       # zod-validated env vars
│   ├── routes/
│   │   ├── upload.route.ts
│   │   └── import.route.ts
│   ├── controllers/
│   │   ├── upload.controller.ts
│   │   └── import.controller.ts
│   ├── services/
│   │   ├── csv/
│   │   │   ├── csv-stream-parser.ts     # streaming parse (csv-parse)
│   │   │   └── csv-batcher.ts           # groups rows into batches
│   │   ├── ai/
│   │   │   ├── ai-provider.interface.ts # common contract
│   │   │   ├── providers/
│   │   │   │   ├── openai.provider.ts
│   │   │   │   ├── gemini.provider.ts
│   │   │   │   ├── grok.provider.ts
│   │   │   │   └── openrouter.provider.ts
│   │   │   ├── ai-provider.factory.ts   # picks provider from env
│   │   │   ├── prompt-builder.ts        # system + user prompt construction
│   │   │   └── response-validator.ts    # zod schema validation of AI output
│   │   ├── mapping/
│   │   │   ├── field-normalizer.ts      # phone/email/date normalization
│   │   │   └── crm-schema.ts            # zod schema for CRM record
│   │   └── jobs/
│   │       ├── job-queue.ts             # BullMQ queue setup
│   │       ├── import.worker.ts         # worker consuming batches
│   │       └── job-store.ts             # Redis-backed job status
│   ├── middlewares/
│   │   ├── error-handler.ts             # centralized error middleware
│   │   ├── upload-validator.ts          # multer + file-type checks
│   │   └── rate-limiter.ts
│   ├── utils/
│   │   ├── logger.ts                    # pino structured logging
│   │   ├── retry.ts                     # exponential backoff helper
│   │   └── async-handler.ts
│   ├── types/
│   │   └── crm-record.ts
│   ├── app.ts
│   └── server.ts
├── tests/
│   ├── unit/
│   └── integration/
├── Dockerfile
├── docker-compose.yml                   # api + redis (+ optional worker)
└── package.json
```

### 6.2 API Contract

**`POST /api/upload`**
Accepts multipart file, streams to temp storage, returns a `fileId` (does NOT parse yet — separates upload concerns from processing concerns).

```json
// 200 OK
{ "fileId": "f_9c1a2b", "filename": "leads.csv", "sizeBytes": 1048576 }
```

**`POST /api/import`**
Body: `{ "fileId": "f_9c1a2b" }`
Kicks off streaming parse + AI mapping job.

```json
// 202 Accepted
{ "jobId": "job_7f3e21", "status": "queued" }
```

**`GET /api/import/:jobId/status`**

```json
{
  "jobId": "job_7f3e21",
  "status": "mapping",          // queued | parsing | mapping | done | failed
  "progress": { "totalRows": 12000, "processedRows": 4200, "batchesDone": 84, "batchesTotal": 240 },
  "startedAt": "2026-07-09T10:15:00Z"
}
```

**`GET /api/import/:jobId/result`**

```json
{
  "jobId": "job_7f3e21",
  "status": "done",
  "summary": { "totalRows": 12000, "totalImported": 11840, "totalSkipped": 160 },
  "records": [
    {
      "created_at": "2026-05-13 14:20:48",
      "name": "John Doe",
      "email": "john.doe@example.com",
      "country_code": "+91",
      "mobile_without_country_code": "9876543210",
      "company": "GrowEasy",
      "city": "Mumbai",
      "state": "Maharashtra",
      "country": "India",
      "lead_owner": "test@gmail.com",
      "crm_status": "GOOD_LEAD_FOLLOW_UP",
      "crm_note": "Client is asking to reschedule demo",
      "data_source": "",
      "possession_time": "",
      "description": ""
    }
  ],
  "skipped": [
    { "row": 342, "reason": "No email or mobile number found", "raw": { "...": "..." } }
  ]
}
```

All endpoints return errors in a consistent envelope:
```json
{ "error": { "code": "FILE_TOO_LARGE", "message": "File exceeds 100MB limit.", "requestId": "req_abc123" } }
```

### 6.3 Handling Large CSVs (the core system-design concern)

1. **Never `fs.readFileSync` or load the whole CSV into a JS array up front.** Use a streaming parser (`csv-parse`'s stream API or `papaparse` in Node stream mode) piped directly from the file read stream.
2. **Backpressure-aware batching**: accumulate parsed rows into fixed-size batches (e.g. 30–50 rows, tuned to stay under the LLM's context/token limit) and push each batch as a discrete job to the queue rather than building one giant in-memory array of all rows.
3. **Queue + workers (BullMQ/Redis)** decouple ingestion speed from AI throughput, and allow **horizontal scaling** — spin up more worker instances to increase AI-mapping throughput without touching the API layer.
4. **Concurrency control**: limit concurrent in-flight AI calls (e.g. `p-limit` or BullMQ's `concurrency` setting) to respect provider rate limits and avoid 429s.
5. **Idempotent batch processing**: each batch job carries `jobId + batchIndex`; results are written keyed by batch index so retries don't duplicate or reorder output.
6. **Streaming results back**: as batches complete, partial results accumulate in Redis/DB so the frontend can show live progress instead of waiting for 100% completion.
7. **File size guardrails**: reject or route to chunked upload above a configurable limit (e.g. 100MB); stream uploads via `multer` with disk storage (not memory storage) so the Express process itself doesn't balloon in RAM.
8. **Cleanup**: temp files deleted after job completion (or TTL-based cleanup job) to avoid disk bloat.

### 6.4 Provider-Agnostic AI Layer

All three requested options (Grok, Gemini, OpenRouter) plus OpenAI conform to one interface so switching providers is a one-line env change:

```ts
// ai-provider.interface.ts
export interface AiProvider {
  mapBatch(rows: RawCsvRow[], schemaHint: CrmSchemaHint): Promise<AiMappingResult>;
}
```

- **OpenAI** — native `chat.completions` with `response_format: json_schema` for structured output.
- **Gemini** — Google Generative AI SDK, `responseMimeType: application/json` + schema.
- **Grok (xAI)** — OpenAI-compatible endpoint (`https://api.x.ai/v1`), reuse the OpenAI SDK client pointed at a different `baseURL`.
- **OpenRouter** — single OpenAI-compatible endpoint that itself proxies to many models — useful as a fallback/failover provider or for quick model experimentation without new SDKs.

`ai-provider.factory.ts` reads `AI_PROVIDER` env var (`openai | gemini | grok | openrouter`) and instantiates the matching class. This makes the grading criterion "you may use OpenAI, Gemini, Claude, or equivalent" trivially satisfied and demonstrates clean abstraction to reviewers.

**Failover strategy (bonus-worthy):** wrap the factory in a fallback chain — if the primary provider errors or times out after N retries, automatically retry the same batch against a secondary provider before marking it failed. This is a strong "production-readiness" signal for evaluators.

### 6.5 Prompt Engineering Strategy

- **System prompt** fixes the contract: exact CRM field list, allowed enum values for `crm_status` and `data_source`, date-format requirement, and all AI Instructions rules from the brief (multiple emails/mobiles → first + rest into `crm_note`, skip rows with neither email nor mobile, etc.)
- **Structured output enforced** via JSON Schema / function-calling (not "please return JSON" in prose) — this alone removes the majority of parsing failures.
- **Few-shot examples** embedded in the system prompt using the sample CRM records from the brief, plus 1–2 synthetic "messy" examples (e.g. a Facebook Lead Ads export with `full_name`, `phone_number`, `ad_name` columns) to anchor ambiguous-column mapping.
- **Column-name hints**: pass the raw CSV header row once per batch (not per row) so the model has structural context without re-paying token cost per row.
- **Confidence-aware enums**: explicit instruction — "if uncertain about `data_source`, return empty string; never guess."
- **Batch size tuned** to keep prompt+response comfortably under context limits while maximizing throughput (empirically test 20/30/50 rows per call).

### 6.6 Response Validation & Normalization

AI output is **never trusted blindly**:
1. Parse response as JSON; if parsing fails, retry the batch once with a "your last response was invalid JSON, return valid JSON only" corrective follow-up.
2. Validate against a `zod` schema mirroring the CRM fields — reject/flag records with invalid `crm_status` or `data_source` enum values rather than silently accepting hallucinated values.
3. Normalize deterministically in code (not left to the LLM) where a rule is unambiguous: phone-number digit stripping, `country_code` prefixing with `+`, date parseability check via `new Date(created_at)` — reject/flag if `isNaN`.
4. Any record failing schema validation after normalization is moved to `skipped` with a clear machine-readable reason, never silently dropped without explanation.

### 6.7 Error Handling (senior-engineer bar)

- **Centralized Express error middleware** — every route wrapped in an `asyncHandler`, no unhandled promise rejections.
- **Distinct error classes**: `ValidationError`, `FileTooLargeError`, `AiProviderError`, `RateLimitError`, `JobNotFoundError` — each mapped to the correct HTTP status.
- **Structured logging** (pino) with request IDs correlated across upload → parse → AI-mapping → result, so a failed job is traceable end-to-end.
- **Retry with exponential backoff + jitter** (`utils/retry.ts`) around every AI call; cap retries (e.g. 3) then mark batch failed and continue processing remaining batches — one bad batch must never abort the whole job.
- **Partial success is a first-class outcome**: a job can complete as `done_with_errors` if some batches permanently failed, returning both the successful records and a `failedBatches` list for transparency/manual reprocessing.
- **Input validation at the edge**: MIME-type + extension check, empty-file check, header-row sanity check, before any AI cost is incurred.

---

## 7. Data Flow Summary (End-to-End)

1. User drops CSV → client parses preview locally (no AI, no network round trip to backend yet).
2. User clicks Confirm → file streamed to `/api/upload` → stored on disk, `fileId` returned.
3. `/api/import` triggers streaming parse; rows batched and enqueued in BullMQ.
4. Worker pool consumes batches concurrently (bounded concurrency) → calls AI provider adapter → validates/normalizes → writes partial results to Redis/DB keyed by `jobId`.
5. Frontend polls (or subscribes via SSE) `/status` → renders live progress bar.
6. On completion, `/result` returns full structured JSON → rendered in the result table with imported/skipped summary.

---

## 8. Scalability & Production Readiness Checklist

| Concern | Approach |
|---|---|
| Large files | Streaming parse, disk-based multer storage, batch-based processing |
| High AI latency | Async job queue, polling/SSE, never block HTTP request |
| Rate limits / 429s | Bounded concurrency, exponential backoff, provider failover |
| Partial failures | Per-batch retry, `done_with_errors` status, failed-batch reprocessing endpoint |
| Horizontal scale | Stateless API + Redis-backed queue → workers scale independently |
| Observability | Structured logs w/ requestId & jobId correlation, `/health` endpoint |
| Security | File-type allowlist, size limits, sanitized filenames, no arbitrary path traversal, secrets via env only |
| Cost control | Batch sizing to minimize token usage, cap max rows per job, provider-configurable via env |
| Data cleanup | TTL-based temp file & Redis job cleanup |

---

## 9. Testing Strategy

- **Unit tests**: CSV batcher, field normalizer, response validator, retry helper — all pure logic, high coverage.
- **Integration tests**: mock AI provider (deterministic fixture responses) → assert end-to-end batch → CRM-record mapping, including skip logic for missing email/mobile.
- **Golden-file tests**: real-world-shaped sample CSVs (Facebook export, Google Ads export, messy manual sheet) with expected output snapshots.
- **Load test** (bonus): synthetic 50k-row CSV to confirm memory stays flat (streaming) and job completes without crashing.

---

## 10. Deployment

- **Frontend**: Vercel (Next.js native).
- **Backend + Redis**: Railway or Render (Docker Compose locally mirrors production: `api` + `worker` + `redis` services).
- **Env-driven config**: `AI_PROVIDER`, `OPENAI_API_KEY` / `GEMINI_API_KEY` / `GROK_API_KEY` / `OPENROUTER_API_KEY`, `REDIS_URL`, `MAX_FILE_SIZE_MB`, `BATCH_SIZE`, `MAX_CONCURRENCY` — all validated at boot via `zod`, app fails fast with a clear message if misconfigured rather than failing mysteriously at request time.
- **Dockerfile** (multi-stage build) for backend; `docker-compose.yml` for local dev parity.

---

## 11. Bonus Features Roadmap (priority order for available time)

1. Drag & drop upload — low effort, expected baseline.
2. Progress indicators tied to real batch progress (not fake spinners).
3. Retry mechanism for failed AI batches — reuse the same retry utility, exposed as a "Reprocess failed rows" button.
4. Virtualized tables for large CSVs — required for a good UX with 10k+ rows anyway.
5. Dark mode — cheap with CSS variables + shadcn/ui theming.
6. Docker setup — de-risks "works on my machine" for reviewers.
7. Unit tests on the mapping/validation core.
8. Streaming/incremental parse (already core to the design, so effectively free once large-CSV handling is built correctly).
9. README with setup, architecture diagram, and env var reference.

---

## 12. Suggested Build Order (for time-boxed execution)

1. Backend skeleton: Express + TS + error middleware + logger + env validation.
2. Streaming CSV parser + batcher (test with sample CSVs from the brief).
3. AI provider interface + one concrete provider (start with whichever key is available) + prompt builder + zod response validation.
4. Wire up BullMQ + Redis job queue + worker.
5. API endpoints: upload → import → status → result.
6. Frontend: upload/dropzone → local preview table → confirm → polling → result table.
7. Add remaining AI providers behind the factory (Gemini/Grok/OpenRouter) — mechanical once the interface is solid.
8. Error handling pass, retries, partial-failure states.
9. Tests, Docker, README, deploy.
10. Polish: dark mode, virtualization tuning, progress UX.

---

## 13. AWS-Native Architecture (LocalStack for Local Dev)

The Redis/BullMQ design in Section 6.3 is a perfectly valid "Plan B" if you want zero cloud dependency. But for a **higher-grade, resume-worthy system design**, replace the self-hosted queue with a fully event-driven, serverless AWS pipeline — developed and tested locally via **LocalStack**, deployed to real AWS with the same Infra-as-Code by just swapping the endpoint.

### 13.1 Why this is a stronger design

- **No servers to size.** Lambda auto-scales workers per SQS message; you never guess "how many worker processes do I run."
- **Native backpressure.** SQS absorbs bursts; Lambda concurrency limits protect the AI provider from being hammered.
- **Built-in resilience primitives.** Redrive policies, DLQs, and per-message retry are AWS-managed, not hand-rolled.
- **Pay-per-use.** Idle system costs ~$0. Great for a take-home project that needs to stay hosted after grading without a running bill.
- **Same IaC, two environments.** LocalStack for dev/CI, real AWS for prod — one CDK/Terraform stack, one endpoint variable.

### 13.2 Revised Architecture

```
Client ──(1) POST /api/upload-url──▶ API Gateway + Lambda ──▶ returns S3 presigned PUT URL
Client ──(2) PUT file directly─────▶ S3 (raw-uploads/{fileId}.csv)      [backend never touches file bytes]

S3 ObjectCreated event ──▶ Lambda: "csv-initiator"
   - streams the object from S3 (GetObject stream, not full download)
   - counts/validates header row
   - splits rows into batches of N
   - writes JOB META item to DynamoDB (status=parsing, totalBatches=X, doneBatches=0)
   - sends 1 SQS message per batch → sqs-batch-queue

sqs-batch-queue ──▶ Lambda: "batch-mapper" (event source mapping, reservedConcurrency=N)
   - idempotency check: GetItem DynamoDB BATCH#{jobId}#{batchIndex} — skip if already DONE
   - calls AI provider adapter (same interface as Section 6.4)
   - validates + normalizes (same as Section 6.6)
   - writes batch result → S3 (results/{jobId}/batch-{i}.json)
   - conditional-update DynamoDB: mark BATCH#{i}=DONE, atomic-increment JOB.doneBatches
   - on repeated failure → message moves to sqs-batch-dlq after maxReceiveCount

DynamoDB Stream on JOB item ──▶ Lambda: "finalizer"
   - triggers when doneBatches == totalBatches
   - aggregates all results/{jobId}/batch-*.json from S3 into results/{jobId}/final.json
   - marks JOB.status = done | done_with_errors (if dlq has entries for this job)

sqs-batch-dlq ──▶ Lambda: "dlq-alarm" (optional) ──▶ CloudWatch Alarm / SNS notification
```

Client polls (or subscribes via API Gateway WebSocket) `GET /api/import/{jobId}/status`, which is just a Lambda doing a DynamoDB `GetItem` — cheap and fast regardless of file size.

### 13.3 Key System Design Patterns Applied

| Pattern | Where | Why |
|---|---|---|
| **Presigned URL upload** | Client → S3 direct | Backend never buffers file bytes; removes the single biggest large-file bottleneck entirely |
| **Fan-out / Fan-in** | initiator → N SQS messages → finalizer | Parallelizes AI mapping across many concurrent Lambda invocations, then reduces back to one result |
| **Idempotent consumer** | batch-mapper checks DynamoDB before calling AI | Safe against Lambda's at-least-once delivery — a redelivered message never double-calls the paid AI API |
| **Dead-letter queue** | sqs-batch-dlq | Isolates permanently-failing batches without blocking the rest of the job; enables manual/automatic reprocessing |
| **Event-driven, not polling** | S3 event, SQS trigger, DynamoDB Streams | Every stage reacts to state changes instead of workers polling in a loop — lower latency, lower cost |
| **Single-table DynamoDB design** | `PK=JOB#{jobId}`, `SK=META` or `BATCH#{i}` | One table, O(1) status reads, atomic counters for progress without a separate lock service |
| **Circuit breaker** | AI provider adapter checks a short-TTL "provider unhealthy" flag before calling | Fails fast instead of burning Lambda time/cost retrying against a provider that's clearly down |
| **CQRS-ish separation** | Writes (batch-mapper) vs reads (status Lambda) hit different access patterns | Read path stays fast and cheap even while heavy writes are happening |

### 13.4 LocalStack Setup

```yaml
# docker-compose.yml (excerpt)
services:
  localstack:
    image: localstack/localstack:latest
    ports:
      - "4566:4566"
    environment:
      - SERVICES=s3,sqs,dynamodb,lambda,apigateway,cloudwatch,sts,iam
      - DEBUG=1
    volumes:
      - "./.localstack:/var/lib/localstack"
      - "/var/run/docker.sock:/var/run/docker.sock"
```

- Use **AWS CDK** (TypeScript — matches the rest of the stack) with `cdklocal` to deploy the exact same stack definition to LocalStack.
- Use `awslocal` CLI (thin wrapper over `aws` CLI pointed at `localhost:4566`) for manual inspection during development.
- Application code reads `AWS_ENDPOINT_URL` from env; when unset, the AWS SDK defaults to real AWS. Local `.env` sets it to `http://localhost:4566`; production leaves it blank.
- Seed a test bucket/queue/table via a `scripts/localstack-init.sh` run once after `docker-compose up`.

### 13.5 Trade-off Note (be ready to explain this in an interview/review)

| | Self-hosted (Section 6, Redis/BullMQ) | AWS-native (this section) |
|---|---|---|
| Setup complexity | Lower — one Docker service | Higher — IaC, multiple Lambdas, IAM roles |
| Scaling | Manual (add worker containers) | Automatic (Lambda + SQS scale natively) |
| Cost at rest | Fixed (Redis always running) | Near-zero (pay per invocation) |
| Best for | Quick demo, single-host deploy (Railway/Render) | "Production-grade," resume-relevant, larger-scale story |

Recommendation for this assignment: **build the self-hosted version first** (Section 6) to guarantee a working, demo-able deploy before the deadline, then layer in the AWS-native variant behind the same `AiProvider`/validation/normalization code you already wrote — the business logic (prompting, validation, skip rules) doesn't change, only the orchestration layer does. This also gives you a great "here's how I'd evolve this for scale" talking point in review.

---

## 14. Environment Variables Reference

```
# AI Provider selection
AI_PROVIDER=openai            # openai | gemini | grok | openrouter
OPENAI_API_KEY=
GEMINI_API_KEY=
GROK_API_KEY=
OPENROUTER_API_KEY=
AI_MODEL=gpt-4o-mini           # or gemini-1.5-flash, grok-2, etc.

# Processing tuning
BATCH_SIZE=30
MAX_CONCURRENCY=5
MAX_FILE_SIZE_MB=100

# Infra (self-hosted variant — Section 6)
REDIS_URL=redis://localhost:6379
PORT=4000
NODE_ENV=production

# Infra (AWS-native variant — Section 13)
AWS_REGION=us-east-1
AWS_ENDPOINT_URL=http://localhost:4566   # set only for LocalStack; omit in real AWS
S3_UPLOAD_BUCKET=csv-importer-raw-uploads
S3_RESULTS_BUCKET=csv-importer-results
SQS_BATCH_QUEUE_URL=
SQS_BATCH_DLQ_URL=
DYNAMODB_TABLE_NAME=csv-importer-jobs
MAX_RECEIVE_COUNT=3                       # DLQ redrive threshold
```

---

*This document is the design blueprint. Implementation should follow this structure closely, but engineering judgment during build (e.g. exact batch size, exact retry counts) should be tuned empirically against real sample CSVs.*
