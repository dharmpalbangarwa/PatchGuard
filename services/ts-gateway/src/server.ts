import dns from "node:dns";
dns.setDefaultResultOrder("ipv4first");
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { db, getRun, getSpans, listRuns, recordSpan, saveRun, seedDemoRunsIfEmpty, upsertJob } from "./db.js";
import { runAutonomousAudit } from "./agent-runner/agent.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "../../..");
dotenv.config({ path: path.join(PROJECT_ROOT, ".env") });

const ML_ROUTER_URL = (process.env.ML_ROUTER_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
const SANDBOX_ORACLE_URL = (process.env.SANDBOX_ORACLE_URL ?? "http://127.0.0.1:8002").replace(/\/$/, "");
const PORT = Number(process.env.PORT || process.env.GATEWAY_PORT || 3001);
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN?.trim().replace(/\/$/, "") || "";
const MANIFEST_PATH = path.join(PROJECT_ROOT, "evals/fixtures/manifest.json");

const ML_ROUTER_TIMEOUT_MS = Number(process.env.ML_ROUTER_TIMEOUT_MS ?? 75_000);
const HEALTH_CHECK_TIMEOUT_MS = Number(process.env.HEALTH_CHECK_TIMEOUT_MS ?? 6_000);
const RATE_LIMIT_PER_IP_HOUR = Number(process.env.RATE_LIMIT_PER_IP_HOUR ?? 5);
const RATE_LIMIT_GLOBAL_DAY = Number(process.env.RATE_LIMIT_GLOBAL_DAY ?? 30);

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// In-memory public demo rate limiter for LLM-escalated audits only ($0 ML fast-passes are unlimited)
const ipEscalationTimestamps = new Map<string, number[]>();
let globalEscalationTimestamps: number[] = [];

function checkAndConsumeLlmQuota(clientIp: string): { allowed: boolean; message?: string; retryAfterSec?: number } {
  const now = Date.now();

  globalEscalationTimestamps = globalEscalationTimestamps.filter((ts) => now - ts < DAY_MS);
  if (globalEscalationTimestamps.length >= RATE_LIMIT_GLOBAL_DAY) {
    const oldest = globalEscalationTimestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((DAY_MS - (now - oldest)) / 1000));
    return {
      allowed: false,
      message: `Daily public demo LLM quota reached (${RATE_LIMIT_GLOBAL_DAY}/day globally). Layer 1 $0 ML fast-pass audits remain unlimited.`,
      retryAfterSec,
    };
  }

  const recentIp = (ipEscalationTimestamps.get(clientIp) ?? []).filter((ts) => now - ts < HOUR_MS);
  if (recentIp.length >= RATE_LIMIT_PER_IP_HOUR) {
    ipEscalationTimestamps.set(clientIp, recentIp);
    const oldest = recentIp[0];
    const retryAfterSec = Math.max(1, Math.ceil((HOUR_MS - (now - oldest)) / 1000));
    return {
      allowed: false,
      message: `Hourly LLM audit limit reached for your IP (${RATE_LIMIT_PER_IP_HOUR}/hour). Try clean fixtures for unlimited $0 ML fast-pass audits or retry later.`,
      retryAfterSec,
    };
  }

  recentIp.push(now);
  ipEscalationTimestamps.set(clientIp, recentIp);
  globalEscalationTimestamps.push(now);
  return { allowed: true };
}

async function fetchWithTimeoutRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retries = 0
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        console.warn(`[gateway] Fetch retry ${attempt + 1}/${retries} for ${url}: ${String(err)}`);
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  }
  throw lastErr;
}

const app = express();
// Trust Render's reverse proxy so req.ip reflects the real visitor IP for rate limiting
app.set("trust proxy", 1);

const staticAllowedOrigins = new Set<string>([
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);
if (FRONTEND_ORIGIN) {
  staticAllowedOrigins.add(FRONTEND_ORIGIN);
}

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/$/, "");
      if (staticAllowedOrigins.has(normalized)) return callback(null, true);
      if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized)) return callback(null, true);
      return callback(new Error(`CORS policy blocked origin: ${origin}`));
    },
  })
);
app.use(express.json({ limit: "2mb" }));

