"use client";

import { useState } from "react";
import {
  FileDiff,
  FlaskConical,
  Terminal,
  Copy,
  Check,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from "lucide-react";
import type { RunRecord } from "@/lib/types";
import { formatGateBadge } from "@/lib/format";

interface CodeProofTabsProps {
  run: RunRecord;
}

type CodeTab = "diff" | "repro" | "oracle";

function DiffViewer({ content, emptyMessage }: { content: string; emptyMessage: string }) {
  if (!content || !content.trim()) {
    return (
      <div className="flex min-h-[180px] items-center justify-center rounded-lg border border-dashed border-slate-800 bg-[#050910] p-6 text-center text-xs text-slate-500">
        {emptyMessage}
      </div>
    );
  }

  const lines = content.replace(/\r\n/g, "\n").split("\n");

  return (
    <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-800/90 bg-[#050910]">
      <table className="w-full border-collapse font-mono text-[11px] leading-[1.55]">
        <tbody>
          {lines.map((line, idx) => {
            let rowClass = "text-slate-300";
            let gutterClass = "text-slate-600";

            if (line.startsWith("+++") || line.startsWith("---")) {
              rowClass = "bg-slate-900/90 text-slate-200 font-semibold";
              gutterClass = "bg-slate-900/90 text-slate-500";
            } else if (line.startsWith("@@")) {
              rowClass = "bg-cyan-950/45 text-cyan-300";
              gutterClass = "bg-cyan-950/45 text-cyan-500/80";
            } else if (line.startsWith("+")) {
              rowClass = "bg-emerald-950/45 text-emerald-300";
              gutterClass = "bg-emerald-950/60 text-emerald-500/90";
            } else if (line.startsWith("-")) {
              rowClass = "bg-rose-950/45 text-rose-300";
              gutterClass = "bg-rose-950/60 text-rose-500/90";
            } else if (line.startsWith("diff --git") || line.startsWith("index ")) {
              rowClass = "bg-slate-900/70 text-slate-400";
              gutterClass = "bg-slate-900/70 text-slate-600";
            }

            return (
              <tr key={idx} className={rowClass}>
                <td
                  className={`w-10 select-none border-r border-slate-800/60 px-2 text-right align-top tabular-nums ${gutterClass}`}
                >
                  {idx + 1}
                </td>
                <td className="whitespace-pre px-3 align-top">{line || " "}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CodeProofTabs({ run }: CodeProofTabsProps) {
  const [activeTab, setActiveTab] = useState<CodeTab>("diff");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const gateEntries = Object.entries(run.oracle_gates ?? {});

  const copyText = async (key: string, text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const tabs: Array<{ id: CodeTab; label: string; icon: typeof FileDiff; badge?: string }> = [
    {
      id: "diff",
      label: "Diff & Verified Patch",
      icon: FileDiff,
      badge: run.verified_patch ? "PATCHED" : undefined,
    },
    {
      id: "repro",
      label: "Repro Pytest",
      icon: FlaskConical,
      badge: run.repro_test ? "READY" : undefined,
    },
    {
      id: "oracle",
      label: "Sandbox Oracle Gates & Stdout",
      icon: Terminal,
      badge: gateEntries.length > 0 ? String(gateEntries.length) : undefined,
    },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800/85 bg-[#0b111d]/90">
      {/* Tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#080d17] px-3 pt-2">
        <div className="flex flex-wrap items-center gap-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-t-lg border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  isActive
                    ? "border-cyan-400 bg-[#0b111d] text-slate-100"
                    : "border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${isActive ? "text-cyan-400" : "text-slate-500"}`} />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`rounded px-1.5 py-0.2 font-mono text-[9px] font-semibold ${
                      isActive
                        ? "bg-cyan-500/20 text-cyan-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      <div className="p-4">
        {activeTab === "diff" && (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* Incoming PR Diff */}
            <div className="min-w-0 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Incoming PR Diff
                </h4>
                <span className="font-mono text-[10px] text-slate-500">
                  {run.pr_diff ? `${run.pr_diff.split("\n").length} lines` : "0 lines"}
                </span>
              </div>
              <DiffViewer content={run.pr_diff} emptyMessage="No PR diff attached to this run." />
            </div>

            {/* Verified Remediation Patch */}
            <div className="min-w-0 space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  Verified Remediation Patch
                </h4>
                <button
                  type="button"
                  disabled={!run.verified_patch}
                  onClick={() => copyText("patch", run.verified_patch)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-1 font-mono text-[10px] font-medium text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {copiedKey === "patch" ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy Patch
                    </>
                  )}
                </button>
              </div>
              <DiffViewer
                content={run.verified_patch}
                emptyMessage="No remediation patch generated (clean PR, suppressed false alarm, or killed chaos test)."
              />
            </div>
          </div>
        )}

        {activeTab === "repro" && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Autonomous Reproduction Pytest
              </h4>
              <button
                type="button"
                disabled={!run.repro_test}
                onClick={() => copyText("repro", run.repro_test)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-1 font-mono text-[10px] font-medium text-slate-200 transition-colors hover:border-cyan-500/50 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copiedKey === "repro" ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy Test
                  </>
                )}
              </button>
            </div>

            {!run.repro_test?.trim() ? (
              <div className="flex min-h-[180px] items-center justify-center rounded-lg border border-dashed border-slate-800 bg-[#050910] p-6 text-center text-xs text-slate-500">
                No reproduction test generated for this run.
              </div>
            ) : (
              <div className="max-h-[440px] overflow-auto rounded-lg border border-slate-800/90 bg-[#050910]">
                <table className="w-full border-collapse font-mono text-[11px] leading-[1.6]">
                  <tbody>
                    {run.repro_test
                      .replace(/\r\n/g, "\n")
                      .split("\n")
                      .map((line, i) => (
                        <tr key={i} className="hover:bg-slate-900/60">
                          <td className="w-10 select-none border-r border-slate-800/60 px-2 text-right text-slate-600 tabular-nums">
                            {i + 1}
                          </td>
                          <td className="whitespace-pre px-3 text-sky-100/95">{line || " "}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "oracle" && (
          <div className="space-y-4">
            {/* Gate Badges */}
            <div>
              <h4 className="mb-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                Deterministic Oracle Gates
              </h4>
              {gateEntries.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-800 bg-[#050910] p-4 text-xs text-slate-500">
                  No oracle gate records emitted for this run.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {gateEntries.map(([gate, value]) => {
                    const fmt = formatGateBadge(String(value));
                    return (
                      <div
                        key={gate}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${fmt.className}`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {fmt.pass ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          ) : fmt.warn ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate font-mono text-[11px] font-medium">
                            {gate}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
                          {String(value)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Sandbox Terminal Stdout */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Sandbox Execution Stdout
                </h4>
                {run.sandbox_stdout && (
                  <button
                    type="button"
                    onClick={() => copyText("stdout", run.sandbox_stdout)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-1 font-mono text-[10px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
                  >
                    {copiedKey === "stdout" ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy Log
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#04070d]">
                <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-slate-900/70 px-3 py-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
                  <span className="ml-2 font-mono text-[10px] text-slate-500">
                    sandbox-oracle://pytest-isolated
                  </span>
                </div>
                <pre className="max-h-[340px] overflow-auto p-3.5 font-mono text-[11px] leading-relaxed text-emerald-200/90">
                  {run.sandbox_stdout?.trim()
                    ? run.sandbox_stdout
                    : "// No sandbox stdout recorded for this run."}
                </pre>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
