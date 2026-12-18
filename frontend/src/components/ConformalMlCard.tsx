"use client";

import { BrainCircuit, Route, Timer, TrendingUp, TrendingDown } from "lucide-react";
import type { RunRecord } from "@/lib/types";
import { formatLatency } from "@/lib/format";

interface ConformalMlCardProps {
  run: RunRecord;
}

export function ConformalMlCard({ run }: ConformalMlCardProps) {
  const pHigh = Math.max(0, Math.min(1, Number(run.ml_p_high) || 0));
  const riskPct = Math.round(pHigh * 1000) / 10;

  const radius = 42;
  const circumference = Math.PI * radius; // semicircle length
  const strokeOffset = circumference * (1 - pHigh);

  const gaugeColor =
    pHigh >= 0.7 ? "#f43f5e" : pHigh >= 0.35 ? "#f59e0b" : "#06b6d4";
  const riskLabel =
    pHigh >= 0.7 ? "HIGH RISK" : pHigh >= 0.35 ? "AMBIGUOUS" : "LOW RISK";

  const drivers = run.shap_drivers ?? [];
  const maxAbsShap = Math.max(
    0.001,
    ...drivers.map((d) => Math.abs(Number(d.shap_contribution) || 0))
  );

  return (
    <div className="rounded-xl border border-slate-800/85 bg-[#0b111d]/90 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/75 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-cyan-500/30 bg-cyan-500/10">
            <BrainCircuit className="h-4 w-4 text-cyan-300" />
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Layer 1 · Conformal ML Router
            </h3>
            <p className="text-[11px] text-slate-500">
              Split-conformal prediction set + TreeSHAP attribution
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#070c15] px-2 py-0.5 tabular-nums">
            <Timer className="h-3 w-3 text-cyan-400" />
            {formatLatency(run.ml_latency_ms)}
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Risk Gauge + Conformal Set + Route */}
        <div className="flex flex-col items-center justify-between rounded-lg border border-slate-800/70 bg-[#070c15]/80 p-3.5 xl:col-span-5">
          {/* Semicircular Risk Gauge */}
          <div className="relative flex flex-col items-center">
            <svg viewBox="0 0 110 64" className="w-44 overflow-visible" aria-label={`Risk score ${riskPct}%`}>
              {/* Track */}
              <path
                d="M 13 54 A 42 42 0 0 1 97 54"
                fill="none"
                stroke="#1e293b"
                strokeWidth="9"
                strokeLinecap="round"
              />
              {/* Progress */}
              <path
                d="M 13 54 A 42 42 0 0 1 97 54"
                fill="none"
                stroke={gaugeColor}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                style={{
                  transition: "stroke-dashoffset 500ms ease, stroke 300ms ease",
                  filter: `drop-shadow(0 0 6px ${gaugeColor}66)`,
                }}
              />
              <text
                x="55"
                y="45"
                textAnchor="middle"
                className="fill-slate-100 font-mono text-[16px] font-bold"
              >
                {riskPct.toFixed(1)}%
              </text>
              <text
                x="55"
                y="57"
                textAnchor="middle"
                style={{ fill: gaugeColor }}
                className="font-mono text-[6.8px] font-semibold tracking-widest"
              >
                {riskLabel}
              </text>
            </svg>
            <span className="mt-1 font-mono text-[10px] text-slate-500">
              ml_p_high = {pHigh.toFixed(4)}
            </span>
          </div>

          {/* Conformal Set + Route Decision */}
          <div className="mt-4 w-full space-y-2.5 border-t border-slate-800/75 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                Conformal Set
              </span>
              <div className="flex flex-wrap justify-end gap-1.5">
                {run.ml_conformal_set.length > 0 ? (
                  run.ml_conformal_set.map((item) => {
                    const isHigh = item.toUpperCase().includes("HIGH");
                    return (
                      <span
                        key={item}
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          isHigh
                            ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                            : "border-cyan-500/40 bg-cyan-500/15 text-cyan-300"
                        }`}
                      >
                        {item}
                      </span>
                    );
                  })
                ) : (
                  <span className="font-mono text-[10px] text-slate-500">[]</span>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                <Route className="h-3 w-3 text-slate-500" />
                Route Decision
              </span>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  run.ml_route === "FAST_PASS_STATIC"
                    ? "border-cyan-500/35 bg-cyan-500/12 text-cyan-300"
                    : "border-violet-500/35 bg-violet-500/12 text-violet-300"
                }`}
              >
                {run.ml_route}
              </span>
            </div>
          </div>
        </div>

        {/* Right: TreeSHAP Top Risk Drivers */}
        <div className="flex flex-col xl:col-span-7">
          <div className="mb-2.5 flex items-center justify-between">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
              TreeSHAP Top Risk Drivers
            </h4>
            <div className="flex items-center gap-3 font-mono text-[10px] text-slate-500">
              <span className="inline-flex items-center gap-1 text-emerald-400/90">
                <TrendingDown className="h-3 w-3" /> Safe (−)
              </span>
              <span className="inline-flex items-center gap-1 text-rose-400/90">
                <TrendingUp className="h-3 w-3" /> Risk (+)
              </span>
            </div>
          </div>

          {drivers.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-800 bg-[#070c15]/50 p-6 text-center">
              <p className="text-xs text-slate-500">
                No TreeSHAP feature drivers recorded for this run (e.g., synthetic chaos harness).
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {drivers.map((driver, idx) => {
                const contrib = Number(driver.shap_contribution) || 0;
                const isPos = contrib >= 0;
                const pct = Math.min(100, (Math.abs(contrib) / maxAbsShap) * 100);
                return (
                  <div
                    key={`${driver.feature}-${idx}`}
                    className="rounded-lg border border-slate-800/70 bg-[#070c15]/75 px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-mono font-medium text-slate-200">
                          {driver.feature}
                        </span>
                        <span className="shrink-0 rounded bg-slate-800/80 px-1.5 py-0.2 font-mono text-[10px] text-slate-400 tabular-nums">
                          val={typeof driver.value === "number" ? Number(driver.value.toFixed(3)) : driver.value}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                          isPos ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        {isPos ? "+" : ""}
                        {contrib.toFixed(3)}
                      </span>
                    </div>

                    {/* Diverging center-zero bar */}
                    <div className="relative mt-1.5 grid h-2 grid-cols-2 overflow-hidden rounded-full bg-slate-900">
                      <div className="flex justify-end border-r border-slate-700/80">
                        {!isPos && (
                          <div
                            className="h-full rounded-l-full bg-gradient-to-l from-emerald-400 to-emerald-600/80 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        )}
                      </div>
                      <div className="flex justify-start">
                        {isPos && (
                          <div
                            className="h-full rounded-r-full bg-gradient-to-r from-rose-400 to-rose-600/80 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
