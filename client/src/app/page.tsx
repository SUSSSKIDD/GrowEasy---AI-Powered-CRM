"use client";

import React, { useState, useEffect, useRef } from "react";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { VirtualizedTable } from "@/components/table/VirtualizedTable";
import { useCsvParser } from "@/hooks/useCsvParser";
import { JobStatusResponse, JobResultResponse } from "@/types";
import {
  Sparkles,
  ArrowRight,
  Loader2,
  CheckCircle2,
  XCircle,
  FileDown,
  AlertTriangle,
  RefreshCw,
  Database,
  BarChart3,
  Clock
} from "lucide-react";
import { HandWrittenTitle } from "@/components/ui/hand-writing-text";
import { AnimatedDownload } from "@/components/ui/animated-download";

export default function Home() {
  // File Preview States
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewHeaders, setPreviewHeaders] = useState<string[]>([]);
  const [previewRows, setPreviewRows] = useState<Record<string, string>[]>([]);
  const [totalRows, setTotalRows] = useState<number>(0);
  
  // Job & Processing States
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null); // "uploading" | "queued" | "mapping" | "done" | "failed"
  const [progress, setProgress] = useState<{ processedRows: number; totalRows: number; doneBatches: number; totalBatches: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  
  // Results States
  const [results, setResults] = useState<JobResultResponse | null>(null);
  const [startTime, setStartTime] = useState<number | null>(null);
  const [eta, setEta] = useState<string | null>(null);

  const { parsePreview, parsing: parsingPreview, error: previewError } = useCsvParser();
  const pollingRef = useRef<NodeJS.Timeout | null>(null);

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  const handleFileSelect = async (file: File) => {
    setSelectedFile(file);
    setJobId(null);
    setStatus(null);
    setProgress(null);
    setResults(null);
    setStartTime(null);
    setEta(null);
    setError(null);

    try {
      const data = await parsePreview(file);
      setPreviewHeaders(data.headers);
      setPreviewRows(data.rows);
      setTotalRows(data.totalCount);
    } catch (err) {
      setError("Failed to parse CSV file locally. Please ensure the file is well-formed.");
    }
  };

  const handleConfirmImport = async () => {
    if (!selectedFile) return;

    setStatus("uploading");
    setError(null);

    try {
      // 1. Get Presigned S3 Upload URL from Backend
      const uploadInitRes = await fetch(`${API_BASE_URL}/api/upload?filename=${encodeURIComponent(selectedFile.name)}`, {
        method: "POST",
      });

      if (!uploadInitRes.ok) {
        throw new Error("Failed to initialize upload session with the server.");
      }

      const { uploadUrl, jobId } = await uploadInitRes.json();
      setJobId(jobId);

      // 2. Upload file directly to S3 Bucket
      const uploadFileRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": "text/csv",
        },
        body: selectedFile,
      });

      if (!uploadFileRes.ok) {
        throw new Error("Failed to upload CSV file directly to storage.");
      }

      // 3. Trigger backend S3 processing job
      const triggerRes = await fetch(`${API_BASE_URL}/api/import`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jobId }),
      });

      if (!triggerRes.ok) {
        throw new Error("Failed to trigger import processing on backend.");
      }

      // 4. Poll status
      pollJobStatus(jobId);
    } catch (err) {
      setStatus(null);
      setError((err as Error).message || "An unexpected error occurred during import.");
    }
  };

  const pollJobStatus = (targetJobId: string) => {
    if (pollingRef.current) clearInterval(pollingRef.current);

    const start = Date.now();
    setStartTime(start);
    setEta("Calculating...");

    pollingRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/import/${targetJobId}/status`);
        if (!res.ok) {
          throw new Error("Failed to fetch job processing status.");
        }

        const data: JobStatusResponse = await res.json();
        setStatus(data.status);
        setProgress({
          processedRows: data.progress.processedRows,
          totalRows: data.progress.totalRows,
          doneBatches: data.progress.batchesDone,
          totalBatches: data.progress.batchesTotal,
        });

        if (data.progress.batchesTotal > 0 && data.progress.batchesDone > 0) {
          const elapsedSeconds = (Date.now() - start) / 1000;
          const progressFraction = data.progress.batchesDone / data.progress.batchesTotal;
          
          if (progressFraction < 1) {
            const totalEstimatedSeconds = elapsedSeconds / progressFraction;
            const remainingSeconds = Math.max(0, totalEstimatedSeconds - elapsedSeconds);
            const minutes = Math.floor(remainingSeconds / 60);
            const seconds = Math.floor(remainingSeconds % 60);
            setEta(`${minutes}m ${seconds}s remaining`);
          } else {
            setEta("Finalizing...");
          }
        } else {
          setEta("Queue scheduling...");
        }

        if (data.status === "done" || data.status === "done_with_errors") {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setEta(null);
          fetchFinalResults(targetJobId);
        } else if (data.status === "failed") {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setEta(null);
          setError("The AI mapping job failed. Please check your backend logs or try again.");
        }
      } catch (err) {
        loggerLog("Polling error: " + (err as Error).message);
      }
    }, 1500);
  };

  const fetchFinalResults = async (targetJobId: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/import/${targetJobId}/result`);
      if (!res.ok) {
        throw new Error("Failed to download finalized import results.");
      }

      const data: JobResultResponse = await res.json();
      setResults(data);
    } catch (err) {
      setError((err as Error).message || "Failed to load results.");
    }
  };

  const downloadJson = () => {
    if (!results) return;
    const blob = new Blob([JSON.stringify(results.records, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mapped-leads-${jobId}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsv = () => {
    if (!results || results.records.length === 0) return;
    
    // Build CSV content
    const headers = Object.keys(results.records[0]);
    const csvContent = [
      headers.join(","),
      ...results.records.map((r: any) =>
        headers
          .map((h) => {
            const val = String(r[h] || "").replace(/"/g, '""');
            return val.includes(",") || val.includes("\n") || val.includes('"') ? `"${val}"` : val;
          })
          .join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `mapped-leads-${jobId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const loggerLog = (msg: string) => {
    console.log(`[GrowEasy Importer] ${msg}`);
  };

  const getStepNumber = () => {
    if (!selectedFile) return 1;
    if (status === "uploading" || status === "queued" || status === "mapping") return 2;
    if (status === "done" || results) return 3;
    return 1;
  };

  return (
    <main className="min-h-screen bg-[#07080f] py-12 px-6 relative overflow-hidden">
      {/* Background Neon Glows */}
      <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] bg-purple-500/10 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[500px] h-[500px] bg-emerald-500/5 rounded-full blur-[120px] pointer-events-none" />

      <div className="max-w-6xl mx-auto space-y-10 relative z-10">
        {/* Header */}
        <header className="border-b border-slate-900 pb-8 space-y-6">
          <HandWrittenTitle 
            title="GrowEasy AI" 
            subtitle="Intelligently extract and map CRM leads from any CSV layout using advanced AI processing" 
          />
          
          <div className="flex justify-center">
            {/* Stepper */}
            <div className="flex items-center space-x-3 bg-slate-950/60 border border-slate-800 p-2.5 rounded-xl backdrop-blur-sm">
              {[1, 2, 3].map((num) => (
                <React.Fragment key={num}>
                  <div
                    className={`flex items-center justify-center h-8 w-8 rounded-lg text-sm font-bold transition-all duration-300 ${
                      getStepNumber() === num
                        ? "bg-emerald-500 text-slate-950 shadow-[0_0_15px_rgba(16,185,129,0.4)]"
                        : getStepNumber() > num
                        ? "bg-slate-800 text-slate-400"
                        : "bg-slate-900/40 text-slate-600"
                    }`}
                  >
                    {num}
                  </div>
                  {num < 3 && <ArrowRight className="h-4 w-4 text-slate-800" />}
                </React.Fragment>
              ))}
            </div>
          </div>
        </header>

        {/* Error Messaging */}
        {(error || previewError) && (
          <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-200 rounded-2xl flex items-start space-x-3 backdrop-blur-md">
            <XCircle className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-red-300">Import Process Alert</p>
              <p className="text-sm text-red-200">{error || previewError}</p>
            </div>
          </div>
        )}

        {/* STEP 1: UPLOAD AND PREVIEW */}
        {getStepNumber() === 1 && (
          <section className="space-y-6">
            <FileDropzone onFileSelect={handleFileSelect} selectedFile={selectedFile} />
            
            {parsingPreview && (
              <div className="flex items-center justify-center space-x-2 text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>Reading CSV schema...</span>
              </div>
            )}

            {previewRows.length > 0 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold text-slate-200">
                    Source Document Preview ({totalRows} rows)
                  </h3>
                  <button
                    onClick={handleConfirmImport}
                    className="flex items-center space-x-2 bg-gradient-to-r from-emerald-500 to-teal-600 text-slate-950 px-6 py-2.5 rounded-xl font-semibold hover:from-emerald-400 hover:to-teal-500 transition-all duration-300 shadow-[0_0_20px_rgba(16,185,129,0.2)] hover:shadow-[0_0_25px_rgba(16,185,129,0.3)] cursor-pointer"
                  >
                    <span>Confirm & Map via AI</span>
                    <Sparkles className="h-4 w-4" />
                  </button>
                </div>
                <VirtualizedTable headers={previewHeaders} rows={previewRows} />
              </div>
            )}
          </section>
        )}

        {/* STEP 2: PROCESSING & AI MAPPING */}
        {getStepNumber() === 2 && (
          <section className="bg-slate-950/60 border border-slate-900 rounded-3xl p-8 backdrop-blur-md max-w-2xl mx-auto space-y-6 text-center shadow-2xl relative overflow-hidden flex flex-col items-center">
            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-purple-600 animate-pulse" />
            
            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-slate-200">AI Extraction In Progress</h2>
              <p className="text-slate-400 text-sm">
                Mapping messy fields and validating leads into GrowEasy CRM schema.
              </p>
            </div>

            {/* Custom AnimatedDownload Component */}
            <div className="w-full flex justify-center py-4">
              <AnimatedDownload 
                isAnimating={status === "mapping" || status === "uploading" || status === "queued"} 
                className="max-w-md"
              />
            </div>

            {/* Progress indicators */}
            {progress && (
              <div className="space-y-4 pt-2 w-full max-w-md text-left">
                <div className="flex justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Batch {progress.doneBatches} of {progress.totalBatches} ({Math.round((progress.doneBatches / (progress.totalBatches || 1)) * 100)}%)
                  </span>
                  <span>{progress.processedRows} of {progress.totalRows} leads mapped</span>
                </div>
                <div className="flex justify-between items-center text-xs text-slate-500">
                  <span className="italic">
                    Status: {status === "mapping" ? "Running AI batch maps..." : "Queue scheduling..."}
                  </span>
                  {eta && (
                    <span className="font-semibold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
                      ETA: {eta}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {/* STEP 3: RESULTS & LOGS */}
        {getStepNumber() === 3 && results && (
          <section className="space-y-8 animate-fade-in">
            {/* Stat Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-slate-950/40 border border-slate-900 p-6 rounded-2xl flex items-center space-x-4 backdrop-blur-sm">
                <span className="p-3.5 bg-slate-900 rounded-xl text-slate-400">
                  <BarChart3 className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Total Uploaded</p>
                  <p className="text-2xl font-bold text-slate-200">{results.summary.totalRows}</p>
                </div>
              </div>

              <div className="bg-emerald-500/5 border border-emerald-500/10 p-6 rounded-2xl flex items-center space-x-4 backdrop-blur-sm">
                <span className="p-3.5 bg-emerald-500/10 rounded-xl text-emerald-400">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">Imported successfully</p>
                  <p className="text-2xl font-bold text-emerald-400">{results.summary.totalImported}</p>
                </div>
              </div>

              <div className="bg-amber-500/5 border border-amber-500/10 p-6 rounded-2xl flex items-center space-x-4 backdrop-blur-sm">
                <span className="p-3.5 bg-amber-500/10 rounded-xl text-amber-500">
                  <AlertTriangle className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">Skipped Records</p>
                  <p className="text-2xl font-bold text-amber-400">{results.summary.totalSkipped}</p>
                </div>
              </div>
            </div>

            {/* Actions & Mapped Table */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <h3 className="text-lg font-semibold text-slate-200">
                  Mapped Records ({results.records.length})
                </h3>
                
                <div className="flex items-center gap-3">
                  <button
                    onClick={downloadJson}
                    className="flex items-center space-x-2 bg-slate-900 border border-slate-800 text-slate-300 hover:text-white px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer"
                  >
                    <FileDown className="h-4 w-4" />
                    <span>Download JSON</span>
                  </button>

                  <button
                    onClick={downloadCsv}
                    className="flex items-center space-x-2 bg-emerald-500 text-slate-950 px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-emerald-400 transition-all duration-200 shadow-md cursor-pointer"
                  >
                    <FileDown className="h-4 w-4" />
                    <span>Download CSV</span>
                  </button>
                </div>
              </div>

              {results.records.length > 0 ? (
                <VirtualizedTable
                  headers={Object.keys(results.records[0])}
                  rows={results.records as any}
                  maxHeight="400px"
                />
              ) : (
                <div className="p-8 text-center text-slate-500 border border-dashed border-slate-800 rounded-2xl">
                  No records were successfully mapped.
                </div>
              )}
            </div>

            {/* Skipped Table */}
            {results.skipped.length > 0 && (
              <div className="space-y-4 pt-4">
                <h3 className="text-lg font-semibold text-amber-400 flex items-center gap-2">
                  <AlertTriangle className="h-5 w-5" />
                  Skipped Records Detail ({results.skipped.length})
                </h3>
                
                <div className="overflow-hidden rounded-xl border border-amber-500/10 bg-amber-500/5 backdrop-blur-sm">
                  <div className="max-h-[300px] overflow-y-auto scrollbar-thin">
                    <table className="w-full text-left text-sm text-slate-300 border-collapse">
                      <thead className="sticky top-0 bg-slate-950/80 border-b border-amber-500/10">
                        <tr>
                          <th className="px-4 py-3 font-semibold text-slate-200 w-16 text-center">Row</th>
                          <th className="px-4 py-3 font-semibold text-slate-200 w-64">Skip Reason</th>
                          <th className="px-4 py-3 font-semibold text-slate-200">Raw Data Captured</th>
                        </tr>
                      </thead>
                      <tbody>
                        {results.skipped.map((s, idx) => (
                          <tr key={idx} className="border-b border-slate-900/60 hover:bg-slate-900/10">
                            <td className="px-4 py-3 text-slate-500 text-center w-16">{s.rowIndex + 1}</td>
                            <td className="px-4 py-3 text-amber-400/90 font-medium w-64">{s.reason}</td>
                            <td className="px-4 py-3 text-slate-400 font-mono text-xs truncate max-w-[400px]">
                              {JSON.stringify(s.raw)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Reset Button */}
            <div className="flex justify-center pt-6">
              <button
                onClick={() => {
                  setSelectedFile(null);
                  setPreviewHeaders([]);
                  setPreviewRows([]);
                  setJobId(null);
                  setStatus(null);
                  setProgress(null);
                  setResults(null);
                  setError(null);
                }}
                className="flex items-center space-x-2 border border-slate-800 text-slate-400 hover:text-slate-200 px-6 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>Upload Another File</span>
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
