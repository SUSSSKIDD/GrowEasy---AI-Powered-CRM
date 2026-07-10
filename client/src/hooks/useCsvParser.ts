import { useState } from "react";
import Papa from "papaparse";

export interface PreviewData {
  headers: string[];
  rows: Record<string, string>[];
  totalCount: number;
}

export function useCsvParser() {
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsePreview = (file: File): Promise<PreviewData> => {
    return new Promise((resolve, reject) => {
      setParsing(true);
      setError(null);

      const rows: Record<string, string>[] = [];
      let headers: string[] = [];
      let rowCount = 0;

      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        chunk: (results) => {
          rowCount += results.data.length;
          // Capture first 100 rows for the preview
          if (rows.length < 100) {
            if (headers.length === 0 && results.meta.fields) {
              headers = results.meta.fields;
            }
            const remaining = 100 - rows.length;
            rows.push(...(results.data.slice(0, remaining) as Record<string, string>[]));
          }
        },
        complete: () => {
          setParsing(false);
          resolve({
            headers,
            rows,
            totalCount: rowCount,
          });
        },
        error: (err) => {
          setParsing(false);
          setError(err.message);
          reject(err);
        },
      });
    });
  };

  return { parsePreview, parsing, error };
}
