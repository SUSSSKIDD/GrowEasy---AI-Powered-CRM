import { z } from "zod";

export const CRM_STATUS_VALUES = [
  "GOOD_LEAD_FOLLOW_UP",
  "DID_NOT_CONNECT",
  "BAD_LEAD",
  "SALE_DONE",
] as const;

export const DATA_SOURCE_VALUES = [
  "leads_on_demand",
  "meridian_tower",
  "eden_park",
  "varah_swamy",
  "sarjapur_plots",
] as const;

export const CrmStatusEnum = z.enum(CRM_STATUS_VALUES);
export const DataSourceEnum = z.enum([...DATA_SOURCE_VALUES, ""] as [string, ...string[]]);

export const CrmRecordSchema = z.object({
  created_at: z
    .string()
    .refine((val) => val === "" || !Number.isNaN(new Date(val).getTime()), {
      message: "created_at must be parseable by `new Date(created_at)`",
    }),
  name: z.string(),
  email: z.string(),
  country_code: z.string(),
  mobile_without_country_code: z.string(),
  company: z.string(),
  city: z.string(),
  state: z.string(),
  country: z.string(),
  lead_owner: z.string(),
  // Intentionally z.string() to prevent LLM hallucinations from failing the whole batch validation.
  // Sanitized to the allowed enums downstream in response-validator.ts.
  crm_status: z.string(),
  crm_note: z.string(),
  data_source: z.string(),
  possession_time: z.string(),
  description: z.string(),
});

export type CrmRecord = z.infer<typeof CrmRecordSchema>;

export const AiRowResultSchema = z.object({
  row_index: z.number().int().nonnegative(),
  is_valid: z.boolean(),
  skip_reason: z.string().optional(),
  record: CrmRecordSchema.optional(),
});

export const AiBatchResponseSchema = z.object({
  results: z.array(AiRowResultSchema),
});

export type AiRowResult = z.infer<typeof AiRowResultSchema>;
export type AiBatchResponse = z.infer<typeof AiBatchResponseSchema>;

export type RawCsvRow = Record<string, string>;
