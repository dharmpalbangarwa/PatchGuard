import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.resolve(__dirname, "../../../patchguard.db");

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;

  CREATE TABLE IF NOT EXISTS pr_runs (
    run_id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT DEFAULT 'custom',
    created_at TEXT NOT NULL,
    ml_p_high REAL NOT NULL,
    ml_conformal_set TEXT NOT NULL,
    ml_route TEXT NOT NULL,
    ml_latency_ms REAL NOT NULL,
    injection_detected INTEGER NOT NULL DEFAULT 0,
    injection_triggers TEXT NOT NULL DEFAULT '[]',
    shap_drivers TEXT NOT NULL DEFAULT '[]',
    final_verdict TEXT NOT NULL,
    proof_of_bug INTEGER NOT NULL DEFAULT 0,
    proof_of_fix INTEGER NOT NULL DEFAULT 0,
    agent_model TEXT DEFAULT '',
    agent_summary TEXT DEFAULT '',
    repro_test TEXT DEFAULT '',
    verified_patch TEXT DEFAULT '',
    pr_diff TEXT NOT NULL,
    oracle_gates TEXT NOT NULL DEFAULT '{}',
    sandbox_stdout TEXT DEFAULT '',
    total_tokens INTEGER NOT NULL DEFAULT 0,
    total_latency_ms REAL NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS job_stream (
    job_id TEXT PRIMARY KEY,
    pr_id TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    error_msg TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trace_spans (
    span_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    span_name TEXT NOT NULL,
    layer TEXT NOT NULL,
    status TEXT NOT NULL,
    duration_ms REAL NOT NULL,
    tokens INTEGER NOT NULL DEFAULT 0,
    metadata TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
`);

export interface SpanInput {
  span_id: string;
  run_id: string;
  span_name: string;
  layer: string;
  status: string;
  duration_ms: number;
  tokens?: number;
  metadata?: Record<string, unknown>;
}

export function recordSpan(span: SpanInput): void {
  const stmt = db.prepare(`
    INSERT INTO trace_spans (span_id, run_id, span_name, layer, status, duration_ms, tokens, metadata, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    span.span_id,
    span.run_id,
    span.span_name,
    span.layer,
    span.status,
    Math.round(span.duration_ms * 100) / 100,
    span.tokens ?? 0,
    JSON.stringify(span.metadata ?? {}),
    new Date().toISOString()
  );
}

export function upsertJob(jobId: string, prId: string, status: string, attempts = 1, errorMsg = ""): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO job_stream (job_id, pr_id, status, attempts, error_msg, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(job_id) DO UPDATE SET
      status = excluded.status,
      attempts = excluded.attempts,
      error_msg = excluded.error_msg,
      updated_at = excluded.updated_at
  `);
  stmt.run(jobId, prId, status, attempts, errorMsg, now, now);
}

export function saveRun(run: Record<string, unknown>): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO pr_runs (
      run_id, pr_id, title, category, created_at,
      ml_p_high, ml_conformal_set, ml_route, ml_latency_ms,
      injection_detected, injection_triggers, shap_drivers,
      final_verdict, proof_of_bug, proof_of_fix,
      agent_model, agent_summary, repro_test, verified_patch, pr_diff,
      oracle_gates, sandbox_stdout, total_tokens, total_latency_ms
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);
  stmt.run(
    String(run.run_id),
    String(run.pr_id),
    String(run.title),
    String(run.category ?? "custom"),
    String(run.created_at),
    Number(run.ml_p_high),
    JSON.stringify(run.ml_conformal_set ?? []),
    String(run.ml_route),
    Number(run.ml_latency_ms),
    run.injection_detected ? 1 : 0,
    JSON.stringify(run.injection_triggers ?? []),
    JSON.stringify(run.shap_drivers ?? []),
    String(run.final_verdict),
    run.proof_of_bug ? 1 : 0,
    run.proof_of_fix ? 1 : 0,
    String(run.agent_model ?? ""),
    String(run.agent_summary ?? ""),
    String(run.repro_test ?? ""),
    String(run.verified_patch ?? ""),
    String(run.pr_diff ?? ""),
    JSON.stringify(run.oracle_gates ?? {}),
    String(run.sandbox_stdout ?? ""),
    Number(run.total_tokens ?? 0),
    Number(run.total_latency_ms ?? 0)
  );
}

export function listRuns(limit = 50): Array<Record<string, unknown>> {
  const rows = db.prepare(`SELECT * FROM pr_runs ORDER BY created_at DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>;
  return rows.map(hydrateRun);
}

export function getRun(runId: string): Record<string, unknown> | null {
  const row = db.prepare(`SELECT * FROM pr_runs WHERE run_id = ?`).get(runId) as Record<string, unknown> | undefined;
  return row ? hydrateRun(row) : null;
}

export function getSpans(runId: string): Array<Record<string, unknown>> {
  const rows = db.prepare(`SELECT * FROM trace_spans WHERE run_id = ? ORDER BY created_at ASC`).all(runId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    ...r,
    metadata: JSON.parse(String(r.metadata || "{}")),
  }));
}

function hydrateRun(r: Record<string, unknown>): Record<string, unknown> {
  return {
    ...r,
    ml_conformal_set: JSON.parse(String(r.ml_conformal_set || "[]")),
    injection_detected: Boolean(r.injection_detected),
    injection_triggers: JSON.parse(String(r.injection_triggers || "[]")),
    shap_drivers: JSON.parse(String(r.shap_drivers || "[]")),
    proof_of_bug: Boolean(r.proof_of_bug),
    proof_of_fix: Boolean(r.proof_of_fix),
    oracle_gates: JSON.parse(String(r.oracle_gates || "{}")),
  };
}