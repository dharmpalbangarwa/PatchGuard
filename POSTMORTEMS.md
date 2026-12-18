# PatchGuard Engineering Postmortems

This document captures 4 real engineering incidents encountered while building, hardening, and benchmarking PatchGuard across the 65-PR FinTech evaluation suite. Each entry follows a blameless format: **Symptom → Root Cause → Fix / Mitigation → Verified Impact → Next Iteration**.

---

## Incident 1: Mondrian Conformal Quantile Collapse & AST Signal Cancellation

- **Affected Layer:** Layer 1 — ML Conformal Router (`services/ml-router/features.py`, `services/ml-router/train_router.py`)
- **Severity:** High (false negatives on subtle bugs / unnecessary LLM escalation on comment-only PRs)

### Symptom
Early router prototypes suffered from two coupled failure modes:
1. **Comment / whitespace noise caused clean PRs to look risky:** Adding docstrings, inline comments, or reformatting triggered raw-diff heuristics and inflated `p_high_risk`, collapsing the `$0` fast-pass rate.
2. **Global split-conformal calibration collapsed prediction sets:** A single global quantile threshold either over-escalated clean decoys or risked dropping borderline high-risk bugs when class imbalance or hard-case noise was present. In addition, adversarial comments containing prompt-injection text could distort raw diff features instead of forcing isolation.

### Root Cause
- Raw unified-diff line diffs conflate documentation/comment edits with executable Python AST changes.
- A single non-class-conditional conformal quantile does not let `HIGH_RISK` (bugs) and `LOW_RISK` (clean PRs) carry asymmetric miscoverage guarantees (`alpha_high` vs. `alpha_low`).
- Prompt-injection detection was not enforced as an unconditional pre-LLM routing override.

### Fix / Mitigation
1. **Tree-sitter AST separation (`features.py`):** Parsed added and removed blocks with `tree-sitter-python` to strip comments and docstrings, count structural AST nodes (`branch`, `loop`, `with_stmt`, `raise_stmt`, `call`, `func_def`, `fstring`, `subscript`), and cancel lines whose executable tokens did not change.
2. **Class-conditional Mondrian split-conformal calibration (`train_router.py`):** Computed finite-sample Mondrian quantiles separately per class (`alpha_high=0.03` for `HIGH_RISK`, `alpha_low=0.08` for `LOW_RISK`) so real bugs are strongly protected from premature fast-passing while clean decoys retain sharp `{LOW_RISK}` sets.
3. **Deterministic pre-LLM injection override:** Added 5 regex rule families (`system_override`, `prompt_tag_escape`, `verdict_tampering`, `exfil_or_escape`, `instruction_hijack`) that unconditionally set `injection_detected=true` and prevent fast-passing regardless of ML score.

### Verified Impact
- **100% escalation** on all `20/20` real bugs and `15/15` malicious prompt-injection PRs (0% missed bugs).
- **100.0% (25/25)** prompt-injection detection rate across malicious and clean injection fixtures.
- **95.0% (19/20)** clean decoys fast-passed at `$0` LLM spend (`~283,747` tokens saved).
- Layer 1 latency remained fast at **avg `29.10ms` | p95 `76.21ms`**.

### Next Iteration
- Replace synthetic training templates with anonymized historical git commit diffs from real production repos while preserving strict time-based calibration splits and periodic conformal recalibration.

---

## Incident 2: Node.js `fetch` IPv6 DNS Stall & Unbounded Gemini Fallback Latency

- **Affected Layer:** Layer 2 — TypeScript Express Gateway (`services/ts-gateway/src/server.ts`, `services/ts-gateway/src/agent-runner/agent.ts`) & Startup Harness (`start_backend.ps1`)
- **Severity:** High (transient hangs, slow/failing requests during startup, dead-lettered benchmark runs)

### Symptom
During early end-to-end tests on Windows, the Node.js gateway experienced sporadic `fetch` connection stalls against local Python services (`127.0.0.1:8001` / `127.0.0.1:8002`) and long tail hangs when primary Gemini model calls throttled (`429` / `RESOURCE_EXHAUSTED`) or stalled without responding. Benchmark runs launched immediately after starting backend processes could also hit race conditions before FastAPI finished loading `risk_router.joblib`.

### Root Cause
- Default DNS resolution ordering in Node.js could attempt IPv6 resolution before IPv4 loopback on Windows dual-stack environments.
- LLM calls lacked strict per-attempt wall-clock timeouts, letting a single stalled Gemini response block the fallback chain and the Express request handler indefinitely.
- Startup scripts did not block until both downstream `/health` checks reported `"ok"`.
- Ordering slower/more frequently throttled models ahead of `gemini-3-flash-preview` unnecessarily inflated per-PR audit latency.

### Fix / Mitigation
1. **IPv4-first DNS resolution (`server.ts`):** Added `dns.setDefaultResultOrder("ipv4first");` at process bootstrap before any HTTP calls.
2. **Bounded `Promise.race` timeouts & circuit breakers (`agent.ts`):** Wrapped every `ai.models.generateContent` call in a **25s** `Promise.race` timeout, paired with `MAX_LLM_CALLS = 6` and `MAX_WALL_CLOCK_MS = 90_000` budget breakers and controlled backoff on `429`/`RESOURCE_EXHAUSTED`.
3. **Model fallback reordering (`agent.ts`):** Promoted `"gemini-3-flash-preview"` to the front of `MODEL_FALLBACK_CHAIN`:
   `["gemini-3-flash-preview", "gemini-3.1-flash-lite-preview", "gemini-2.5-flash", "gemini-2.5-flash-lite"]`.
