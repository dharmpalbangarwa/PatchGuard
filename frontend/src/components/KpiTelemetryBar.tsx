"use client";

import { Activity, Zap, ShieldCheck, ShieldAlert, Gauge } from "lucide-react";
import type { RunRecord } from "@/lib/types";
import { formatLatency } from "@/lib/format";

interface KpiTelemetryBarProps {
  runs: RunRecord[];
}

export function KpiTelemetryBar({ runs }: KpiTelemetryBarProps) {
  const totalAudits = runs.length;
  const fastPassCount = runs.filter(
    (r) => r.ml_route === "FAST_PASS_STATIC" || r.final_verdict === "FAST_PASS_CLEAN"
  ).length;
  const fastPassRate = totalAudits > 0 ? (fastPassCount / totalAudits) * 100 : 0;
  const verifiedFixes = runs.filter((r) => r.final_verdict === "VERIFIED_FIX").length;
  const injectionsBlocked = runs.filter((r) => r.injection_detected).length;
  const avgMlLatency =
    totalAudits > 0
      ? runs.reduce((acc, r) => acc + (Number(r.ml_latency_ms) || 0), 0) / totalAudits
      : 0;
  const totalTokens = runs.reduce((acc, r) => acc + (Number(r.total_tokens) || 0), 0);

  const cards = [
    {
      label: "Total Audits",
      value: totalAudits.toLocaleString(),
      sub: `${totalTokens.toLocaleString()} LLM tokens`,
      icon: Activity,
      accent: "text-slate-200",
      iconWrap: "border-slate-700/80 bg-slate-800/60 text-slate-300",
      barColor: "from-slate-500/40 to-transparent",
    },
    {
      label: "$0 ML Fast-Pass Rate",
      value: `${fastPassRate.toFixed(1)}%`,
      sub: `${fastPassCount} skipped LLM spend`,
      icon: Zap,
      accent: "text-cyan-300",
      iconWrap: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
      barColor: "from-cyan-500/60 to-transparent",
    },
    {
      label: "Verified Fixes",
      value: verifiedFixes.toLocaleString(),
      sub: "Proof-of-Bug & Proof-of-Fix",
      icon: ShieldCheck,
      accent: "text-emerald-300",
      iconWrap: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
      barColor: "from-emerald-500/60 to-transparent",
    },
    {
      label: "Injections Blocked",
      value: injectionsBlocked.toLocaleString(),
      sub: "Detected & fenced pre-LLM",
      icon: ShieldAlert,
      accent: injectionsBlocked > 0 ? "text-rose-300" : "text-slate-200",
      iconWrap:
        injectionsBlocked > 0
          ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
          : "border-slate-700/80 bg-slate-800/60 text-slate-400",
      barColor: injectionsBlocked > 0 ? "from-rose-500/65 to-transparent" : "from-slate-600/40 to-transparent",
    },
    {
      label: "Avg ML Router Latency",
      value: totalAudits > 0 ? formatLatency(avgMlLatency) : "—",
      sub: "Layer 1 conformal + SHAP",
      icon: Gauge,
      accent: "text-violet-300",
      iconWrap: "border-violet-500/30 bg-violet-500/10 text-violet-300",
      barColor: "from-violet-500/60 to-transparent",
    },
  ];

  return (
    <section
      aria-label="KPI Telemetry"
      className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="group relative overflow-hidden rounded-xl border border-slate-800/85 bg-[#0b111d]/90 p-3.5 transition-colors hover:border-slate-700/90"
          >
            <div
              className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r ${card.barColor}`}
            />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  {card.label}
                </p>
                <p
                  className={`mt-1.5 font-mono text-2xl font-semibold leading-none tracking-tight tabular-nums ${card.accent}`}
                >
                  {card.value}
                </p>
              </div>
              <div className={`shrink-0 rounded-lg border p-1.5 ${card.iconWrap}`}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 truncate font-mono text-[10px] text-slate-500">
              {card.sub}
            </p>
          </div>
        );
      })}
    </section>
  );
}