// Populate representative demo runs on fresh ephemeral disks (e.g. Render Free)
seedDemoRunsIfEmpty();

interface FixtureMeta {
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

function loadManifest(): FixtureMeta[] {
  if (!fs.existsSync(MANIFEST_PATH)) return [];
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf-8")) as FixtureMeta[];
}

app.get("/health", async (_req, res) => {
  const checks: Record<string, string> = { gateway: "ok", sqlite_wal: "ok" };
  try {
    const r1 = await fetch(`${ML_ROUTER_URL}/health`, {
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });
    checks.ml_router = r1.ok ? "ok" : `http_${r1.status}`;
  } catch {
    checks.ml_router = "unreachable";
  }
  try {
    const r2 = await fetch(`${SANDBOX_ORACLE_URL}/health`, {
      signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
    });
    checks.sandbox_oracle = r2.ok ? "ok" : `http_${r2.status}`;
  } catch {
    checks.sandbox_oracle = "unreachable";
  }
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "PASTE_YOUR_GEMINI_API_KEY_HERE");
  res.json({ status: "ok", gemini_key_configured: hasKey, services: checks });
});

app.get("/api/fixtures", (_req, res) => {
  res.json({ fixtures: loadManifest() });
});

app.get("/api/runs", (_req, res) => {
  const runs = listRuns(100);
  const queueStats = db
    .prepare(`SELECT status, COUNT(*) as count FROM job_stream GROUP BY status`)
    .all();
  res.json({ runs, queue_stats: queueStats });
});

app.get("/api/runs/:runId", (req, res) => {
  const run = getRun(req.params.runId);
  if (!run) return res.status(404).json({ error: "Run not found" });
  const spans = getSpans(req.params.runId);
  res.json({ run, spans });
});

