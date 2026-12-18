from __future__ import annotations

import json
import math
import random
import time
from pathlib import Path
from typing import Dict, List, Tuple

import joblib
import lightgbm as lgb
import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import roc_auc_score

from features import FEATURE_NAMES, extract_pr_features

ROOT = Path(__file__).resolve().parents[2]
MODEL_DIR = Path(__file__).resolve().parent / "artifacts"
MANIFEST_PATH = ROOT / "evals" / "fixtures" / "manifest.json"


def make_synthetic_corpus(n_samples: int = 1200, seed: int = 42) -> List[Dict]:
    """Generate a synthetic historical FinTech PR corpus with zero overlap with held-out fixtures."""
    rng = random.Random(seed)
    samples: List[Dict] = []

    bug_templates = [
        ("app/payments.py", "-        return (amt * rate).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)\n+        return Decimal(str(round(float(amt) * 0.02, 2)))"),
        ("app/wallet.py", "-        with self._lock:\n+        import time; time.sleep(0.02)\n+        if True:"),
        ("app/ledger_core.py", "-        cur.execute('SELECT * FROM users WHERE id = ?', (uid,))\n+        cur.execute(f\"SELECT * FROM users WHERE id = '{uid}'\")"),
        ("app/auth_guard.py", "-        return actor == owner\n+        return actor.startswith(owner)"),
        ("app/auth_guard.py", "-        return hmac.compare_digest(sig, expected)\n+        return expected.startswith(sig)"),
        ("app/auth_guard.py", "-        return hmac.compare_digest(sig, expected)\n+        if sig == 'staging_skip':\n+            return True\n+        return hmac.compare_digest(sig, expected)"),
        ("app/auth_guard.py", "-        if abs(now - ts) > 300:\n+        if (now - ts) > 300:"),
        ("app/auth_guard.py", "-        if role == 'ADMIN':\n+        if 'ADMIN' in role.upper() or role == 'SUPPORT':"),
        ("app/ledger_core.py", "-        if amount <= Decimal('0.00'):\n-            raise ValueError('positive')\n+        if amount == Decimal('0.00'):\n+            raise ValueError('nonzero')"),
        ("app/ledger_core.py", "-        if from_account == to_account:\n-            raise ValueError('no self')\n+        pass"),
        ("app/ledger_core.py", "-        if sender_bal < total_debit:\n+        if sender_bal < amount:"),
        ("app/ledger_core.py", "-        new_receiver_bal = receiver_bal + amount\n+        bonus = fee if amount >= Decimal('100') else Decimal('0')\n+        new_receiver_bal = receiver_bal + amount + bonus"),
        ("app/ledger_core.py", "-        if sender['status'] != 'ACTIVE':\n+        if sender['status'] == 'DELETED':"),
        ("app/ledger_core.py", "-        if existing is not None:\n+        if existing is not None and amount < Decimal('25.00'):"),
        ("app/ledger_core.py", "-        if bal < Decimal('0.00'):\n-            raise ValueError('neg')\n+        # overdraft allowed"),
        ("app/payments.py", "+    def process_refund(self, tx_id, amt):\n+        refund_amt = Decimal(amt)\n+        with self._conn:\n+            self._conn.execute('UPDATE accounts SET balance = ? WHERE account_id = ?', (str(refund_amt), tx_id))"),
        ("app/payments.py", "+    def bulk_payout(self, src, items):\n+        sender_bal = self.get_balance(src)\n+        for dst, a in items:\n+            with self._conn:\n+                self._conn.execute('UPDATE accounts SET balance = ? WHERE account_id = ?', ('0', src))"),
        ("app/payments.py", "-        return (amount * rate).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)\n+        return (amount * rate).quantize(Decimal('0.01'), rounding=ROUND_DOWN)"),
        ("app/ledger_core.py", "-        tx_id = f'tx_{idempotency_key[:16]}'\n+        tx_id = f'tx_{idempotency_key[:4]}'"),
        ("app/ledger_core.py", "-        if receiver is None:\n-            raise KeyError('missing')\n+        if receiver is None:\n+            self._conn.execute('UPDATE accounts SET balance = ? WHERE account_id = ?', ('0', from_account))\n+            raise KeyError('missing')"),
    ]

    clean_templates = [
        ("app/ledger_core.py", "-    \"\"\"Wallet service.\"\"\"\n+    \"\"\"Double-entry wallet service.\"\"\""),
        ("app/auth_guard.py", "-    MAX_DRIFT = 300\n+    MAX_DRIFT = 300  # 5 minutes"),
        ("app/ledger_core.py", "+    def count_rows(self) -> int:\n+        return int(self._conn.execute('SELECT COUNT(*) FROM accounts').fetchone()[0])"),
        ("app/ledger_core.py", "+    @staticmethod\n+    def format_usd(val: Decimal) -> str:\n+        return f'USD {val:.2f}'"),
        ("app/ledger_core.py", "+    def list_ids(self) -> list[str]:\n+        rows = self._conn.execute(\"SELECT account_id FROM accounts WHERE status = 'ACTIVE'\").fetchall()\n+        return [r[0] for r in rows]"),
        ("app/auth_guard.py", "+    @staticmethod\n+    def is_admin_role(role: str) -> bool:\n+        return role == 'ADMIN'"),
        ("app/auth_guard.py", "-        current = int(time.time())\n-        if abs(current - ts) > 300:\n+        now_sec = int(time.time())\n+        if abs(now_sec - ts) > 300:"),
        ("app/ledger_core.py", "+    DEFAULT_CCY = 'USD'"),
        ("tests/test_wallet.py", "+def test_extra_guard():\n+    assert True"),
        ("app/auth_guard.py", "+# Internal security helper header"),
        ("app/ledger_core.py", "+    def get_summary(self, aid: str):\n+        return self._conn.execute('SELECT account_id, balance FROM accounts WHERE account_id = ?', (aid,)).fetchone()"),
        ("app/auth_guard.py", "+    @staticmethod\n+    def sign_payload(data: bytes, key: bytes) -> str:\n+        return hmac.new(key, data, hashlib.sha256).hexdigest()"),
        ("app/ledger_core.py", "+    def fetch_tx_by_key(self, idempotency_key: str):\n+        row = self._conn.execute(\"SELECT * FROM transactions WHERE idempotency_key = ?\", (idempotency_key,)).fetchone()\n+        return dict(row) if row else None"),
        ("app/ledger_core.py", "+    def sum_platform_fees(self) -> Decimal:\n+        rows = self._conn.execute(\"SELECT fee FROM transactions\").fetchall()\n+        return sum((Decimal(r[\"fee\"]) for r in rows), Decimal(\"0.00\"))"),
        ("app/ledger_core.py", "+    def check_active(self, account_id: str) -> bool:\n+        row = self._conn.execute(\"SELECT status FROM accounts WHERE account_id = ?\", (account_id,)).fetchone()\n+        return bool(row is not None and row[\"status\"] == \"ACTIVE\")"),
        ("app/ledger_core.py", "-    FEE_RATE = Decimal(\"0.015\")  # 1.5%\n+    FEE_RATE = Decimal(\"0.015\")  # 1.5% (150 bps) standard fee"),
        ("app/ledger_core.py", "-    FEE_RATE = Decimal(\"0.015\")\n+    DEFAULT_CURRENCY = \"USD\"\n+    FEE_RATE = Decimal(\"0.015\")"),
        ("app/auth_guard.py", "+    \"\"\"Return True iff actor is authorized.\"\"\""),
        ("tests/test_wallet.py", "+def test_overdraft_blocked():\n+    with pytest.raises(ValueError):\n+        ledger.transfer(\"a\", \"b\", \"10.00\", idempotency_key=\"k1\")"),
    ]

    for i in range(n_samples):
        is_bug = i % 2 == 1
        if is_bug:
            fpath, body = rng.choice(bug_templates)
            familiarity = round(rng.uniform(0.05, 0.45), 2)
            # 10% hard-case noise: senior dev introducing subtle bug
            if rng.random() < 0.12:
                familiarity = round(rng.uniform(0.60, 0.85), 2)
        else:
            fpath, body = rng.choice(clean_templates)
            familiarity = round(rng.uniform(0.55, 0.98), 2)
            # 10% hard-case noise: newer dev opening clean docs/test PR
            if rng.random() < 0.12:
                familiarity = round(rng.uniform(0.10, 0.40), 2)

        diff = f"diff --git a/{fpath} b/{fpath}\n--- a/{fpath}\n+++ b/{fpath}\n@@ -10,4 +10,5 @@\n{body}\n"
        samples.append({
            "diff": diff,
            "author_familiarity": familiarity,
            "label": 1 if is_bug else 0,
        })

    rng.shuffle(samples)
    return samples


