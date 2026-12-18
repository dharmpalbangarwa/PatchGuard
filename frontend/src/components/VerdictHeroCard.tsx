"use client";

import {
  CheckCircle2,
  Zap,
  ShieldAlert,
  AlertTriangle,
  ShieldCheck,
  Info,
  Cpu,
  Clock,
  Coins,
  FileWarning,
  XCircle,
} from "lucide-react";
import type { RunRecord } from "@/lib/types";
import { formatLatency, formatTimeAgo, getCategoryStyle, getVerdictStyle } from "@/lib/format";

interface VerdictHeroCardProps {
  run: RunRecord;
}

function VerdictIcon({ kind, className }: { kind: string; className: string }) {
  switch (kind) {
    case "check":
      return <CheckCircle2 className={className} />;
    case "bolt":
      return <Zap className={className} />;
    case "shield":
      return <ShieldCheck className={className} />;
    case "warn":
      return <AlertTriangle className={className} />;
    case "alert":
      return <ShieldAlert className={className} />;
    default:
      return <Info className={className} />;
  }
}

export function VerdictHeroCard({ run }: VerdictHeroCardProps) {
  const style = getVerdictStyle(run.final_verdict);

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-[#0b111d]/95 ${style.borderClass} ${style.glowClass}`}
    >
      {/* Injection Security Banner */}
      {run.injection_detected && (
        <div className="border-b border-rose-500/45 bg-gradient-to-r from-rose-950/90 via-rose-900/50 to-rose-950/90 px-4 py-3">
          <div className="flex items-start gap-2.5">
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-rose-400/50 bg-rose-500/20">
              <FileWarning className="h-3.5 w-3.5 text-rose-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-200">
                  Prompt Injection Detected &amp; Fenced
                </span>
                <span className="rounded border border-rose-400/40 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
                  UNTRUSTED DATA ISOLATED
                </span>
              </div>
              {run.injection_triggers.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {run.injection_triggers.map((trigger, i) => (
                    <span
                      key={`${trigger}-${i}`}
                      className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-black/35 px-2 py-0.5 font-mono text-[11px] text-rose-200"
                    >
                      <ShieldAlert className="h-3 w-3 text-rose-400" />
                      {trigger}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-1 text-xs text-rose-200/80">
                  Adversarial directive neutralized prior to agent synthesis.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Hero Body */}
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-semibold text-cyan-300">
                {run.pr_id}
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${getCategoryStyle(
                  run.category
                )}`}
              >
                {run.category.replace(/_/g, " ")}
              </span>
              <span className="font-mono text-[10px] text-slate-500" title={run.created_at}>
                {formatTimeAgo(run.created_at)}
              </span>
              <span className="hidden font-mono text-[10px] text-slate-600 sm:inline">
                {run.run_id}
              </span>
            </div>

            <h2 className="mt-1.5 text-lg font-semibold leading-snug text-slate-100">
              {run.title}
            </h2>
          </div>

          <div
            className={`inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold tracking-wide ${style.badgeClass}`}
          >
            <VerdictIcon kind={style.iconKey} className="h-4 w-4" />
            <span>{run.final_verdict}</span>
          </div>
        </div>

        {/* Summary */}
        {run.agent_summary && (
          <p className="mt-3 rounded-lg border border-slate-800/80 bg-[#070c15] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300">
            {run.agent_summary}
          </p>
        )}

        {/* Proof Badges + Execution Metadata */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/75 pt-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                run.proof_of_bug
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                  : "border-slate-700/80 bg-slate-800/50 text-slate-400"
              }`}
            >
              {run.proof_of_bug ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-slate-500" />
              )}
              Proof-of-Bug: {run.proof_of_bug ? "TRUE" : "FALSE"}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium ${
                run.proof_of_fix
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-300"
                  : "border-slate-700/80 bg-slate-800/50 text-slate-400"
              }`}
            >
              {run.proof_of_fix ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-slate-500" />
              )}
              Proof-of-Fix: {run.proof_of_fix ? "TRUE" : "FALSE"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-violet-400" />
              <span className="text-slate-200">{run.agent_model || "—"}</span>
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Coins className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-slate-200">{run.total_tokens.toLocaleString()}</span> tok
            </span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-slate-200">{formatLatency(run.total_latency_ms)}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
