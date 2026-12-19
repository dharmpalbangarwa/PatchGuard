"use client";

import { RefreshCw, ShieldCheck, KeyRound, Loader2 } from "lucide-react";
import type { HealthResponse } from "@/lib/types";

interface HeaderHealthStripProps {
  health: HealthResponse | null;
  healthLoading: boolean;
  wakingServices: boolean;
  onRefresh: () => void;
  lastUpdated: Date | null;
}

const SERVICE_ITEMS: Array<{ key: keyof HealthResponse["services"]; label: string; port: string }> = [
  { key: "gateway", label: "Gateway", port: ":3001" },
  { key: "ml_router", label: "ML Router", port: ":8001" },
  { key: "sandbox_oracle", label: "Sandbox Oracle", port: ":8002" },
  { key: "sqlite_wal", label: "SQLite WAL", port: "WAL" },
];

export function HeaderHealthStrip({
  health,
  healthLoading,
  wakingServices,
  onRefresh,
  lastUpdated,
}: HeaderHealthStripProps) {
  const allOk =
    health != null &&
    SERVICE_ITEMS.every((s) => health.services?.[s.key] === "ok");

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060a11]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
        {/* Branding */}
        <div className="flex items-center gap-3">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/35 bg-gradient-to-br from-emerald-500/20 to-cyan-500/15 shadow-[0_0_20px_-6px_rgba(16,185,129,0.5)]">
            <ShieldCheck className="h-5 w-5 text-emerald-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-100">
                PatchGuard
              </h1>
              <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wider text-cyan-300 uppercase">
                SecOps Console
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              3-Layer FinTech PR Audit · Conformal ML → MCP Agent → Proof Oracle
            </p>
          </div>
        </div>

        {/* Live Health Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800/90 bg-[#0b111d]/90 px-2.5 py-1.5">
            {SERVICE_ITEMS.map(({ key, label, port }) => {
              const status = health?.services?.[key];
              const isOk = status === "ok";
              const isUnknown = health === null;
              return (
                <div
                  key={key}
                  title={`${label} (${port}): ${status ?? "checking..."}`}
                  className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors hover:bg-slate-800/60"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isUnknown
                        ? "animate-pulse bg-amber-400"
                        : isOk
                        ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                        : "bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.85)]"
                    }`}
                  />
                  <span className="font-medium text-slate-200">{label}</span>
                  <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">
                    {port}
                  </span>
                </div>
              );
            })}

            <div className="mx-0.5 hidden h-4 w-px bg-slate-800 sm:block" />

            <div
              title={
                health?.gemini_key_configured
                  ? "GEMINI_API_KEY configured in gateway environment"
                  : "GEMINI_API_KEY missing or not configured"
              }
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px]"
            >
              <KeyRound
                className={`h-3.5 w-3.5 ${
                  health?.gemini_key_configured ? "text-emerald-400" : "text-amber-400"
                }`}
              />
              <span
                className={`hidden font-mono text-[10px] md:inline ${
                  health?.gemini_key_configured ? "text-emerald-300" : "text-amber-300"
                }`}
              >
                {health?.gemini_key_configured ? "GEMINI OK" : "KEY MISSING"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={healthLoading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700/80 bg-[#0e1626] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:bg-slate-800/80 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            title={
              lastUpdated
                ? `Last synced ${lastUpdated.toLocaleTimeString()}`
                : "Refresh live telemetry"
            }
          >
            <RefreshCw className={`h-3.5 w-3.5 text-cyan-400 ${healthLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>

          {(health || wakingServices) && (
            <span
              className={`hidden rounded-md border px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider xl:inline-flex items-center gap-1.5 ${
                allOk
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : wakingServices
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                  : "border-rose-500/35 bg-rose-500/10 text-rose-300"
              }`}
            >
              {wakingServices && !allOk && <Loader2 className="h-3 w-3 animate-spin" />}
              {allOk
                ? "All Systems Nominal"
                : wakingServices
                ? "Waking..."
                : "Degraded"}
            </span>
          )}
        </div>
      </div>

      {/* Amber cold-start wake banner for Render free-tier services */}
      {wakingServices && !allOk && (
        <div className="border-t border-amber-500/30 bg-amber-950/70 px-4 py-2 text-xs text-amber-200">
          <div className="mx-auto flex max-w-[1680px] items-center justify-center gap-2 font-mono">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
            <span>Waking Render free-tier services (~45–60s)...</span>
            <span className="hidden text-[10px] text-amber-300/75 sm:inline">
              (auto-retrying /health every 4s)
            </span>
          </div>
        </div>
      )}
    </header>
  );
}
