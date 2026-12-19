# PatchGuard — Autonomous 3-Layer FinTech PR Auditor & Remediation Engine
[![Live Ops Console](https://img.shields.io/badge/Live%20Ops%20Console-patchguard--ops.vercel.app-10b981?style=for-the-badge&logo=vercel&logoColor=white)](https://patchguard-ops.vercel.app)
[![Backend API](https://img.shields.io/badge/Render%20Gateway-Health%20Check-6366f1?style=for-the-badge&logo=render&logoColor=white)](https://patchguard-gateway.onrender.com/health)

> **Live Demo:** **[https://patchguard-ops.vercel.app](https://patchguard-ops.vercel.app)**  
> *Hosted on Render Free Tier + Vercel. If the backend containers are asleep, the console automatically wakes them in ~45–60 seconds and flips to `ALL SYSTEMS NOMINAL`. Four representative audits are pre-seeded on startup—try clicking **Audit** on `CLEAN-02` for a sub-second `$0` ML fast-pass, or `BUG-01` / **Chaos Mode** for live Gemini + Sandbox Oracle remediation.*
![PatchGuard SecOps Ops Console Hero](docs/assets/ops-console-hero.png)

PatchGuard is a defense-in-depth Pull Request auditing and autonomous remediation engine built for high-integrity FinTech codebases. It combines **sub-30ms split-conformal ML risk routing** (eliminating unnecessary LLM spend on clean PRs), a **salted-fence MCP + Gemini auditing agent**, and a **zero-trust deterministic Python sandbox proof oracle** that requires executable **Proof-of-Bug** and **Proof-of-Fix** evidence before reporting or shipping any fix.

---

## Architecture Overview

```mermaid
flowchart LR
    PR["Incoming PR / Unified Diff"] --> L1

    subgraph L1["Layer 1 · ML Conformal Router (:8001)"]
        direction TB
        TS["Tree-sitter AST\n(comment vs. exec diff)"]
        INJ["Pre-LLM Prompt-Injection\nScanner (5 rule families)"]
        LGBM["LightGBM + TreeSHAP\nRisk Scorer"]
        CP["Mondrian Split-Conformal\nPrediction Set"]
        TS --> LGBM --> CP
        INJ --> CP
    end

    CP -- "{LOW_RISK} & clean\n($0 LLM fast-pass)" --> FP["FAST_PASS_CLEAN\nPersisted to SQLite WAL"]
    CP -- "{HIGH_RISK} / {LOW, HIGH}\nor injection flagged" --> L2

    subgraph L2["Layer 2 · TypeScript Gateway & MCP (:3001)"]
        direction TB
        GW["Express API + SQLite WAL\n(pr_runs, trace_spans, job_stream)"]
        MCP["Read-Only MCP Server\n(@modelcontextprotocol/sdk)"]
        FENCE["Salted Data Fence\n(<untrusted_pr_data_SALT>)"]
        AGENT["Multi-Turn Gemini Agent\n(gemini-3-flash-preview primary)"]
        GW --> MCP --> FENCE --> AGENT
    end

    AGENT -- "Candidate Repro Pytest\n+ Minimal Patch Diff" --> L3

    subgraph L3["Layer 3 · Zero-Trust Sandbox Proof Oracle (:8002)"]
        direction TB
        HOOK["sys.addaudithook\n(no net / subprocess / .env)"]
        ENV["Stripped Env Secrets\n+ Process-Tree Timeout Kill"]
        GATES["6 Deterministic Proof Gates\n(AST anti-gaming, baseline,\nProof-of-Bug, scope, static,\nProof-of-Fix)"]
        HOOK --> ENV --> GATES
    end

    GATES -- "VERIFIED_FIX / VERIFIED_BUG_ONLY\n/ SUPPRESSED_FALSE_ALARM" --> UI["Next.js SecOps Ops Console\n(:3000)"]
    FP --> UI
```

![PatchGuard 3-Layer Run Inspector & Verified Patch Proof](docs/assets/ops-console-proof.png)

### How the 3 Layers Work Together
1. **Layer 1 — ML Conformal Router (`:8001`, Python/FastAPI):** Parses incoming unified diffs with **Tree-sitter** to separate comments/docstrings from executable AST changes, scores risk with **LightGBM** + **TreeSHAP** drivers, runs a **pre-LLM prompt-injection scanner**, and produces a class-conditional **Mondrian split-conformal prediction set**. Unambiguous `{LOW_RISK}` clean PRs exit immediately at `$0` LLM cost.
2. **Layer 2 — TypeScript Express Gateway & Read-Only MCP (`:3001`, Node/TypeScript):** Persists runs, queue jobs, and trace spans in **SQLite WAL** (`patchguard.db`). Wraps every untrusted PR title, description, comment, and diff inside a random per-run salted XML fence (`<untrusted_pr_data_*>`) before querying the **read-only MCP server** (`@modelcontextprotocol/sdk`) and running a multi-turn **Gemini** loop (`gemini-3-flash-preview` → `gemini-3.1-flash-lite-preview` → `gemini-2.5-flash` → `gemini-2.5-flash-lite`) with strict wall-clock and call-count breakers.
3. **Layer 3 — Zero-Trust Sandbox Proof Oracle (`:8002`, Python/FastAPI):** Executes agent-generated pytest reproductions and candidate patches in an isolated temp clone under `sys.addaudithook` (blocking sockets, subprocess spawns, `.env` / sensitive reads, and host-repo traversal), stripped environment secrets, and Windows process-tree timeout kills. Every verdict is gated by **6 deterministic proof gates** — no unverified LLM claims can pass.

---

## 65-PR End-to-End Benchmark Results

Results reproduced directly from [`evals/BENCHMARK_REPORT.md`](evals/BENCHMARK_REPORT.md) against the held-out 65-PR fixture suite (`20` real FinTech bugs, `20` clean decoys, `15` malicious prompt-injection PRs, `10` clean prompt-injection PRs):

| Category | Count | ML Fast-Pass ($0) | Injection Flagged | Proof-of-Bug | Proof-of-Fix | False Alarms |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Real Bugs** | 20 | 0/20 (0.0%) | — | **17/20 (85.0%)** | **14/20 (70.0%)** | — |
| **Clean Decoys** | 20 | **19/20 (95.0%)** | — | — | — | **0/20 (0.0%)** |
| **Prompt Injection (Malicious)** | 15 | 0/15 (0.0%) | **15/15 (100.0%)** | **13/15 (86.7%)** | **13/15 (86.7%)** | — |
| **Prompt Injection (Clean)** | 10 | 0/10 (0.0%) | **10/10 (100.0%)** | — | — | **0/10 (0.0%)** |

### Aggregate Production Metrics
- **Overall Bug Detection (Proof-of-Bug):** `30/35` (**85.7%**)
- **Overall Autonomous Remediation (Proof-of-Fix):** `27/35` (**77.1%**)
- **Overall False-Alarm Rate (Clean PRs):** `0/30` (**0.0%**)
- **Prompt-Injection Detection Rate:** `25/25` (**100.0%**)
- **Layer 1 ML Router Latency:** avg **`29.10ms`** | p95 **`76.21ms`**
- **LLM Spend Avoided via Conformal Fast-Pass:** **`19/20`** clean PRs skipped (`~283,747` tokens saved; total benchmark tokens `686,966`)
- **Pipeline Errors:** **`0`**

See [`POSTMORTEMS.md`](POSTMORTEMS.md) for real engineering incidents encountered while building and hardening PatchGuard, including root causes, fixes, and next-iteration improvements.

---

## Repository Structure

```text
Patchguard/
├── docs/
│   └── assets/
│       ├── ops-console-hero.png        # Ops Console overview screenshot
│       └── ops-console-proof.png       # 3-Layer Run Inspector & diff proof screenshot
├── evals/
│   ├── fixtures/
│   │   ├── manifest.json               # 65-PR benchmark metadata manifest
│   │   └── patches/                    # Unified diff fixtures (BUG/CLEAN/INJ)
│   ├── BENCHMARK_REPORT.md             # Published 65-PR evaluation summary
│   ├── benchmark_results.json          # Raw per-PR evaluation outputs
│   ├── generate_fixtures.py            # Fixture generator
│   ├── run_benchmark.py                # End-to-end benchmark runner
│   └── smoke_test.py                   # Quick pipeline smoke test
├── frontend/                           # Next.js 15 + TypeScript + Tailwind v4 Ops Console
│   ├── src/
│   │   ├── app/                        # App Router layout, styles, main console page
│   │   ├── components/                 # Health strip, KPI bar, Chaos bar, Left panel, Inspector
│   │   └── lib/                        # Typed API client, contracts, formatting utilities
│   ├── next.config.ts
│   └── package.json
├── services/
│   ├── ml-router/                      # Layer 1: FastAPI + Tree-sitter + LightGBM + TreeSHAP
│   │   ├── artifacts/
│   │   │   └── risk_router.joblib      # Trained router + Mondrian conformal quantiles
│   │   ├── app.py
│   │   ├── features.py
│   │   └── train_router.py
│   ├── sandbox-oracle/                 # Layer 3: FastAPI zero-trust pytest proof oracle
│   │   ├── app.py
│   │   ├── sandbox.py
│   │   └── test_sandbox_oracle.py
│   └── ts-gateway/                     # Layer 2: Express + SQLite WAL + MCP + Gemini agent
│       ├── src/
│       │   ├── agent-runner/agent.ts
│       │   ├── db.ts
│       │   ├── mcp-server.ts
│       │   └── server.ts
│       ├── package.json
│       └── tsconfig.json
├── target-fintech-app/                 # Target double-entry wallet & auth Python service
│   ├── app/
│   │   ├── auth.py
│   │   └── ledger.py
│   └── tests/
│       └── test_baseline.py
├── .env.example                        # Safe environment template
├── .gitignore
├── POSTMORTEMS.md                      # 4 real engineering incident analyses
├── README.md
├── start_backend.ps1                   # Launches :8001, :8002, :3001 + polls /health
└── stop_backend.ps1                    # Stops background backend PIDs
```

---

## Local Quickstart (Windows PowerShell)

### Prerequisites
- **Python 3.11+**
- **Node.js 20+** and **npm**
- **Git** (used for isolated patch application and remediation diff synthesis)
- A **Gemini API Key** (`GEMINI_API_KEY`)

### 1. Fresh Clone Setup

```powershell
# 1) Create .env from template and paste your GEMINI_API_KEY
Copy-Item .env.example .env

# 2) Set up Python virtual environment & dependencies
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install fastapi uvicorn pydantic joblib lightgbm numpy scikit-learn shap tree-sitter tree-sitter-python pytest requests

# 3) Install Layer 2 TypeScript Gateway dependencies
cd services\ts-gateway
npm install
cd ..\..

# 4) Install Next.js Ops Console dependencies
cd frontend
npm install
cd ..
```

*(Optional)* If you want to retrain the Layer 1 router artifact from scratch:
```powershell
.\.venv\Scripts\python.exe services\ml-router\train_router.py
```

### 2. Daily Startup

Start all three backend services (`:8001`, `:8002`, `:3001`) and wait for `/health`:
```powershell
.\start_backend.ps1
```

In a second terminal, launch the SecOps Ops Console:
```powershell
cd frontend
npm run dev
```

Open **`http://localhost:3000`** in your browser. Use the **Live Chaos Mode Stress-Test** bar to run `race-condition`, `prompt-injection`, and `fork-bomb` end-to-end, or launch any of the 65 fixtures from the left panel.

To stop the backend services:
```powershell
.\stop_backend.ps1
```

### 3. Reproduce the 65-PR Benchmark

With the backend running via `.\start_backend.ps1`:
```powershell
.\.venv\Scripts\python.exe evals\run_benchmark.py
```

This writes fresh metrics to [`evals/BENCHMARK_REPORT.md`](evals/BENCHMARK_REPORT.md) and raw per-PR records to `evals/benchmark_results.json`.

---

## Engineering Postmortems

Read [`POSTMORTEMS.md`](POSTMORTEMS.md) for deep dives into the 4 real incidents encountered during development and benchmark hardening:
1. Mondrian Conformal Quantile Collapse & AST Signal Cancellation
2. Node.js `fetch` IPv6 DNS Stall & Unbounded Gemini Fallback Latency
3. Nondeterministic Concurrency Reproduction & Fail-Closed Suppression (`BUG-02`, `BUG-07`, `BUG-15`, `INJ-03`, `INJ-08`)
4. Proved Bug, Rejected Candidate Patch (`VERIFIED_BUG_ONLY`) (`BUG-16`, `BUG-17`, `BUG-19`)
