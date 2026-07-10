"use client";

import React, { useCallback } from "react";
import { useDropzone } from "react-dropzone";
import { UploadCloud, FileSpreadsheet } from "lucide-react";

interface FileDropzoneProps {
  onFileSelect: (file: File) => void;
  selectedFile: File | null;
  disabled?: boolean;
}

export function FileDropzone({ onFileSelect, selectedFile, disabled }: FileDropzoneProps) {
  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      if (acceptedFiles.length > 0) {
        onFileSelect(acceptedFiles[0]);
      }
    },
    [onFileSelect]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "text/csv": [".csv"],
    },
    multiple: false,
    disabled,
  });

  return (
    <div
      {...getRootProps()}
      className={`relative overflow-hidden cursor-pointer rounded-2xl border-2 border-dashed p-10 text-center transition-all duration-300 ${
        isDragActive
          ? "border-emerald-500 bg-emerald-500/5 scale-[0.99]"
          : selectedFile
          ? "border-emerald-500/30 bg-emerald-500/5 hover:border-emerald-500/60"
          : "border-slate-700 bg-slate-900/40 hover:border-slate-500 hover:bg-slate-900/60"
      } ${disabled ? "opacity-50 cursor-not-allowed pointer-events-none" : ""}`}
    >
      <input {...getInputProps()} />
      <div className="flex flex-col items-center justify-center space-y-4">
        <div className={`p-4 rounded-full transition-colors duration-300 ${
          selectedFile ? "bg-emerald-500/20 text-emerald-400" : "bg-slate-800/80 text-slate-400"
        }`}>
          {selectedFile ? (
            <FileSpreadsheet className="h-10 w-10 animate-bounce" />
          ) : (
            <UploadCloud className="h-10 w-10" />
          )}
        </div>

        {selectedFile ? (
          <div>
            <p className="text-lg font-medium text-emerald-400 truncate max-w-md mx-auto">
              {selectedFile.name}
            </p>
            <p className="text-sm text-slate-400 mt-1">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB • Ready to import
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="text-lg font-medium text-slate-200">
              {isDragActive ? "Drop your CSV here" : "Drag & drop your CSV file"}
            </p>
            <p className="text-sm text-slate-400">
              or click to browse from your computer
            </p>
            <p className="text-xs text-slate-500 pt-2">
              Supports CSV formats up to 50MB
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