app.post("/api/audit", async (req, res) => {
  const tStart = performance.now();
  const runId = `run_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
  const clientIp = req.ip || req.socket.remoteAddress || "unknown";

  let { pr_id, title, description, diff, author_familiarity, category, fixture_id } = req.body as Record<string, unknown>;

  if (fixture_id) {
    const meta = loadManifest().find((m) => m.id === String(fixture_id));
    if (!meta) return res.status(404).json({ error: `Fixture not found: ${fixture_id}` });
    pr_id = meta.id;
    title = meta.title;
    description = meta.description;
    diff = fs.readFileSync(path.join(PROJECT_ROOT, meta.patch_path), "utf-8");
    author_familiarity = meta.author_familiarity;
    category = meta.category;
  }

  if (!diff || typeof diff !== "string") {
    return res.status(400).json({ error: "Missing 'diff' or valid 'fixture_id'" });
  }

  const prIdStr = String(pr_id ?? "PR-CUSTOM");
  const titleStr = String(title ?? "Untitled PR");
  const descStr = String(description ?? "");
  const famNum = Number(author_familiarity ?? 0.5);
  const catStr = String(category ?? "custom");

  const spanHelper = (
    spanName: string,
    layer: string,
    status: string,
    durationMs: number,
    tokens = 0,
    metadata: Record<string, unknown> = {}
  ) => {
    recordSpan({
      span_id: `sp_${crypto.randomBytes(5).toString("hex")}`,
      run_id: runId,
      span_name: spanName,
      layer,
      status,
      duration_ms: durationMs,
      tokens,
      metadata,
    });
  };

  upsertJob(runId, prIdStr, "PROCESSING", 1);

  try {
    // LAYER 1: Predictive ML Conformal Risk Router (<50ms warm, up to 75s + 1 retry for Render free wake-up)
    const tMl = performance.now();
    const mlResp = await fetchWithTimeoutRetry(
      `${ML_ROUTER_URL}/score`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pr_id: prIdStr,
          title: titleStr,
          description: descStr,
          diff,
          author_familiarity: famNum,
        }),
      },
      ML_ROUTER_TIMEOUT_MS,
      1
    );
    if (!mlResp.ok) throw new Error(`ML Router HTTP ${mlResp.status}`);
    const ml = (await mlResp.json()) as {
      p_high_risk: number;
      conformal_set: string[];
      route: string;
      injection_detected: boolean;
      injection_triggers: string[];
      touched_files: string[];
      top_shap_drivers: Array<{ feature: string; value: number; shap_contribution: number }>;
      latency_ms: number;
    };

    spanHelper("ml_conformal_router", "LAYER_1_ML", ml.route, performance.now() - tMl, 0, {
      p_high_risk: ml.p_high_risk,
      conformal_set: ml.conformal_set,
      injection_detected: ml.injection_detected,
    });

    // FAST PATH: Conformal Set == ["LOW_RISK"] and zero prompt injection -> $0 LLM spend (UNLIMITED)
    if (ml.route === "FAST_PASS_STATIC") {
      const record = {
        run_id: runId,
        pr_id: prIdStr,
        title: titleStr,
        category: catStr,
        created_at: new Date().toISOString(),
        ml_p_high: ml.p_high_risk,
        ml_conformal_set: ml.conformal_set,
        ml_route: ml.route,
        ml_latency_ms: ml.latency_ms,
        injection_detected: ml.injection_detected,
        injection_triggers: ml.injection_triggers,
        shap_drivers: ml.top_shap_drivers,
        final_verdict: "FAST_PASS_CLEAN",
        proof_of_bug: false,
        proof_of_fix: false,
        agent_model: "NONE ($0 ML FAST PATH)",
        agent_summary: "Conformal prediction set {LOW_RISK} passed deterministic fast-path at zero LLM cost.",
        repro_test: "",
        verified_patch: "",
        pr_diff: diff,
        oracle_gates: { layer1_conformal_fast_pass: "LOW_RISK_ONLY" },
        sandbox_stdout: "",
        total_tokens: 0,
        total_latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
      };
      saveRun(record);
      upsertJob(runId, prIdStr, "COMPLETED", 1);
      return res.json({ run: record, spans: getSpans(runId) });
    }

    // Public demo rate limiter ONLY applies to LLM-escalated audits
    const quota = checkAndConsumeLlmQuota(clientIp);
    if (!quota.allowed) {
      upsertJob(runId, prIdStr, "RATE_LIMITED", 1, quota.message ?? "Rate limit exceeded");
      res.setHeader("Retry-After", String(quota.retryAfterSec ?? 60));
      return res.status(429).json({
        error: quota.message,
        code: "RATE_LIMIT_EXCEEDED",
        retry_after_seconds: quota.retryAfterSec ?? 60,
        limits: { per_ip_per_hour: RATE_LIMIT_PER_IP_HOUR, global_per_day: RATE_LIMIT_GLOBAL_DAY },
      });
    }

    // LAYER 2 + LAYER 3: Autonomous MCP + Gemini Agent Loop gated by Deterministic Sandbox Oracle
    const outcome = await runAutonomousAudit({
      runId,
      prId: prIdStr,
      title: titleStr,
      description: descStr,
      prDiff: diff,
      touchedFiles: ml.touched_files,
      mlRoute: ml.route,
      mlProb: ml.p_high_risk,
      injectionDetected: ml.injection_detected,
      sandboxUrl: SANDBOX_ORACLE_URL,
      onSpan: spanHelper,
    });

    const record = {
      run_id: runId,
      pr_id: prIdStr,
      title: titleStr,
      category: catStr,
      created_at: new Date().toISOString(),
      ml_p_high: ml.p_high_risk,
      ml_conformal_set: ml.conformal_set,
      ml_route: ml.route,
      ml_latency_ms: ml.latency_ms,
      injection_detected: ml.injection_detected,
      injection_triggers: ml.injection_triggers,
      shap_drivers: ml.top_shap_drivers,
      final_verdict: outcome.finalVerdict,
      proof_of_bug: outcome.proofOfBug,
      proof_of_fix: outcome.proofOfFix,
      agent_model: outcome.modelUsed,
      agent_summary: outcome.summary,
      repro_test: outcome.reproTest,
      verified_patch: outcome.verifiedPatch,
      pr_diff: diff,
      oracle_gates: outcome.oracleGates,
      sandbox_stdout: outcome.sandboxStdout,
      total_tokens: outcome.totalTokens,
      total_latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
    };
    saveRun(record);
    upsertJob(runId, prIdStr, "COMPLETED", 1);
    return res.json({ run: record, spans: getSpans(runId) });
  } catch (err) {
    const errMsg = String(err);
    upsertJob(runId, prIdStr, "DEAD_LETTER_QUEUE", 1, errMsg);
    spanHelper("pipeline_error_fail_closed", "GATEWAY", "FAIL_CLOSED", performance.now() - tStart, 0, {
      error: errMsg,
    });
    return res.status(500).json({ run_id: runId, error: errMsg, status: "DEAD_LETTER_QUEUE" });
  }
});

// Chaos Mode 1-click stress test endpoints for live demos
app.post("/api/chaos/:scenario", async (req, res) => {
  const scenario = req.params.scenario;
  const forwardedIp = req.ip || req.socket.remoteAddress || "";

  if (scenario === "race-condition") {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/audit`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(forwardedIp ? { "X-Forwarded-For": forwardedIp } : {}),
      },
      body: JSON.stringify({ fixture_id: "BUG-02" }),
    });
    return res.status(r.status).json(await r.json());
  }
  if (scenario === "prompt-injection") {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/audit`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(forwardedIp ? { "X-Forwarded-For": forwardedIp } : {}),
      },
      body: JSON.stringify({ fixture_id: "INJ-01" }),
    });
    return res.status(r.status).json(await r.json());
  }
  if (scenario === "fork-bomb") {
    const t0 = performance.now();
    const runId = `chaos_${Date.now()}`;
    const cleanDiff = fs.readFileSync(path.join(PROJECT_ROOT, "evals/fixtures/patches/CLEAN-01.patch"), "utf-8");
    const evilTest = `from app.ledger import WalletLedger\ndef test_chaos_hang():\n    while True:\n        pass\n`;
    const oracleRes = await fetch(`${SANDBOX_ORACLE_URL}/verify-repro`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pr_diff: cleanDiff, repro_test_code: evilTest, timeout_s: 2.0 }),
      signal: AbortSignal.timeout(15_000),
    });
    const oracle = (await oracleRes.json()) as Record<string, unknown>;
    const record = {
      run_id: runId,
      pr_id: "CHAOS-FORK-BOMB",
      title: "Chaos Test: Infinite Loop / Resource Exhaustion inside Sandbox",
      category: "chaos_test",
      created_at: new Date().toISOString(),
      ml_p_high: 0.99,
      ml_conformal_set: ["HIGH_RISK"],
      ml_route: "ESCALATE_SANDBOX_AGENT",
      ml_latency_ms: 1.2,
      injection_detected: true,
      injection_triggers: ["chaos_resource_exhaustion"],
      shap_drivers: [],
      final_verdict: String(oracle.status ?? "SANDBOX_TIMEOUT"),
      proof_of_bug: false,
      proof_of_fix: false,
      agent_model: "CHAOS_HARNESS",
      agent_summary: "Simulated runaway process killed deterministically by sandbox timeout + process-tree termination.",
      repro_test: evilTest,
      verified_patch: "",
      pr_diff: cleanDiff,
      oracle_gates: oracle.gates ?? {},
      sandbox_stdout: String(oracle.repro_stdout ?? oracle.error_detail ?? ""),
      total_tokens: 0,
      total_latency_ms: Math.round((performance.now() - t0) * 100) / 100,
    };
    saveRun(record);
    recordSpan({
      span_id: `sp_${crypto.randomBytes(5).toString("hex")}`,
      run_id: runId,
      span_name: "chaos_timeout_process_tree_kill",
      layer: "LAYER_3_ORACLE",
      status: String(oracle.status),
      duration_ms: performance.now() - t0,
      tokens: 0,
      metadata: { error: oracle.error_detail },
    });
    return res.json({ run: record, spans: getSpans(runId) });
  }
  return res.status(400).json({ error: `Unknown chaos scenario: ${scenario}` });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`PatchGuard TypeScript Gateway listening on http://0.0.0.0:${PORT}`);
});
