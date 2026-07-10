import { validateAndNormalizeBatch, parseAiJson } from "../../src/services/ai/response-validator";
import { RawCsvRow } from "../../src/types/crm-record";

describe("Response Validator & Normalizer Unit Tests", () => {
  it("should parse AI json, stripping backticks and markdown block formatters", () => {
    const rawMarkdownText = "```json\n{ \"results\": [] }\n```";
    const parsed = parseAiJson(rawMarkdownText);
    expect(parsed).toEqual({ results: [] });
  });

  it("should successfully validate and normalize correct lead entries", () => {
    const rawRows: RawCsvRow[] = [
      {
        Name: "Ankit Verma",
        "Email ID": "ankit@example.com",
        Phone: "9820011223",
      },
    ];

    const mockAiOutput = [
      {
        created_at: "2026-07-09 18:45:00",
        name: "Ankit Verma",
        email: "ankit@example.com",
        country_code: "+91",
        mobile_without_country_code: "9820011223",
        company: "",
        city: "",
        state: "",
        country: "India",
        lead_owner: "",
        crm_status: "GOOD_LEAD_FOLLOW_UP",
        crm_note: "Interested in plots",
        data_source: "sarjapur_plots",
        possession_time: "",
        description: "",
        skip: false,
        skip_reason: "",
      },
    ];

    const result = validateAndNormalizeBatch(mockAiOutput, rawRows);
    expect(result.imported.length).toBe(1);
    expect(result.skipped.length).toBe(0);
    expect(result.imported[0].name).toBe("Ankit Verma");
    expect(result.imported[0].crm_status).toBe("GOOD_LEAD_FOLLOW_UP");
  });

  it("should sanitize out-of-range crm_status and data_source to empty string", () => {
    const rawRows: RawCsvRow[] = [
      {
        Name: "Ankit",
        Email: "ankit@example.com",
      },
    ];

    const mockAiOutput = [
      {
        created_at: "",
        name: "Ankit",
        email: "ankit@example.com",
        country_code: "",
        mobile_without_country_code: "",
        company: "",
        city: "",
        state: "",
        country: "",
        lead_owner: "",
        crm_status: "INVALID_STATUS",
        crm_note: "",
        data_source: "INVALID_CAMPAIGN",
        possession_time: "",
        description: "",
        skip: false,
      },
    ];

    const result = validateAndNormalizeBatch(mockAiOutput, rawRows);
    expect(result.imported[0].crm_status).toBe("");
    expect(result.imported[0].data_source).toBe("");
  });

  it("should escape line breaks inside text fields to preserve single CSV row formatting", () => {
    const rawRows: RawCsvRow[] = [
      {
        Name: "Ankit",
        Email: "ankit@example.com",
      },
    ];

    const mockAiOutput = [
      {
        created_at: "",
        name: "Ankit",
        email: "ankit@example.com",
        country_code: "",
        mobile_without_country_code: "",
        company: "",
        city: "",
        state: "",
        country: "",
        lead_owner: "",
        crm_status: "",
        crm_note: "Line 1\nLine 2\r\nLine 3",
        data_source: "",
        possession_time: "",
        description: "",
      },
    ];

    const result = validateAndNormalizeBatch(mockAiOutput, rawRows);
    expect(result.imported[0].crm_note).toBe("Line 1\\nLine 2\\nLine 3");
  });

  it("should skip records that do not contain an email and do not contain a mobile phone", () => {
    const rawRows: RawCsvRow[] = [
      {
        Name: "Anonymous",
        Remarks: "Walk in guest",
      },
    ];

    const mockAiOutput = [
      {
        created_at: "",
        name: "Anonymous",
        email: "",
        country_code: "",
        mobile_without_country_code: "",
        company: "",
        city: "",
        state: "",
        country: "",
        lead_owner: "",
        crm_status: "",
        crm_note: "No contact info",
        data_source: "",
        possession_time: "",
        description: "",
        skip: false,
      },
    ];

    const result = validateAndNormalizeBatch(mockAiOutput, rawRows);
    expect(result.imported.length).toBe(0);
    expect(result.skipped.length).toBe(1);
    expect(result.skipped[0].reason).toContain("no email or mobile number found");
  });
});
