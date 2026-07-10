import { RawCsvRow } from "../../types/crm-record.ts";
import { BatchMeta } from "./prompts/prompt-builder.ts";

export interface AiProvider {
  mapBatch(
    headers: string[],
    rows: RawCsvRow[],
    meta: BatchMeta
  ): Promise<string>;
}
