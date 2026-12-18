"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import {
  fetchFixtures,
  fetchHealth,
  fetchRunDetail,
  fetchRuns,
  submitAudit,
  triggerChaosScenario,
} from "@/lib/api";
import type {
  ChaosScenario,
  FixtureItem,
  HealthResponse,
  QueueStat,
  RunRecord,
  SpanRecord,
} from "@/lib/types";
import { HeaderHealthStrip } from "@/components/HeaderHealthStrip";
import { KpiTelemetryBar } from "@/components/KpiTelemetryBar";
import { ChaosModeBar } from "@/components/ChaosModeBar";
import { LeftPanel } from "@/components/LeftPanel";
import { RunInspector } from "@/components/RunInspector";

export default function PatchGuardConsolePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [fixtures, setFixtures] = useState<FixtureItem[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [queueStats, setQueueStats] = useState<QueueStat[]>([]);

  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [selectedSpans, setSelectedSpans] = useState<SpanRecord[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [activeChaos, setActiveChaos] = useState<ChaosScenario | null>(null);
  const [auditingFixtureId, setAuditingFixtureId] = useState<string | null>(null);
  const [submittingCustom, setSubmittingCustom] = useState(false);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const initialAutoSelectedRef = useRef(false);

  const selectRunById = useCallback(async (runId: string) => {
    setLoadingDetail(true);
    setErrorBanner(null);
    try {
      const detail = await fetchRunDetail(runId);
      setSelectedRun(detail.run);
      setSelectedSpans(detail.spans ?? []);
    } catch (err) {
      setErrorBanner(`Failed to load run ${runId}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    setHealthLoading(true);
    try {
      const [hRes, fRes, rRes] = await Promise.allSettled([
        fetchHealth(),
        fetchFixtures(),
        fetchRuns(),
      ]);

      if (hRes.status === "fulfilled") {
        setHealth(hRes.value);
      } else {
        setHealth(null);
        setErrorBanner(
          `Gateway unreachable at http://127.0.0.1:3001 — ${
            hRes.reason instanceof Error ? hRes.reason.message : String(hRes.reason)
          }`
        );
      }

      if (fRes.status === "fulfilled") {
        setFixtures(fRes.value.fixtures ?? []);
      }

      if (rRes.status === "fulfilled") {
        const fetchedRuns = rRes.value.runs ?? [];
        setRuns(fetchedRuns);
        setQueueStats(rRes.value.queue_stats ?? []);
        if (!initialAutoSelectedRef.current && fetchedRuns.length > 0) {
          initialAutoSelectedRef.current = true;
          void selectRunById(fetchedRuns[0].run_id);
        }
      }

      setLastUpdated(new Date());
    } finally {
      setHealthLoading(false);
    }
  }, [selectRunById]);

  useEffect(() => {
    void refreshAll();
    // Lightweight background health poll every 20s
    const id = setInterval(() => {
      void fetchHealth()
        .then((h) => {
          setHealth(h);
          setLastUpdated(new Date());
        })
        .catch(() => {
          setHealth(null);
        });
    }, 20_000);
    return () => clearInterval(id);
  }, [refreshAll]);

  const applyNewRun = useCallback((run: RunRecord, spans: SpanRecord[]) => {
    initialAutoSelectedRef.current = true;
    setSelectedRun(run);
    setSelectedSpans(spans ?? []);
    setRuns((prev) => [run, ...prev.filter((r) => r.run_id !== run.run_id)]);
    // Sync queue stats & persisted list quietly
    void fetchRuns()
      .then((res) => {
        setRuns(res.runs ?? []);
        setQueueStats(res.queue_stats ?? []);
      })
      .catch(() => {});
  }, []);

  const handleAuditFixture = useCallback(
    async (fixtureId: string) => {
      setAuditingFixtureId(fixtureId);
      setErrorBanner(null);
      try {
        const result = await submitAudit({ fixture_id: fixtureId });
        applyNewRun(result.run, result.spans);
      } catch (err) {
        setErrorBanner(
          `Audit failed for ${fixtureId}: ${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        setAuditingFixtureId(null);
      }
    },
    [applyNewRun]
  );

  const handleSubmitCustom = useCallback(
    async (payload: {
      pr_id: string;
      title: string;
      description: string;
      diff: string;
      author_familiarity: number;
    }): Promise<boolean> => {
      setSubmittingCustom(true);
      setErrorBanner(null);
      try {
        const result = await submitAudit(payload);
        applyNewRun(result.run, result.spans);
        return true;
      } catch (err) {
        setErrorBanner(
          `Custom PR audit failed: ${err instanceof Error ? err.message : String(err)}`
        );
        return false;
      } finally {
        setSubmittingCustom(false);
      }
    },
    [applyNewRun]
  );

  const handleTriggerChaos = useCallback(
    async (scenario: ChaosScenario) => {
      setActiveChaos(scenario);
      setErrorBanner(null);
      try {
        const result = await triggerChaosScenario(scenario);
        applyNewRun(result.run, result.spans);
      } catch (err) {
        setErrorBanner(
          `Chaos scenario '${scenario}' failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      } finally {
        setActiveChaos(null);
      }
    },
    [applyNewRun]
  );

  const runningLabel = activeChaos
    ? `Chaos Mode: /api/chaos/${activeChaos}`
    : auditingFixtureId
    ? `Auditing fixture ${auditingFixtureId}...`
    : submittingCustom
    ? "Auditing custom PR unified diff..."
    : null;

  return (
    <div className="min-h-screen flex flex-col">
      <HeaderHealthStrip
        health={health}
        healthLoading={healthLoading}
        onRefresh={() => {
          setErrorBanner(null);
          void refreshAll();
        }}
        lastUpdated={lastUpdated}
      />

      <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col gap-4 px-4 py-4 lg:px-6">
        {errorBanner && (
          <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3.5 py-2.5 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span className="font-mono">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="cursor-pointer rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
              aria-label="Dismiss error"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <KpiTelemetryBar runs={runs} />

        <ChaosModeBar
          activeChaos={activeChaos}
          disabled={auditingFixtureId !== null || submittingCustom}
          onTrigger={(scenario) => void handleTriggerChaos(scenario)}
        />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[380px_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)]">
          <LeftPanel
            fixtures={fixtures}
            runs={runs}
            queueStats={queueStats}
            selectedRunId={selectedRun?.run_id ?? null}
            auditingFixtureId={auditingFixtureId}
            submittingCustom={submittingCustom}
            onAuditFixture={(id) => void handleAuditFixture(id)}
            onSubmitCustom={handleSubmitCustom}
            onSelectRun={(runId) => void selectRunById(runId)}
          />

          <section aria-label="3-Layer Run Inspector" className="min-w-0">
            <RunInspector
              run={selectedRun}
              spans={selectedSpans}
              loadingDetail={loadingDetail}
              runningLabel={runningLabel}
            />
          </section>
        </div>
      </main>
    </div>
  );
}
