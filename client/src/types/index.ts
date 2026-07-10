export interface CrmRecord {
  created_at: string;
  name: string;
  email: string;
  country_code: string;
  mobile_without_country_code: string;
  company: string;
  city: string;
  state: string;
  country: string;
  lead_owner: string;
  crm_status: string;
  crm_note: string;
  data_source: string;
  possession_time: string;
  description: string;
}

export interface SkippedRecord {
  rowIndex: number;
  reason: string;
  raw: Record<string, string>;
}

export interface JobProgress {
  totalRows: number;
  processedRows: number;
  batchesDone: number;
  batchesTotal: number;
}

export interface JobStatusResponse {
  jobId: string;
  status: "uploading" | "queued" | "parsing" | "mapping" | "done" | "done_with_errors" | "failed";
  filename: string;
  progress: JobProgress;
  createdAt: string;
}

export interface JobResultResponse {
  jobId: string;
  summary: {
    totalRows: number;
    totalImported: number;
    totalSkipped: number;
  };
  records: CrmRecord[];
  skipped: SkippedRecord[];
}
