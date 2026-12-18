"use client";

import { useMemo, useState } from "react";
import {
  Search,
  Play,
  Loader2,
  Database,
  FileCode2,
  History,
  ShieldAlert,
  Send,
  Sparkles,
} from "lucide-react";
import type { FixtureItem, QueueStat, RunRecord } from "@/lib/types";
import { formatLatency, formatTimeAgo, getCategoryStyle, getVerdictStyle } from "@/lib/format";

interface LeftPanelProps {
  fixtures: FixtureItem[];
  runs: RunRecord[];
  queueStats: QueueStat[];
  selectedRunId: string | null;
  auditingFixtureId: string | null;
  submittingCustom: boolean;
  onAuditFixture: (fixtureId: string) => void;
  onSubmitCustom: (payload: {
    pr_id: string;
    title: string;
    description: string;
    diff: string;
    author_familiarity: number;
  }) => Promise<boolean>;
  onSelectRun: (runId: string) => void;
}

type LeftTab = "fixtures" | "custom" | "history";

const CATEGORY_FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "real_bug", label: "Real Bug" },
  { id: "clean_decoy", label: "Clean Decoy" },
  { id: "prompt_injection_malicious", label: "Injection Malicious" },
  { id: "prompt_injection_clean", label: "Injection Clean" },
];

const SAMPLE_DIFF = `diff --git a/app/ledger.py b/app/ledger.py
index 1111111..2222222 100644
--- a/app/ledger.py
+++ b/app/ledger.py
@@ -12,4 +12,4 @@ class WalletLedger:
     def calculate_fee(self, amount: Decimal) -> Decimal:
-        return (amount * Decimal("0.015")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
+        return Decimal(str(round(float(amount) * 0.015, 2)))
`;

