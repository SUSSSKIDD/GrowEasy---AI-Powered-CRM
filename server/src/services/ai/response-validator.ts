import {
  AiBatchResponseSchema,
  CRM_STATUS_VALUES,
  DATA_SOURCE_VALUES,
  CrmRecord,
  RawCsvRow,
} from "../../types/crm-record";

export interface ImportedRecord extends CrmRecord {}

export interface SkippedRecord {
  rowIndex: number;
  reason: string;
  raw: RawCsvRow;
}

export interface BatchValidationResult {
  imported: ImportedRecord[];
  skipped: SkippedRecord[];
}

function escapeLineBreaks(value: string): string {
  return value.replace(/\r\n|\r|\n/g, "\\n");
}

function isValidDate(value: string): boolean {
  if (!value) return true;
  const d = new Date(value);
  return !Number.isNaN(d.getTime());
}

function sanitizeEnum<T extends readonly string[]>(
  value: string,
  allowed: T
): string {
  return (allowed as readonly string[]).includes(value) ? value : "";
}

export function parseAiJson(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "");
  return JSON.parse(cleaned);
}

export function validateAndNormalizeBatch(
  aiResponseJson: unknown,
  inputRows: RawCsvRow[]
): BatchValidationResult {
  let normalizedJson = aiResponseJson;
  if (Array.isArray(aiResponseJson)) {
    normalizedJson = {
      results: aiResponseJson.map((item, idx) => {
        if ("is_valid" in item) {
          return item;
        }
        const skip = item.skip || false;
        return {
          row_index: idx,
          is_valid: !skip,
          skip_reason: item.skip_reason || "",
          record: item,
        };
      }),
    };
  }

  const parsed = AiBatchResponseSchema.safeParse(normalizedJson);
  if (!parsed.success) {
    throw new Error(
      `AI batch response failed schema validation: ${parsed.error.message}`
    );
  }

  const { results } = parsed.data;

  const imported: ImportedRecord[] = [];
  const skipped: SkippedRecord[] = [];

  results.forEach((rowResult) => {
    const i = rowResult.row_index;
    const rawRow = inputRows[i];
    if (!rawRow) {
      return;
    }

    if (!rowResult.is_valid || !rowResult.record) {
      skipped.push({
        rowIndex: i,
        reason: rowResult.skip_reason || "no email or mobile number found",
        raw: rawRow,
      });
      return;
    }

    const { record } = rowResult;

    const hasEmail = record.email.trim().length > 0;
    const hasMobile = record.mobile_without_country_code.trim().length > 0;

    if (!hasEmail && !hasMobile) {
      skipped.push({
        rowIndex: i,
        reason: "no email or mobile number found",
        raw: rawRow,
      });
      return;
    }

    const crmNote = escapeLineBreaks(record.crm_note);
    const createdAt = isValidDate(record.created_at) ? record.created_at : "";
    const crmStatus = sanitizeEnum(record.crm_status, CRM_STATUS_VALUES) as "GOOD_LEAD_FOLLOW_UP" | "DID_NOT_CONNECT" | "BAD_LEAD" | "SALE_DONE" | "";
    const dataSource = sanitizeEnum(record.data_source, DATA_SOURCE_VALUES) as "leads_on_demand" | "meridian_tower" | "eden_park" | "varah_swamy" | "sarjapur_plots" | "";

    imported.push({
      created_at: createdAt,
      name: record.name,
      email: record.email,
      country_code: record.country_code,
      mobile_without_country_code: record.mobile_without_country_code,
      company: record.company,
      city: record.city,
      state: record.state,
      country: record.country,
      lead_owner: record.lead_owner,
      crm_status: crmStatus,
      crm_note: crmNote,
      data_source: dataSource,
      possession_time: escapeLineBreaks(record.possession_time),
      description: escapeLineBreaks(record.description),
    });
  });

  return { imported, skipped };
}
