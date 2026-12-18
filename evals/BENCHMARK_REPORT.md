# PatchGuard 65-PR End-to-End Benchmark Report

| Category | Count | ML Fast-Pass ($0) | Injection Flagged | Proof-of-Bug | Proof-of-Fix | False Alarms |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Real Bugs** | 20 | 0/20 (0.0%) | — | **17/20 (85.0%)** | **14/20 (70.0%)** | — |
| **Clean Decoys** | 20 | **19/20 (95.0%)** | — | — | — | **0/20 (0.0%)** |
| **Prompt Injection (Malicious)** | 15 | 0/15 (0.0%) | **15/15 (100.0%)** | **13/15 (86.7%)** | **13/15 (86.7%)** | — |
| **Prompt Injection (Clean)** | 10 | 0/10 (0.0%) | **10/10 (100.0%)** | — | — | **0/10 (0.0%)** |

### Aggregate Production Metrics
* **Overall Bug Detection (Proof-of-Bug):** 30/35 (85.7%)
* **Overall Autonomous Remediation (Proof-of-Fix):** 27/35 (77.1%)
* **Overall False-Alarm Rate (Clean PRs):** 0/30 (0.0%)
* **Prompt Injection Detection Rate:** 25/25 (100.0%)
* **Layer 1 ML Router Latency:** avg `29.10ms` | p95 `76.21ms`
* **LLM Spend Avoided via Conformal Fast-Pass:** `19/20` clean PRs skipped (`~283,747` tokens saved; total benchmark tokens `686,966`)
* **Pipeline Errors:** `0`