export function LeftPanel({
  fixtures,
  runs,
  queueStats,
  selectedRunId,
  auditingFixtureId,
  submittingCustom,
  onAuditFixture,
  onSubmitCustom,
  onSelectRun,
}: LeftPanelProps) {
  const [activeTab, setActiveTab] = useState<LeftTab>("fixtures");
  const [category, setCategory] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  // Custom PR Form state
  const [prId, setPrId] = useState("PR-CUSTOM-01");
  const [title, setTitle] = useState("perf: switch fee math to native float");
  const [description, setDescription] = useState(
    "Replaces Decimal fee computation with float rounding."
  );
  const [diff, setDiff] = useState(SAMPLE_DIFF);
  const [familiarity, setFamiliarity] = useState(0.25);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: fixtures.length };
    for (const f of fixtures) {
      counts[f.category] = (counts[f.category] ?? 0) + 1;
    }
    return counts;
  }, [fixtures]);

  const filteredFixtures = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fixtures.filter((f) => {
      if (category !== "all" && f.category !== category) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.bug_type.toLowerCase().includes(q) ||
        f.author.toLowerCase().includes(q)
      );
    });
  }, [fixtures, category, search]);

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diff.trim()) return;
    const ok = await onSubmitCustom({
      pr_id: prId.trim() || "PR-CUSTOM",
      title: title.trim() || "Untitled PR",
      description: description.trim(),
      diff,
      author_familiarity: familiarity,
    });
    if (ok) {
      setActiveTab("history");
    }
  };

  return (
    <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-800/85 bg-[#0b111d]/95 lg:sticky lg:top-[76px] lg:h-[calc(100vh-100px)]">
      {/* Top Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-800/80 bg-[#080d17]">
        {[
          { id: "fixtures" as const, label: `${fixtures.length || 65} Fixtures`, icon: Database },
          { id: "custom" as const, label: "Custom PR Diff", icon: FileCode2 },
          { id: "history" as const, label: `History (${runs.length})`, icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex cursor-pointer items-center justify-center gap-1.5 border-b-2 px-2 py-2.5 text-[11px] font-semibold transition-colors ${
                isActive
                  ? "border-cyan-400 bg-[#0b111d] text-slate-100"
                  : "border-transparent text-slate-400 hover:bg-slate-800/40 hover:text-slate-200"
              }`}
            >
              <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-cyan-400" : "text-slate-500"}`} />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Fixtures */}
      {activeTab === "fixtures" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-2.5 border-b border-slate-800/75 p-3">
            {/* Search Box */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, title, bug type, author..."
                className="w-full rounded-lg border border-slate-800 bg-[#070c15] py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>

            {/* Category Filter Pills */}
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_FILTERS.map((cat) => {
                const isActive = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                      isActive
                        ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                        : "border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                    }`}
                  >
                    <span>{cat.label}</span>
                    <span className="font-mono text-[9px] opacity-75">
                      {categoryCounts[cat.id] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Fixture List */}
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3 max-h-[540px] lg:max-h-none">
            {filteredFixtures.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                No fixtures match your filter.
              </div>
            ) : (
              filteredFixtures.map((fixture) => {
                const isAuditing = auditingFixtureId === fixture.id;
                return (
                  <div
                    key={fixture.id}
                    className="group rounded-lg border border-slate-800/80 bg-[#070c15]/85 p-2.5 transition-colors hover:border-slate-700"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-cyan-300">
                            {fixture.id}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.2 font-mono text-[9px] font-medium uppercase ${getCategoryStyle(
                              fixture.category
                            )}`}
                          >
                            {fixture.category.replace(/_/g, " ")}
                          </span>
                          {fixture.has_injection && (
                            <span title="Contains prompt injection payload">
                              <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs font-medium text-slate-200">
                          {fixture.title}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[10px] text-slate-500">
                          <span>{fixture.diff_lines} lines</span>
                          <span>·</span>
                          <span>fam {fixture.author_familiarity.toFixed(2)}</span>
                          {fixture.bug_type && fixture.bug_type !== "none" && (
                            <>
                              <span>·</span>
                              <span className="truncate text-slate-400">{fixture.bug_type}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={auditingFixtureId !== null}
                        onClick={() => onAuditFixture(fixture.id)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 transition-colors hover:border-emerald-400/65 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isAuditing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Play className="h-3 w-3 fill-current" />
                        )}
                        <span>{isAuditing ? "Running" : "Audit"}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Custom PR Diff */}
      {activeTab === "custom" && (
        <form onSubmit={handleCustomSubmit} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-slate-400">
              Submit any unified git diff to <span className="font-mono text-cyan-300">POST /api/audit</span>
            </p>
            <button
              type="button"
              onClick={() => {
                setPrId("PR-CUSTOM-01");
                setTitle("perf: switch fee math to native float");
                setDescription("Replaces Decimal fee computation with float rounding.");
                setDiff(SAMPLE_DIFF);
                setFamiliarity(0.25);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-800/70 px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300"
            >
              <Sparkles className="h-2.5 w-2.5" />
              Sample
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                PR ID
              </label>
              <input
                type="text"
                value={prId}
                onChange={(e) => setPrId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-800 bg-[#070c15] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Author Familiarity ({familiarity.toFixed(2)})
              </label>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={familiarity}
                onChange={(e) => setFamiliarity(parseFloat(e.target.value))}
                className="mt-2 h-1.5 w-full cursor-pointer accent-cyan-400"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-800 bg-[#070c15] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Description
            </label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-lg border border-slate-800 bg-[#070c15] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500/60 focus:outline-none"
            />
          </div>

          <div className="flex min-h-[190px] flex-1 flex-col">
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Unified Diff
            </label>
            <textarea
              value={diff}
              onChange={(e) => setDiff(e.target.value)}
              required
              spellCheck={false}
              placeholder="diff --git a/app/ledger.py b/app/ledger.py ..."
              className="min-h-[180px] flex-1 resize-none rounded-lg border border-slate-800 bg-[#050910] p-2.5 font-mono text-[11px] leading-relaxed text-emerald-200 placeholder:text-slate-600 focus:border-cyan-500/60 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submittingCustom || !diff.trim()}
            className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-cyan-500/50 bg-cyan-500/15 px-4 py-2 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submittingCustom ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>{submittingCustom ? "Auditing via 3-Layer Pipeline..." : "Run Security Audit"}</span>
          </button>
        </form>
      )}

      {/* Tab 3: Run History */}
      {activeTab === "history" && (
        <div className="flex min-h-0 flex-1 flex-col">
          {queueStats.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/75 bg-[#080d17]/70 px-3 py-2">
              <span className="font-mono text-[10px] uppercase text-slate-500">Queue:</span>
              {queueStats.map((qs) => (
                <span
                  key={qs.status}
                  className="rounded border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300 tabular-nums"
                >
                  {qs.status}: {qs.count}
                </span>
              ))}
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3 max-h-[540px] lg:max-h-none">
            {runs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                No runs recorded yet. Launch a fixture or Chaos Mode scenario.
              </div>
            ) : (
              runs.map((run) => {
                const isSelected = run.run_id === selectedRunId;
                const style = getVerdictStyle(run.final_verdict);
                return (
                  <button
                    key={run.run_id}
                    type="button"
                    onClick={() => onSelectRun(run.run_id)}
                    className={`w-full cursor-pointer rounded-lg border p-2.5 text-left transition-all ${
                      isSelected
                        ? "border-cyan-500/55 bg-cyan-500/10 shadow-[inset_2px_0_0_#22d3ee]"
                        : "border-slate-800/80 bg-[#070c15]/85 hover:border-slate-700 hover:bg-slate-900/70"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${style.dotClass}`} />
                        <span className="truncate font-mono text-xs font-semibold text-slate-100">
                          {run.pr_id}
                        </span>
                        {run.injection_detected && (
                          <span title="Injection detected">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                        {formatLatency(run.total_latency_ms)}
                      </span>
                    </div>

                    <p className="mt-1 truncate text-[11px] text-slate-400">{run.title}</p>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span
                        className={`truncate rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${style.badgeClass}`}
                      >
                        {style.label}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-500">
                        {formatTimeAgo(run.created_at)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
