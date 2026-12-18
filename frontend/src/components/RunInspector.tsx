"use client";

import { ShieldCheck, Loader2, Layers, Cpu, BrainCircuit } from "lucide-react";
import type { RunRecord, SpanRecord } from "@/lib/types";
import { VerdictHeroCard } from "./VerdictHeroCard";
import { ConformalMlCard } from "./ConformalMlCard";
import { TraceWaterfall } from "./TraceWaterfall";
import { CodeProofTabs } from "./CodeProofTabs";

interface RunInspectorProps {
  run: RunRecord | null;
  spans: SpanRecord[];
  loadingDetail: boolean;
  runningLabel: string | null;
}

export function RunInspector({
  run,
  spans,
  loadingDetail,
  runningLabel,
}: RunInspectorProps) {
  if (runningLabel) {
    return (
      <div className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border border-cyan-500/30 bg-[#0b111d]/90 p-10 text-center">
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-500/40 bg-cyan-500/10">
          <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-100">
          Executing 3-Layer Security Audit
        </h3>
        <p className="mt-1 font-mono text-xs text-cyan-300">{runningLabel}</p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2 font-mono text-[10px] text-slate-400">
          <span className="inline-flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-cyan-300">
            <BrainCircuit className="h-3 w-3" /> L1 Conformal ML
          </span>
          <span className="text-slate-600">→</span>
          <span className="inline-flex items-center gap-1 rounded border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-violet-300">
            <Cpu className="h-3 w-3" /> L2 MCP + Gemini
          </span>
          <span className="text-slate-600">→</span>
          <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
            <Layers className="h-3 w-3" /> L3 Sandbox Oracle
          </span>
        </div>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 bg-[#0b111d]/75 p-10 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10">
          <ShieldCheck className="h-7 w-7 text-emerald-400/80" />
        </div>
        <h3 className="mt-4 text-base font-semibold text-slate-200">
          3-Layer Run Inspector Ready
        </h3>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
          Select a fixture from the left panel, submit a custom unified diff, inspect a persisted
          SQLite WAL run from History, or launch a live Chaos Mode stress-test above.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <VerdictHeroCard run={run} />
      <ConformalMlCard run={run} />
      <TraceWaterfall spans={spans} loading={loadingDetail} />
      <CodeProofTabs run={run} />
    </div>
  );
}