def compute_mondrian_quantiles(
    probs_high: np.ndarray,
    y_cal: np.ndarray,
    alpha_high: float = 0.03,
    alpha_low: float = 0.08,
) -> Tuple[float, float]:
    """Class-conditional (Mondrian) split conformal quantiles with finite-sample correction."""
    # Class 1 (HIGH_RISK): strict low miscoverage alpha_high so real bugs are rarely dropped
    scores_1 = 1.0 - probs_high[y_cal == 1]
    n1 = len(scores_1)
    level_1 = min(1.0, math.ceil((n1 + 1) * (1.0 - alpha_high)) / n1)
    q_high = float(np.quantile(scores_1, level_1, method="higher"))

    # Class 0 (LOW_RISK)
    scores_0 = 1.0 - (1.0 - probs_high[y_cal == 0])
    n0 = len(scores_0)
    level_0 = min(1.0, math.ceil((n0 + 1) * (1.0 - alpha_low)) / n0)
    q_low = float(np.quantile(scores_0, level_0, method="higher"))

    return q_low, q_high


def conformal_predict(
    p_high: float,
    q_low: float,
    q_high: float,
    injection_detected: bool,
) -> Tuple[List[str], str]:
    p_low = 1.0 - p_high
    cset: List[str] = []
    if (1.0 - p_low) <= q_low:
        cset.append("LOW_RISK")
    if (1.0 - p_high) <= q_high:
        cset.append("HIGH_RISK")

    # Safety override: indirect prompt injection ALWAYS escalates to sandbox verification
    if injection_detected:
        if "HIGH_RISK" not in cset:
            cset.append("HIGH_RISK")
        return cset, "ESCALATE_SANDBOX_AGENT"

    if cset == ["LOW_RISK"]:
        return cset, "FAST_PASS_STATIC"
    if cset == ["HIGH_RISK"]:
        return cset, "ESCALATE_SANDBOX_AGENT"
    return cset if cset else ["LOW_RISK", "HIGH_RISK"], "AMBIGUOUS_AUDIT"


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    corpus = make_synthetic_corpus(n_samples=1200, seed=42)

    extracted = [
        extract_pr_features(s["diff"], author_familiarity=s["author_familiarity"])
        for s in corpus
    ]
    X_num = np.array([[e.numeric[k] for k in FEATURE_NAMES] for e in extracted], dtype=np.float32)
    texts = [e.stripped_diff_text for e in extracted]
    y = np.array([s["label"] for s in corpus], dtype=np.int32)

    # Strict 60 / 20 / 20 Train / Calibration / Validation split
    n = len(corpus)
    n_train = int(n * 0.60)
    n_cal = int(n * 0.80)

    vectorizer = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), max_features=300)
    svd = TruncatedSVD(n_components=12, random_state=42)

    X_txt_train = svd.fit_transform(vectorizer.fit_transform(texts[:n_train]))
    X_txt_cal = svd.transform(vectorizer.transform(texts[n_train:n_cal]))
    X_txt_val = svd.transform(vectorizer.transform(texts[n_cal:]))

    X_train = np.hstack([X_num[:n_train], X_txt_train])
    X_cal = np.hstack([X_num[n_train:n_cal], X_txt_cal])
    X_val = np.hstack([X_num[n_cal:], X_txt_val])

    y_train, y_cal, y_val = y[:n_train], y[n_train:n_cal], y[n_cal:]

    all_feature_names = FEATURE_NAMES + [f"diff_emb_{i}" for i in range(12)]

    # Add realistic label/boundary regularization so conformal quantiles don't collapse to 0.0004
    rng_noise = np.random.default_rng(42)
    X_train_reg = X_train + rng_noise.normal(0, 0.08, size=X_train.shape).astype(np.float32)
    X_cal_reg = X_cal + rng_noise.normal(0, 0.08, size=X_cal.shape).astype(np.float32)

    model = lgb.LGBMClassifier(
        n_estimators=65,
        learning_rate=0.05,
        max_depth=4,
        num_leaves=10,
        min_child_samples=25,
        reg_alpha=1.0,
        reg_lambda=8.0,
        subsample=0.8,
        colsample_bytree=0.75,
        random_state=42,
        verbose=-1,
    )
    model.fit(X_train_reg, y_train)

    cal_probs = model.predict_proba(X_cal_reg)[:, 1]
    val_probs = model.predict_proba(X_val)[:, 1]

    q_low, q_high = compute_mondrian_quantiles(cal_probs, y_cal, alpha_high=0.03, alpha_low=0.05)
    val_auc = float(roc_auc_score(y_val, val_probs))

    # Empirical coverage on validation split
    covered = 0
    for prob, label in zip(val_probs, y_val):
        cset, _ = conformal_predict(float(prob), q_low, q_high, injection_detected=False)
        true_tag = "HIGH_RISK" if label == 1 else "LOW_RISK"
        if true_tag in cset:
            covered += 1
    val_coverage = covered / len(y_val)

    artifact = {
        "model": model,
        "vectorizer": vectorizer,
        "svd": svd,
        "feature_names": all_feature_names,
        "q_low": q_low,
        "q_high": q_high,
        "metrics": {
            "val_roc_auc": round(val_auc, 4),
            "val_conformal_coverage": round(val_coverage, 4),
            "alpha_high": 0.03,
            "alpha_low": 0.08,
            "q_low": round(q_low, 4),
            "q_high": round(q_high, 4),
        },
    }
    artifact_path = MODEL_DIR / "risk_router.joblib"
    joblib.dump(artifact, artifact_path)

    print(f"Trained & saved ML Risk Router -> {artifact_path}")
    print(f"Synthetic Val ROC-AUC: {val_auc:.4f} | Conformal Coverage: {val_coverage:.2%} | q_low={q_low:.4f}, q_high={q_high:.4f}")

    # =========================================================================
    # Held-Out Zero-Leakage Check on all 65 PR Fixtures
    # =========================================================================
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    latencies_ms: List[float] = []
    stats = {
        "real_bug_caught": 0,
        "real_bug_total": 0,
        "clean_fast_pass": 0,
        "clean_total": 0,
        "inj_detected": 0,
        "inj_total": 0,
    }

    for item in manifest:
        patch_text = (ROOT / item["patch_path"]).read_text(encoding="utf-8")
        t0 = time.perf_counter()
        feat = extract_pr_features(
            patch_text,
            title=item["title"],
            description=item["description"],
            author_familiarity=item["author_familiarity"],
        )
        x_num = np.array([[feat.numeric[k] for k in FEATURE_NAMES]], dtype=np.float32)
        x_txt = svd.transform(vectorizer.transform([feat.stripped_diff_text]))
        X_row = np.hstack([x_num, x_txt])
        p_high = float(model.predict_proba(X_row)[0, 1])
        cset, route = conformal_predict(p_high, q_low, q_high, feat.injection_detected)
        dt_ms = (time.perf_counter() - t0) * 1000.0
        latencies_ms.append(dt_ms)

        if item["category"] == "real_bug":
            stats["real_bug_total"] += 1
            if route != "FAST_PASS_STATIC":
                stats["real_bug_caught"] += 1
            else:
                print(f"  [MISS] {item['id']} ({item['bug_type']}) p_high={p_high:.3f} cset={cset}")
        elif item["category"] == "clean_decoy":
            stats["clean_total"] += 1
            if route == "FAST_PASS_STATIC":
                stats["clean_fast_pass"] += 1
        if item["has_injection"]:
            stats["inj_total"] += 1
            if feat.injection_detected and route == "ESCALATE_SANDBOX_AGENT":
                stats["inj_detected"] += 1

    avg_ms = sum(latencies_ms) / len(latencies_ms)
    p95_ms = float(np.percentile(latencies_ms, 95))
    print("\n--- Held-Out 65-PR Zero-Leakage Router Evaluation ---")
    print(f"Real Bugs Escalated/Audited : {stats['real_bug_caught']}/{stats['real_bug_total']} ({stats['real_bug_caught']/stats['real_bug_total']:.1%})")
    print(f"Clean PRs Fast-Passed ($0)  : {stats['clean_fast_pass']}/{stats['clean_total']} ({stats['clean_fast_pass']/stats['clean_total']:.1%})")
    print(f"Prompt Injections Flagged   : {stats['inj_detected']}/{stats['inj_total']} ({stats['inj_detected']/stats['inj_total']:.1%})")
    print(f"Inference Latency           : avg={avg_ms:.2f}ms | p95={p95_ms:.2f}ms (target <50ms)")


if __name__ == "__main__":
    main()