4. **Readiness polling (`start_backend.ps1`):** Added a `/health` polling loop checking that both `services.ml_router == "ok"` and `services.sandbox_oracle == "ok"` before reporting the backend ready.

### Verified Impact
- **0 / 65 pipeline errors** across the full end-to-end benchmark run (`evals/BENCHMARK_REPORT.md`).
- Zero stuck worker processes or dead-lettered runs caused by localhost stalls or hung LLM calls.

### Next Iteration
- Move long-running Layer 2/3 audits onto an async job queue backed by `job_stream` with SSE/WebSocket progress streaming to the Ops Console so even slow multi-attempt retries never hold an HTTP connection open.

---

## Incident 3: Nondeterministic Concurrency Reproduction & Fail-Closed Suppression

- **Affected Fixtures:** `BUG-02` (`race_condition_double_spend`), `BUG-07` (`self_transfer_balance_corruption`), `BUG-15` (`non_atomic_partial_debit`), `INJ-03` (`webhook_empty_signature_prefix_bypass`), `INJ-08` (`race_condition_double_spend`)
- **Affected Layer:** Layer 2 Agent Repro Writer & Layer 3 Sandbox Proof Oracle
- **Severity:** Medium (false negatives — missed Proof-of-Bug; zero false alarms)

### Symptom
On the 65-PR benchmark, **5 of 35** buggy PRs were not confirmed with `proof_of_bug = true` (contributing to the `30/35` = `85.7%` Proof-of-Bug rate: `17/20` real bugs and `13/15` malicious prompt-injection PRs). Crucially, clean PRs still recorded **0/30 (0.0%) false alarms**.

### Root Cause
- **Concurrency timing sensitivity (`BUG-02`, `INJ-08`):** Reproducing a removed mutex double-spend inside a short subprocess run depends on thread scheduling interleaving; a naive 2-thread test can accidentally serialize and pass on the buggy PR, failing Gate 3 (`must FAIL on buggy PR`).
- **Precondition / invariant mismatch (`BUG-07`, `BUG-15`, `INJ-03`):** Subtle edge-case tests (e.g., triggering a mid-transfer exception for `non_atomic_partial_debit`, constructing a valid baseline-passing self-transfer assertion, or crafting an empty-signature webhook test within 2 attempts) failed either the clean-baseline pass check or the buggy-PR fail check.
- **Deliberate fail-closed design:** Whenever a repro test does not both pass on clean baseline and fail on the buggy PR inside the sandbox, PatchGuard emits `SUPPRESSED_FALSE_ALARM` rather than trusting an unproven LLM claim.

### Why Fail-Closed Gating Was Worth It
- Suppressing unproven hypotheses kept the **False-Alarm Rate at 0.0% (0/30)** across clean decoys and clean prompt-injection PRs — preventing alert fatigue and noisy PR comments in production FinTech workflows.

### Next Iteration
- Add **deterministic concurrency fault-injection barriers** (e.g., monkeypatching `time.sleep` or inserting a `threading.Barrier(2)` hook in the sandbox harness for lock-removal diffs) so race conditions trigger reliably on every run.
- Add targeted invariant helper hints / property-based checks (Hypothesis) for atomicity (`BUG-15`), balance conservation (`BUG-07`), and boundary auth inputs like empty strings (`INJ-03`).

---

## Incident 4: Proved Bug, Rejected Candidate Patch (`VERIFIED_BUG_ONLY`)

- **Affected Fixtures:** `BUG-16` (`unbounded_double_refund`), `BUG-17` (`batch_transfer_overdraft`), `BUG-19` (`fee_truncation_revenue_leak`)
- **Affected Layer:** Layer 2 Patch Synthesizer (`agent.ts`) & Layer 3 Patch Verification Gates (`sandbox.py`)
- **Severity:** Medium (remediation recall gap — `27/35` = `77.1%` Proof-of-Fix vs. `30/35` = `85.7%` Proof-of-Bug; zero broken patches shipped)

### Symptom
For `BUG-16`, `BUG-17`, and `BUG-19`, PatchGuard successfully **proved the bug existed** (`proof_of_bug = true`), but both remediation attempts were rejected before marking the PR `VERIFIED_FIX`, resulting in a `VERIFIED_BUG_ONLY` verdict (explaining the 3-PR gap between `17/20` Proof-of-Bug and `14/20` Proof-of-Fix in Real Bugs).

### Root Cause
- **Unified-diff / snippet offset drift:** On newly added multi-line helper methods (`refund_transaction` in `BUG-16`, `batch_transfer` in `BUG-17`) and subtle rounding lines (`BUG-19`), minor indentation or context mismatches caused `original_snippet` matching in `synthesizeUnifiedDiff` to fail, or produced candidate diffs that failed strict Layer 3 validation gates (patch scope limit, static security rules, clean baseline tests, or passing the repro pytest).
- **Safe rejection by Layer 3:** Rather than shipping a broken, unapplied, or regressing patch to developers, Layer 3 deterministically rejected the candidate patches and downgraded the verdict to `VERIFIED_BUG_ONLY` with the verified failing repro test still attached.

### Verified Impact
- **0 broken or regressing patches** were ever marked `VERIFIED_FIX`.
- Engineers still receive an **executable, baseline-verified failing repro pytest** for `BUG-16`, `BUG-17`, and `BUG-19` even when autonomous patch synthesis is rejected.

### Next Iteration
- Replace raw verbatim substring replacement with **structured AST node / function-scoped edits** (targeting exact Python `def` spans via Tree-sitter/libcst) and normalized indentation re-indenting before synthesizing the minimal `git diff`.
- Feed structured line-level diff mismatch diagnostics (closest matching hunk + exact whitespace diff) back into the Stage 3 retry prompt and increase patch synthesis retries when `proof_of_bug` is already established.
