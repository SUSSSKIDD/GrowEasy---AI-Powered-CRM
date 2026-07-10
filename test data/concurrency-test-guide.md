# Concurrency & Rate Limit Testing Guide

This guide describes how to run and verify the multi-batch import pipeline on large datasets while respecting Groq's low per-minute token rate limits.

---

## 1. The Challenge: Groq's Rate Limits

Groq's Developer API has extremely tight per-minute restrictions on previews (e.g. `Qwen3-32B`):
- **Requests Limit**: 60 / minute
- **Token Limit**: 6,000 / minute

A typical batch of 30 CSV rows formatted with a detailed system prompt and few-shot examples uses approximately 3,000–4,000 tokens (input + output). Running multiple batches concurrently will **instantly** hit the 6,000 tokens/minute cap, causing the pipeline to fail with HTTP `429 Too Many Requests`.

---

## 2. The Solution: Rate Throttling & Sliced Batches

To solve this, the importer has been updated with a resilient scheduling configuration inside [server/.env](file:///Users/deathnote/Desktop/GroeEasy%20CSV%20/server/.env):

1. **Smaller Batch Sizes (`BATCH_SIZE=10`)**: Slices the CSV into smaller segments of 10 rows.
2. **Throttling Delay (`THROTTLE_DELAY_MS=70000`)**: Introduces a 70-second sleep period in the SQS background poller after processing each batch. This lets the Groq tokens-per-minute bucket refill, guaranteeing safe, continuous execution.

---

## 3. How to Run the Concurrency Test

1. Ensure the backend server and frontend client are running:
   ```bash
   ./run-project.sh
   ```
2. Open the browser at `http://localhost:3000`.
3. Drop the [large-concurrency-test.csv](file:///Users/deathnote/Desktop/GroeEasy%20CSV%20/test%20data/large-concurrency-test.csv) file (50 rows) into the dropzone.
4. Click **Confirm & Map via AI**.
5. Observe the logs in your terminal:
   - S3 will receive the file.
   - The initiator will divide the 50 rows into exactly 5 separate SQS queue tasks (10 rows each).
   - The SQS worker will process each batch, throttling for 20 seconds between calls.
   - You will see the percentage bar (0% -> 20% -> 40% -> 80% -> 100%) and the live ETA countdown progress.
   - Once the 5th batch completes, DynamoDB triggers will merge the output into `final.json` and display the virtualized results grid.
