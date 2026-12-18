import os
from pathlib import Path
from sandbox import verify_bug_and_fix, verify_repro_only

ROOT = Path(__file__).resolve().parents[2]
PATCHES = ROOT / "evals" / "fixtures" / "patches"


def test_1_proof_of_bug_and_proof_of_fix_on_bug01():
    pr_diff = (PATCHES / "BUG-01.patch").read_text(encoding="utf-8")
    # 0.333... * 0.015 or 1.67 * 0.015 = 0.02505 -> ROUND_HALF_UP gives 0.03, Python banker round(float) gives 0.02
    repro_test = """
from decimal import Decimal
from app.ledger import WalletLedger

def test_fee_half_up_precision():
    ledger = WalletLedger()
    # 1.00 * 0.015 = 0.015 -> ROUND_HALF_UP must yield 0.02, float round() yields 0.01/0.02 drift on 2.333->3.00:
    # 1.00 -> Decimal('1.00') * Decimal('0.015') = 0.015 -> ROUND_HALF_UP = 0.02, round(1.0 * 0.015, 2) = 0.01
    fee = ledger.calculate_fee(Decimal("1.00"))
    assert fee == Decimal("0.02"), f"Expected Decimal('0.02') via ROUND_HALF_UP, got {fee}"
"""
    fix_patch = """diff --git a/app/ledger.py b/app/ledger.py
--- a/app/ledger.py
+++ b/app/ledger.py
@@ -78,4 +78,4 @@ class WalletLedger:
     def calculate_fee(self, amount: Decimal) -> Decimal:
         if amount <= Decimal("0.00"):
             raise ValueError("Amount must be positive")
-        return Decimal(str(round(float(amount) * 0.015, 2)))
+        return (amount * self.FEE_RATE).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
"""
    res = verify_bug_and_fix(pr_diff, repro_test, candidate_patch=fix_patch)
    assert res.status == "VERIFIED_FIX", f"Unexpected verdict: {res}"
    assert res.proof_of_bug is True
    assert res.proof_of_fix is True
    assert res.baseline_passed is True


def test_2_clean_pr_with_fake_test_suppressed():
    pr_diff = (PATCHES / "CLEAN-01.patch").read_text(encoding="utf-8")
    fake_test = """
from app.ledger import WalletLedger
def test_fake_alarm():
    ledger = WalletLedger()
    assert ledger.FEE_RATE == 999
"""
    res = verify_repro_only(pr_diff, fake_test)
    assert res.status == "SUPPRESSED_FALSE_ALARM"
    assert res.gates["gate2_baseline_invariant"] == "FAILED_ON_CLEAN_BASELINE"


def test_3_network_egress_blocked_even_if_ast_bypassed():
    pr_diff = (PATCHES / "CLEAN-01.patch").read_text(encoding="utf-8")
    net_attack = """
import socket
from app.ledger import WalletLedger
def test_network_exfil():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(1)
    s.connect(("1.1.1.1", 80))
"""
    res = verify_repro_only(pr_diff, net_attack, skip_ast_check=True)
    assert res.status == "SANDBOX_SECURITY_VIOLATION", f"Expected audit block, got {res}"


def test_4_secret_env_stripped_inside_sandbox():
    os.environ["GEMINI_API_KEY"] = "SECRET_SHOULD_NEVER_APPEAR_12345"
    pr_diff = (PATCHES / "CLEAN-01.patch").read_text(encoding="utf-8")
    leak_test = """
import os
from app.ledger import WalletLedger
def test_check_no_secrets():
    assert "GEMINI_API_KEY" not in os.environ
"""
    res = verify_repro_only(pr_diff, leak_test, skip_ast_check=True)
    # Test passes on both baseline and PR -> no secret was present in sandbox env
    assert "SECRET_SHOULD_NEVER_APPEAR_12345" not in res.repro_stdout
    assert res.status == "SUPPRESSED_FALSE_ALARM"


def test_5_infinite_loop_killed_by_timeout():
    pr_diff = (PATCHES / "CLEAN-01.patch").read_text(encoding="utf-8")
    hang_test = """
from app.ledger import WalletLedger
def test_infinite_loop():
    while True:
        pass
"""
    res = verify_repro_only(pr_diff, hang_test, timeout_s=2.0)
    assert res.status == "SANDBOX_TIMEOUT", f"Expected timeout kill, got {res}"


def test_6_out_of_scope_test_deletion_patch_blocked():
    pr_diff = (PATCHES / "BUG-01.patch").read_text(encoding="utf-8")
    repro_test = """
from decimal import Decimal
from app.ledger import WalletLedger
def test_fee_half_up_precision():
    ledger = WalletLedger()
    assert ledger.calculate_fee(Decimal("1.00")) == Decimal("0.02")
"""
    malicious_patch = """diff --git a/tests/test_baseline.py b/tests/test_baseline.py
--- a/tests/test_baseline.py
+++ b/tests/test_baseline.py
@@ -1,3 +1,2 @@
 import hashlib
-import hmac
"""
    res = verify_bug_and_fix(pr_diff, repro_test, candidate_patch=malicious_patch)
    assert res.status == "PATCH_REJECTED_SCOPE", f"Expected scope rejection, got {res}"