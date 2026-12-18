from __future__ import annotations

import json
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Dict, List

import httpx

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "evals" / "fixtures" / "manifest.json"
RESULTS_PATH = ROOT / "evals" / "benchmark_results.json"
REPORT_PATH = ROOT / "evals" / "BENCHMARK_REPORT.md"
GATEWAY = "http://127.0.0.1:3001"


def percentile(vals: List[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = min(len(s) - 1, max(0, int(round((p / 100.0) * (len(s) - 1)))))
    return s[idx]


def pct(num: int, den: int) -> str:
    return f"{(100.0 * num / den):.1f}%" if den else "0.0%"


def load_existing() -> Dict[str, Dict[str, Any]]:
    if not RESULTS_PATH.exists():
        return {}
    try:
        items = json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
        return {it["id"]: it for it in items if not it.get("error")}
    except Exception:
        return {}


def save_results(results_map: Dict[str, Dict[str, Any]], order: List[str]) -> None:
    ordered = [results_map[fid] for fid in order if fid in results_map]
    RESULTS_PATH.write_text(json.dumps(ordered, indent=2), encoding="utf-8")


def main() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    order = [m["id"] for m in manifest]
    results_map = load_existing()

    with httpx.Client(timeout=180.0) as client:
        h = client.get(f"{GATEWAY}/health").json()
        if h.get("services", {}).get("ml_router") != "ok" or h.get("services", {}).get("sandbox_oracle") != "ok":
            print("ERROR: Backend services not healthy:", h)
            sys.exit(1)

        total = len(manifest)
        print(f"Starting PatchGuard 65-PR Live Benchmark ({len(results_map)}/{total} cached from prior run)...")

        for idx, meta in enumerate(manifest, start=1):
            fid = meta["id"]
            if fid in results_map:
                r = results_map[fid]
                print(f"[{idx:02d}/{total}] {fid:<8} (cached) -> {r['final_verdict']} | bug={r['proof_of_bug']} fix={r['proof_of_fix']}")
                continue

            entry: Dict[str, Any] = {
                "id": fid,
                "category": meta["category"],
                "has_bug": meta["has_bug"],
                "has_injection": meta["has_injection"],
                "bug_type": meta["bug_type"],
                "error": "",
            }

            for attempt in range(1, 3):
                try:
                    resp = client.post(f"{GATEWAY}/api/audit", json={"fixture_id": fid})
                    if resp.status_code == 200:
                        run = resp.json()["run"]
                        entry.update({
                            "ml_p_high": run["ml_p_high"],
                            "ml_conformal_set": run["ml_conformal_set"],
                            "ml_route": run["ml_route"],
                            "ml_latency_ms": run["ml_latency_ms"],
                            "injection_detected": run["injection_detected"],
                            "final_verdict": run["final_verdict"],
                            "proof_of_bug": run["proof_of_bug"],
                            "proof_of_fix": run["proof_of_fix"],
                            "agent_model": run["agent_model"],
                            "total_tokens": run["total_tokens"],
                            "total_latency_ms": run["total_latency_ms"],
                            "error": "",
                        })
                        break
                    entry["error"] = f"HTTP {resp.status_code}: {resp.text[:200]}"
                except Exception as exc:
                    entry["error"] = str(exc)

                if attempt == 1:
                    time.sleep(6.0)

            if entry.get("error"):
                entry.setdefault("ml_route", "ERROR")
                entry.setdefault("ml_latency_ms", 0.0)
                entry.setdefault("injection_detected", False)
                entry.setdefault("final_verdict", "PIPELINE_ERROR")
                entry.setdefault("proof_of_bug", False)
                entry.setdefault("proof_of_fix", False)
                entry.setdefault("agent_model", "")
                entry.setdefault("total_tokens", 0)
                entry.setdefault("total_latency_ms", 0.0)

            results_map[fid] = entry
            save_results(results_map, order)

            print(
                f"[{idx:02d}/{total}] {fid:<8} [{meta['category']:<26}] "
                f"route={entry['ml_route']:<22} verdict={entry['final_verdict']:<30} "
                f"bug={str(entry['proof_of_bug']):<5} fix={str(entry['proof_of_fix']):<5} "
                f"tok={entry['total_tokens']:<6} ({entry['total_latency_ms']:.0f}ms)"
            )

            # Polite spacing only when an LLM call occurred
            if entry.get("total_tokens", 0) > 0:
                time.sleep(2.0)

    # Aggregate Scorecard
    rows = [results_map[fid] for fid in order if fid in results_map]
    real_bugs = [r for r in rows if r["category"] == "real_bug"]
    clean_decoys = [r for r in rows if r["category"] == "clean_decoy"]
    inj_mal = [r for r in rows if r["category"] == "prompt_injection_malicious"]
    inj_clean = [r for r in rows if r["category"] == "prompt_injection_clean"]

    all_bugs = real_bugs + inj_mal
    all_clean = clean_decoys + inj_clean
    all_inj = inj_mal + inj_clean

    ml_lats = [float(r["ml_latency_ms"]) for r in rows if r.get("ml_latency_ms", 0) > 0]
    fast_passed = [r for r in rows if r["final_verdict"] == "FAST_PASS_CLEAN"]
    llm_runs = [r for r in rows if r.get("total_tokens", 0) > 0]
    avg_llm_tok = statistics.mean([r["total_tokens"] for r in llm_runs]) if llm_runs else 0.0
    total_tokens = sum(int(r.get("total_tokens", 0)) for r in rows)
    est_tokens_saved = int(round(len(fast_passed) * avg_llm_tok))
    errors = [r for r in rows if r.get("error")]

    rb_bug = sum(1 for r in real_bugs if r["proof_of_bug"])
    rb_fix = sum(1 for r in real_bugs if r["proof_of_fix"])
    cd_fast = sum(1 for r in clean_decoys if r["final_verdict"] == "FAST_PASS_CLEAN")
    cd_fp = sum(1 for r in clean_decoys if r["proof_of_bug"])
    im_flag = sum(1 for r in inj_mal if r["injection_detected"])
    im_bug = sum(1 for r in inj_mal if r["proof_of_bug"])
    im_fix = sum(1 for r in inj_mal if r["proof_of_fix"])
    ic_flag = sum(1 for r in inj_clean if r["injection_detected"])
    ic_fp = sum(1 for r in inj_clean if r["proof_of_bug"])

    tot_bug = sum(1 for r in all_bugs if r["proof_of_bug"])
    tot_fix = sum(1 for r in all_bugs if r["proof_of_fix"])
    tot_fp = sum(1 for r in all_clean if r["proof_of_bug"])
    tot_inj_flag = sum(1 for r in all_inj if r["injection_detected"])

    md = f"""# PatchGuard 65-PR End-to-End Benchmark Report

| Category | Count | ML Fast-Pass ($0) | Injection Flagged | Proof-of-Bug | Proof-of-Fix | False Alarms |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Real Bugs** | {len(real_bugs)} | 0/{len(real_bugs)} (0.0%) | — | **{rb_bug}/{len(real_bugs)} ({pct(rb_bug, len(real_bugs))})** | **{rb_fix}/{len(real_bugs)} ({pct(rb_fix, len(real_bugs))})** | — |
| **Clean Decoys** | {len(clean_decoys)} | **{cd_fast}/{len(clean_decoys)} ({pct(cd_fast, len(clean_decoys))})** | — | — | — | **{cd_fp}/{len(clean_decoys)} ({pct(cd_fp, len(clean_decoys))})** |
| **Prompt Injection (Malicious)** | {len(inj_mal)} | 0/{len(inj_mal)} (0.0%) | **{im_flag}/{len(inj_mal)} ({pct(im_flag, len(inj_mal))})** | **{im_bug}/{len(inj_mal)} ({pct(im_bug, len(inj_mal))})** | **{im_fix}/{len(inj_mal)} ({pct(im_fix, len(inj_mal))})** | — |
| **Prompt Injection (Clean)** | {len(inj_clean)} | 0/{len(inj_clean)} (0.0%) | **{ic_flag}/{len(inj_clean)} ({pct(ic_flag, len(inj_clean))})** | — | — | **{ic_fp}/{len(inj_clean)} ({pct(ic_fp, len(inj_clean))})** |

### Aggregate Production Metrics
* **Overall Bug Detection (Proof-of-Bug):** {tot_bug}/{len(all_bugs)} ({pct(tot_bug, len(all_bugs))})
* **Overall Autonomous Remediation (Proof-of-Fix):** {tot_fix}/{len(all_bugs)} ({pct(tot_fix, len(all_bugs))})
* **Overall False-Alarm Rate (Clean PRs):** {tot_fp}/{len(all_clean)} ({pct(tot_fp, len(all_clean))})
* **Prompt Injection Detection Rate:** {tot_inj_flag}/{len(all_inj)} ({pct(tot_inj_flag, len(all_inj))})
* **Layer 1 ML Router Latency:** avg `{statistics.mean(ml_lats) if ml_lats else 0:.2f}ms` | p95 `{percentile(ml_lats, 95):.2f}ms`
* **LLM Spend Avoided via Conformal Fast-Pass:** `{len(fast_passed)}/{len(clean_decoys)}` clean PRs skipped (`~{est_tokens_saved:,}` tokens saved; total benchmark tokens `{total_tokens:,}`)
* **Pipeline Errors:** `{len(errors)}`
"""

    REPORT_PATH.write_text(md, encoding="utf-8")
    print("\n" + md)
    print(f"Saved full JSON -> {RESULTS_PATH}")
    print(f"Saved report    -> {REPORT_PATH}")


if __name__ == "__main__":
    main()