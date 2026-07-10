/**
 * Few-shot examples embedded in the batch prompt.
 */
export interface FewShotExample {
  description: string;
  headerRow: string[];
  rows: Record<string, string>[];
  expectedOutputNote: string;
  modelOutput: object;
}

export const FEW_SHOT_EXAMPLES: FewShotExample[] = [
  {
    description: "Facebook Lead Ads export — generic instant-form column names, multiple phone numbers in one field",
    headerRow: ["full_name", "email_address", "phone_number", "ad_name", "campaign_name", "created_time"],
    rows: [
      {
        full_name: "Ankit Verma",
        email_address: "ankit.verma@gmail.com",
        phone_number: "9820011223 / 9820099887",
        ad_name: "Sarjapur Plots - Weekend Offer",
        campaign_name: "Sarjapur_Plots_July",
        created_time: "07/09/2026 6:45 PM",
      },
      {
        full_name: "Meena Iyer",
        email_address: "",
        phone_number: "",
        ad_name: "Meridian Tower Launch",
        campaign_name: "Meridian_Retarget",
        created_time: "07/09/2026 6:50 PM",
      },
    ],
    expectedOutputNote:
      "Row 0: two phone numbers -> first goes to mobile_without_country_code, second appended to crm_note. Campaign name maps to a known data_source (sarjapur_plots). Row 1: no email AND no phone -> skipped.",
    modelOutput: {
      results: [
        {
          row_index: 0,
          is_valid: true,
          record: {
            created_at: "2026-07-09 18:45:00",
            name: "Ankit Verma",
            email: "ankit.verma@gmail.com",
            country_code: "+91",
            mobile_without_country_code: "9820011223",
            company: "",
            city: "",
            state: "",
            country: "India",
            lead_owner: "",
            crm_status: "",
            crm_note: "Additional phone number: 9820099887; Ad: Sarjapur Plots - Weekend Offer",
            data_source: "sarjapur_plots",
            possession_time: "",
            description: "",
          },
        },
        {
          row_index: 1,
          is_valid: false,
          skip_reason: "No email or mobile number present in any column.",
        },
      ],
    },
  },
  {
    description: "Real Estate CRM export — different field names, possession date, lead owner column, status uses free text",
    headerRow: ["Client Name", "Contact No", "Email ID", "Project Interested", "Possession", "Assigned To", "Stage", "Remarks"],
    rows: [
      {
        "Client Name": "Fatima Sheikh",
        "Contact No": "+91-9900112233",
        "Email ID": "fatima.s@example.com, fatima.work@company.com",
        "Project Interested": "Eden Park Phase 2",
        Possession: "Dec 2027",
        "Assigned To": "rahul.sales@groweasy.ai",
        Stage: "Booking confirmed, advance paid",
        Remarks: "Prefers 3BHK, budget flexible",
      },
    ],
    expectedOutputNote:
      "Two emails present -> first used, second appended to crm_note. 'Booking confirmed' maps to SALE_DONE. Project name maps confidently to eden_park data_source. Country code parsed out of the combined phone string.",
    modelOutput: {
      results: [
        {
          row_index: 0,
          is_valid: true,
          record: {
            created_at: "",
            name: "Fatima Sheikh",
            email: "fatima.s@example.com",
            country_code: "+91",
            mobile_without_country_code: "9900112233",
            company: "",
            city: "",
            state: "",
            country: "India",
            lead_owner: "rahul.sales@groweasy.ai",
            crm_status: "SALE_DONE",
            crm_note: "Additional email: fatima.work@company.com; Prefers 3BHK, budget flexible",
            data_source: "eden_park",
            possession_time: "Dec 2027",
            description: "Interested in Eden Park Phase 2",
          },
        },
      ],
    },
  },
];
