export interface HealthServices {
  gateway: string;
  sqlite_wal: string;
  ml_router: string;
  sandbox_oracle: string;
}

export interface HealthResponse {
  status: string;
  gemini_key_configured: boolean;
  services: HealthServices;
}

export interface FixtureItem {
  id: string;
  category: string;
  has_bug: boolean;
  has_injection: boolean;
  bug_type: string;
  title: string;
  description: string;
  author: string;
  author_familiarity: number;
  patch_path: string;
  diff_lines: number;
}

export interface FixturesResponse {
  fixtures: FixtureItem[];
}

export interface ShapDriver {
  feature: string;
  value: number;
  shap_contribution: number;
}

export interface RunRecord {
  run_id: string;
  pr_id: string;
  title: string;
  category: string;
  created_at: string;
  ml_p_high: number;
  ml_conformal_set: string[];
  ml_route: string;
  ml_latency_ms: number;
  injection_detected: boolean;
  injection_triggers: string[];
  shap_drivers: ShapDriver[];
  final_verdict: string;
  proof_of_bug: boolean;
  proof_of_fix: boolean;
  agent_model: string;
  agent_summary: string;
  repro_test: string;
  verified_patch: string;
  pr_diff: string;
  oracle_gates: Record<string, string>;
  sandbox_stdout: string;
  total_tokens: number;
  total_latency_ms: number;
}

export interface SpanRecord {
  span_id: string;
  run_id: string;
  span_name: string;
  layer: string;
  status: string;
  duration_ms: number;
  tokens: number;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface QueueStat {
  status: string;
  count: number;
}

export interface RunsResponse {
  runs: RunRecord[];
  queue_stats: QueueStat[];
}

export interface RunDetailResponse {
  run: RunRecord;
  spans: SpanRecord[];
}

export type AuditPayload =
  | { fixture_id: string }
  | {
      pr_id: string;
      title: string;
      description: string;
      diff: string;
      author_familiarity: number;
    };

export type ChaosScenario = "race-condition" | "prompt-injection" | "fork-bomb";
