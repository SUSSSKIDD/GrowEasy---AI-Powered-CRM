import { CRM_STATUS_VALUES, DATA_SOURCE_VALUES } from "../../../types/crm-record";

/**
 * JSON Schema used for structured output enforcement.
 */
export const CRM_BATCH_RESPONSE_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["results"],
  properties: {
    results: {
      type: "array",
      description:
        "One entry per input row, in the SAME order as the input rows were provided. Never omit a row.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["row_index", "is_valid"],
        properties: {
          row_index: {
            type: "integer",
            description: "The 0-based index of this row within the current batch, matching the input order exactly.",
          },
          is_valid: {
            type: "boolean",
            description:
              "false if this row has NEITHER a usable email NOR a usable mobile number anywhere in its fields. true otherwise.",
          },
          skip_reason: {
            type: "string",
            description: "Required and only present when is_valid=false. One short sentence, e.g. 'No email or mobile number present in any column.'",
          },
          record: {
            type: "object",
            description: "Required and only present when is_valid=true.",
            additionalProperties: false,
            required: [
              "created_at",
              "name",
              "email",
              "country_code",
              "mobile_without_country_code",
              "company",
              "city",
              "state",
              "country",
              "lead_owner",
              "crm_status",
              "crm_note",
              "data_source",
              "possession_time",
              "description",
            ],
            properties: {
              created_at: {
                type: "string",
                description:
                  "Lead creation date/time, normalized to a string parseable by JavaScript `new Date(created_at)`, e.g. '2026-05-13 14:20:48'. Empty string if genuinely absent from the row.",
              },
              name: { type: "string", description: "Lead's full name. Empty string if not present." },
              email: {
                type: "string",
                description:
                  "The FIRST email address found for this lead. If multiple emails exist for the same lead, put only the first here and append the rest into crm_note.",
              },
              country_code: {
                type: "string",
                description: "Phone country code including the leading '+', e.g. '+91'. Infer from phone format/locale context when possible; empty string if unknown.",
              },
              mobile_without_country_code: {
                type: "string",
                description:
                  "The FIRST mobile number found, digits only, WITHOUT the country code. If multiple numbers exist, put only the first here and append the rest into crm_note.",
              },
              company: { type: "string", description: "Company / organization name. Empty string if not present." },
              city: { type: "string" },
              state: { type: "string" },
              country: { type: "string" },
              lead_owner: { type: "string", description: "Person/agent responsible for this lead, if identifiable (e.g. an assigned-to or owner column). Empty string if not present." },
              crm_status: {
                type: "string",
                enum: [...CRM_STATUS_VALUES, ""],
                description:
                  "Map any status/stage/outcome-like column to EXACTLY one of the allowed enum values, or '' if no confident match exists. Never invent a value outside this list.",
              },
              crm_note: {
                type: "string",
                description:
                  "Remarks, follow-up notes, extra emails/numbers beyond the first, or any useful info that doesn't fit another field. Join multiple items with '; '.",
              },
              data_source: {
                type: "string",
                enum: [...DATA_SOURCE_VALUES, ""],
                description: "Map to EXACTLY one of the allowed enum values only if confident; otherwise ''. Never guess.",
              },
              possession_time: { type: "string", description: "Property possession timeframe, if this is a real-estate-style lead. Empty string otherwise." },
              description: { type: "string", description: "Any additional descriptive context not captured elsewhere. Empty string if none." },
            },
          },
        },
      },
    },
  },
} as const;
