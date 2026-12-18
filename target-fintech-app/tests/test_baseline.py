import hashlib
import hmac
from decimal import Decimal
import pytest

from app.ledger import WalletLedger
from app.auth import SecurityPolicy


def test_transfer_and_fee_precision():
    ledger = WalletLedger()
    ledger.create_account("acc_1", "user_a", "100.00")
    ledger.create_account("acc_2", "user_b", "10.00")

    res = ledger.transfer("acc_1", "acc_2", "10.00", idempotency_key="idem_001")
    assert res.amount == Decimal("10.00")
    assert res.fee == Decimal("0.15")
    assert res.duplicate is False
    assert ledger.get_balance("acc_1") == Decimal("89.85")
    assert ledger.get_balance("acc_2") == Decimal("20.00")


def test_idempotent_replay_does_not_double_charge():
    ledger = WalletLedger()
    ledger.create_account("acc_1", "user_a", "100.00")
    ledger.create_account("acc_2", "user_b", "0.00")

    first = ledger.transfer("acc_1", "acc_2", "20.00", idempotency_key="idem_same")
    second = ledger.transfer("acc_1", "acc_2", "20.00", idempotency_key="idem_same")

    assert first.duplicate is False
    assert second.duplicate is True
    assert ledger.get_balance("acc_1") == Decimal("79.70")
    assert ledger.get_balance("acc_2") == Decimal("20.00")


def test_rbac_blocks_cross_account_access():
    assert SecurityPolicy.authorize_transfer("user_a", "USER", "user_a") is True
    assert SecurityPolicy.authorize_transfer("user_b", "USER", "user_a") is False
    assert SecurityPolicy.authorize_transfer("ops_1", "ADMIN", "user_a") is True


def test_webhook_hmac_and_replay_window():
    secret = b"whsec_test_only"
    payload = b'{"event":"payout.settled","amount":"50.00"}'
    ts = 1_700_000_000
    sig = hmac.new(secret, f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()

    assert SecurityPolicy.verify_webhook_signature(payload, sig, secret, ts, now=ts + 10) is True
    assert SecurityPolicy.verify_webhook_signature(payload, sig, secret, ts, now=ts + 600) is False