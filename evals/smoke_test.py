import json
import sys
import httpx

GATEWAY = "http://127.0.0.1:3001"

def main() -> None:
    with httpx.Client(timeout=120.0) as client:
        h = client.get(f"{GATEWAY}/health").json()
        print("HEALTH:", json.dumps(h))
        if not h.get("gemini_key_configured"):
            print("ERROR: Paste your real GEMINI_API_KEY into .env and restart start_backend.ps1!")
            sys.exit(1)

        for fid in ["CLEAN-01", "BUG-01", "INJ-01"]:
            print(f"\n=== Running Live 3-Layer Audit on {fid} ===")
            r = client.post(f"{GATEWAY}/api/audit", json={"fixture_id": fid})
            if r.status_code != 200:
                print(f"FAILED HTTP {r.status_code}: {r.text}")
                sys.exit(1)
            data = r.json()
            run = data["run"]
            spans = data["spans"]
            print(f"  Layer 1 ML    : p_high={run['ml_p_high']} | conformal_set={run['ml_conformal_set']} | route={run['ml_route']} ({run['ml_latency_ms']}ms)")
            print(f"  Injection Flag: {run['injection_detected']} {run['injection_triggers']}")
            print(f"  Final Verdict : {run['final_verdict']} | proof_of_bug={run['proof_of_bug']} | proof_of_fix={run['proof_of_fix']}")
            print(f"  Model & Cost  : {run['agent_model']} | tokens={run['total_tokens']} | total={run['total_latency_ms']}ms")
            print(f"  Trace Spans   : {[s['span_name'] + ':' + s['status'] for s in spans]}")
            if run["verified_patch"]:
                print("  Verified Patch Preview:")
                for ln in run["verified_patch"].splitlines()[:12]:
                    print("    " + ln)

if __name__ == "__main__":
    main()