import { readFileSync } from "fs";
import path from "path";
import { RawCsvRow } from "../../../types/crm-record";

export interface BatchMeta {
  jobId: string;
  batchIndex: number;
  totalBatchesInJob: number;
}

let cachedSystemPrompt: string | null = null;

export function buildSystemPrompt(): string {
  if (cachedSystemPrompt) return cachedSystemPrompt;

  const mdPath = path.join(__dirname, "system-prompt.md");
  const raw = readFileSync(mdPath, "utf-8");

  const match = raw.match(/```\n([\s\S]*?)\n```/);
  if (!match) {
    throw new Error("system-prompt.md is missing its fenced prompt block");
  }

  cachedSystemPrompt = match[1].trim();
  return cachedSystemPrompt;
}

export function buildFewShotExamples(): string {
  return `
Here are worked examples showing the expected mapping behavior across
different real-world CSV shapes (see JD: Facebook Lead Export, Google Ads
Export, manual sheets, etc. all must work):

### Example 1 — Clean, already-CRM-shaped input
INPUT: {"created_at":"2026-05-13 14:20:48","name":"John Doe","email":"john.doe@example.com","country_code":"+91","mobile_without_country_code":"9876543210","company":"GrowEasy","city":"Mumbai","state":"Maharashtra","country":"India","lead_owner":"test@gmail.com","crm_status":"GOOD_LEAD_FOLLOW_UP","crm_note":"Client is asking to reschedule demo","data_source":"","possession_time":"","description":""}
OUTPUT: {"created_at":"2026-05-13 14:20:48","name":"John Doe","email":"john.doe@example.com","country_code":"+91","mobile_without_country_code":"9876543210","company":"GrowEasy","city":"Mumbai","state":"Maharashtra","country":"India","lead_owner":"test@gmail.com","crm_status":"GOOD_LEAD_FOLLOW_UP","crm_note":"Client is asking to reschedule demo","data_source":"","possession_time":"","description":"","skip":false,"skip_reason":""}

### Example 2 — Facebook Lead Ads export (different columns, multiple emails)
INPUT: {"full_name":"Sarah Johnson","email_address":"sarah.j@example.com / sarah.johnson@work.com","phone_number":"+91 98765 43211","campaign_name":"Eden Park - May Launch","form_name":"Interested Buyers","created_time":"2026-05-13T14:25:30+05:30"}
OUTPUT: {"created_at":"2026-05-13 14:25:30","name":"Sarah Johnson","email":"sarah.j@example.com","country_code":"+91","mobile_without_country_code":"9876543211","company":"","city":"","state":"","country":"","lead_owner":"","crm_status":"","crm_note":"Additional email: sarah.johnson@work.com; Form: Interested Buyers","data_source":"eden_park","possession_time":"","description":"","skip":false,"skip_reason":""}

### Example 3 — Must be skipped (no email, no mobile)
INPUT: {"Name":"Unknown Visitor","Notes":"Filled form but left contact fields blank","Campaign":"Sarjapur Plots Q2"}
OUTPUT: {"created_at":"","name":"Unknown Visitor","email":"","country_code":"","mobile_without_country_code":"","company":"","city":"","state":"","country":"","lead_owner":"","crm_status":"","crm_note":"","data_source":"","possession_time":"","description":"","skip":true,"skip_reason":"no email or mobile number found"}
`.trim();
}

export function buildUserMessage(
  headers: string[],
  rows: RawCsvRow[],
  meta: BatchMeta
): string {
  return `
Batch ${meta.batchIndex + 1} of ${meta.totalBatchesInJob} for job ${meta.jobId}.

Source CSV headers (for context only — do not include this line in output):
${JSON.stringify(headers)}

Map the following ${rows.length} rows into the CRM schema. Return a JSON array
of exactly ${rows.length} objects, in the same order as the input rows below.

INPUT_ROWS:
${JSON.stringify(rows, null, 0)}
`.trim();
}

export function buildMessages(
  headers: string[],
  rows: RawCsvRow[],
  meta: BatchMeta
) {
  return [
    { role: "system" as const, content: buildSystemPrompt() },
    { role: "system" as const, content: buildFewShotExamples() },
    { role: "user" as const, content: buildUserMessage(headers, rows, meta) },
  ];
}
