"use client";

import { useState } from "react";
import { Layers, ChevronDown, ChevronRight, Coins } from "lucide-react";
import type { SpanRecord } from "@/lib/types";
import { formatLatency, getLayerStyle } from "@/lib/format";

interface TraceWaterfallProps {
  spans: SpanRecord[];
  loading: boolean;
}

function getStatusPillClass(status: string): string {
  const s = status.toUpperCase();
  if (
    s === "OK" ||
    s === "PASS" ||
    s.includes("VERIFIED") ||
    s.includes("FAST_PASS") ||
    s.includes("PROOF")
  ) {
    return "border-emerald-500/35 bg-emerald-500/12 text-emerald-300";
  }
  if (s.includes("TIMEOUT") || s.includes("BUG_HYPOTHESIS") || s.includes("ESCALATE")) {
    return "border-amber-500/35 bg-amber-500/12 text-amber-300";
  }
  if (s.includes("FAIL") || s.includes("VIOLATION") || s.includes("ERROR") || s.includes("KILL")) {
    return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  }
  return "border-slate-700/80 bg-slate-800/60 text-slate-300";
}

export function TraceWaterfall({ spans, loading }: TraceWaterfallProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const totalDuration = Math.max(
    1,
    spans.reduce((acc, s) => acc + Math.max(0, Number(s.duration_ms) || 0), 0)
  );

  // Compute cumulative start offset for a real waterfall cascade
  let runningOffset = 0;
  const positioned = spans.map((span) => {
    const dur = Math.max(0, Number(span.duration_ms) || 0);
    const leftPct = (runningOffset / totalDuration) * 100;
    const widthPct = Math.max(2, (dur / totalDuration) * 100);
    runningOffset += dur;
    return { span, leftPct, widthPct: Math.min(100 - leftPct, widthPct) };
  });

  return (
    <div className="rounded-xl border border-slate-800/85 bg-[#0b111d]/90 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/75 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-violet-500/30 bg-violet-500/10">
            <Layers className="h-4 w-4 text-violet-300" />
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Layer 2 &amp; 3 · Execution Trace Waterfall
            </h3>
            <p className="text-[11px] text-slate-500">
              Ordered OpenTelemetry-style spans from SQLite WAL
            </p>
          </div>
        </div>
        <span className="rounded border border-slate-800 bg-[#070c15] px-2 py-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
          {spans.length} spans · {formatLatency(totalDuration)} cumulative
        </span>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-800/50" />
          ))}
        </div>
      ) : spans.length === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-800 bg-[#070c15]/60 p-6 text-center text-xs text-slate-500">
          No trace spans persisted for this run.
        </div>
      ) : (
        <div className="mt-3 space-y-1.5">
          {positioned.map(({ span, leftPct, widthPct }) => {
            const layerStyle = getLayerStyle(span.layer);
            const isExpanded = expandedId === span.span_id;
            const hasMeta = span.metadata && Object.keys(span.metadata).length > 0;

            return (
              <div
                key={span.span_id}
                className="overflow-hidden rounded-lg border border-slate-800/75 bg-[#070c15]/80 transition-colors hover:border-slate-700/85"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : span.span_id)}
                  className="grid w-full cursor-pointer grid-cols-1 items-center gap-2 px-3 py-2 text-left md:grid-cols-12"
                >
                  {/* Layer + Span Name */}
                  <div className="flex min-w-0 items-center gap-2 md:col-span-5">
                    {hasMeta ? (
                      isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      )
                    ) : (
                      <span className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide ${layerStyle.className}`}
                    >
                      {layerStyle.label}
                    </span>
                    <span className="truncate font-mono text-xs text-slate-200">
                      {span.span_name}
                    </span>
                  </div>

                  {/* Waterfall timeline bar */}
                  <div className="md:col-span-4">
                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-900/90">
                      <div
                        className={`absolute top-0 h-full rounded-full ${layerStyle.barClass} opacity-85 transition-all duration-300`}
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Status + Duration + Tokens */}
                  <div className="flex items-center justify-end gap-2 md:col-span-3">
                    <span
                      className={`max-w-[125px] truncate rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${getStatusPillClass(
                        span.status
                      )}`}
                      title={span.status}
                    >
                      {span.status}
                    </span>
                    <span className="w-14 shrink-0 text-right font-mono text-[11px] font-medium text-slate-200 tabular-nums">
                      {formatLatency(span.duration_ms)}
                    </span>
                    <span
                      className="inline-flex w-14 shrink-0 items-center justify-end gap-0.5 font-mono text-[10px] text-slate-400 tabular-nums"
                      title="Tokens consumed"
                    >
                      {span.tokens > 0 ? (
                        <>
                          <Coins className="h-2.5 w-2.5 text-amber-400/80" />
                          {span.tokens}
                        </>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </span>
                  </div>
                </button>

                {isExpanded && hasMeta && (
                  <div className="border-t border-slate-800/75 bg-[#05080f] px-3 py-2">
                    <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-300">
                      {JSON.stringify(span.metadata, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
