"use client";

import React, { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

interface VirtualizedTableProps {
  headers: string[];
  rows: Record<string, string>[];
  maxHeight?: string;
}

export function VirtualizedTable({ headers, rows, maxHeight = "500px" }: VirtualizedTableProps) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 45, // Estimated row height in pixels
    overscan: 10,
  });

  return (
    <div className="w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950/60 backdrop-blur-sm shadow-2xl">
      <div
        ref={parentRef}
        style={{
          maxHeight,
          overflowY: "auto",
          overflowX: "auto",
        }}
        className="w-full relative scrollbar-thin scrollbar-thumb-slate-800"
      >
        <div className="min-w-max text-left text-sm text-slate-300">
          {/* Header Row */}
          <div className="sticky top-0 z-20 bg-slate-900 shadow-md flex items-center border-b border-slate-850">
            <div className="px-4 py-3.5 font-semibold text-slate-200 w-16 text-center shrink-0">
              #
            </div>
            {headers.map((header) => (
              <div
                key={header}
                className="px-4 py-3.5 font-semibold text-slate-200 whitespace-nowrap w-[200px] shrink-0"
              >
                {header}
              </div>
            ))}
          </div>

          {/* Body Container */}
          <div
            style={{
              height: `${rowVirtualizer.getTotalSize()}px`,
              position: "relative",
              width: "100%",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              const isEven = virtualRow.index % 2 === 0;

              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                  className={`flex items-center border-b border-slate-900 transition-colors duration-150 hover:bg-slate-900/40 ${
                    isEven ? "bg-slate-950/30" : "bg-slate-950/10"
                  }`}
                >
                  <div className="px-4 py-2 text-slate-500 text-center w-16 whitespace-nowrap shrink-0">
                    {virtualRow.index + 1}
                  </div>
                  {headers.map((header) => (
                    <div
                      key={header}
                      className="px-4 py-2 truncate text-slate-300 w-[200px] shrink-0"
                    >
                      {row[header] !== undefined && row[header] !== null
                        ? String(row[header])
                        : ""}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>

        {rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-slate-500">
            No rows to display.
          </div>
        )}
      </div>
    </div>
  );
}
