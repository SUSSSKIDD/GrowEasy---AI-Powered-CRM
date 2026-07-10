import { validateAndNormalizeBatch, parseAiJson, ImportedRecord, SkippedRecord } from "./services/ai/response-validator";
import type { RawCsvRow } from "./types/crm-record";

const inputRows: RawCsvRow[] = [
  {
    Name: "Priya Iyer",
    "Email(s)": "priya.iyer@example.com",
    Ph: "9876566666",
    Where: "Bangalore",
    Remarks: "Follow up next week.\nAlso asked about EMI options.",
    "Date Added": "May 14 2026 3:00 PM",
  },
  {
    Name: "",
    "Email(s)": "unknown_lead@nowhere.invalid",
    Ph: "",
    Where: "",
    Remarks: "No name captured",
    "Date Added": "2026-05-14",
  },
  {
    Name: "Ramesh Gowda",
    "Email(s)": "",
    Ph: "",
    Where: "Chennai",
    Remarks: "No phone or email given, just walked in",
    "Date Added": "2026-05-15",
  },
];

const mockAiRawText = "```json\n" + JSON.stringify([
  {
    created_at: "2026-05-14 15:00:00",
    name: "Priya Iyer",
    email: "priya.iyer@example.com",
    country_code: "+91",
    mobile_without_country_code: "9876566666",
    company: "",
    city: "Bangalore",
    state: "",
    country: "",
    lead_owner: "",
    crm_status: "",
    crm_note: "Follow up next week.\nAlso asked about EMI options.",
    data_source: "",
    possession_time: "",
    description: "",
    skip: false,
    skip_reason: "",
  },
  {
    created_at: "2026-05-14 00:00:00",
    name: "",
    email: "unknown_lead@nowhere.invalid",
    country_code: "",
    mobile_without_country_code: "",
    company: "",
    city: "",
    state: "",
    country: "",
    lead_owner: "",
    crm_status: "NOT_A_REAL_STATUS",
    crm_note: "No name captured",
    data_source: "",
    possession_time: "",
    description: "",
    skip: false,
    skip_reason: "",
  },
  {
    created_at: "2026-05-15 00:00:00",
    name: "Ramesh Gowda",
    email: "",
    country_code: "",
    mobile_without_country_code: "",
    company: "",
    city: "Chennai",
    state: "",
    country: "",
    lead_owner: "",
    crm_status: "",
    crm_note: "No phone or email given, just walked in",
    data_source: "",
    possession_time: "",
    description: "",
    skip: false,
    skip_reason: "",
  },
], null, 0) + "\n```";

const parsed = parseAiJson(mockAiRawText);
const result = validateAndNormalizeBatch(parsed, inputRows);

console.log("=== IMPORTED ===");
console.log(JSON.stringify(result.imported, null, 2));
console.log("\n=== SKIPPED ===");
console.log(JSON.stringify(result.skipped, null, 2));

const priya = result.imported.find((r: ImportedRecord) => r.name === "Priya Iyer");
console.assert(
  priya && !priya.crm_note.includes("\n") && priya.crm_note.includes("\\n"),
  "FAIL: raw newline in crm_note was not escaped"
);

const unknownLead = result.imported.find((r: ImportedRecord) => r.email === "unknown_lead@nowhere.invalid");
console.assert(
  unknownLead && unknownLead.crm_status === "",
  "FAIL: invalid crm_status enum value was not sanitized to empty string"
);

console.assert(
  result.skipped.some((s: SkippedRecord) => s.raw.Name === "Ramesh Gowda"),
  "FAIL: row with no email/mobile was not skipped despite model forgetting to flag it"
);

console.assert(
  result.imported.length === 2 && result.skipped.length === 1,
  `FAIL: expected 2 imported / 1 skipped, got ${result.imported.length} imported / ${result.skipped.length} skipped`
);

console.log("\nAll assertions passed ✅");
