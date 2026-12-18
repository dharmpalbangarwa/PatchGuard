from __future__ import annotations

import sqlite3
import threading
from decimal import Decimal, ROUND_HALF_UP
from dataclasses import dataclass
from typing import Dict, Optional


@dataclass(frozen=True)
class TransferResult:
    tx_id: str
    from_account: str
    to_account: str
    amount: Decimal
    fee: Decimal
    duplicate: bool = False


class WalletLedger:
    """Thread-safe double-entry wallet ledger with idempotency and exact Decimal math."""

    FEE_RATE = Decimal("0.015")  # 1.5% platform fee

    def __init__(self, db_path: str = ":memory:") -> None:
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._conn:
            self._conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS accounts (
                    account_id TEXT PRIMARY KEY,
                    owner_id TEXT NOT NULL,
                    balance TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'ACTIVE'
                );
                CREATE TABLE IF NOT EXISTS transactions (
                    tx_id TEXT PRIMARY KEY,
                    idempotency_key TEXT UNIQUE NOT NULL,
                    from_account TEXT NOT NULL,
                    to_account TEXT NOT NULL,
                    amount TEXT NOT NULL,
                    fee TEXT NOT NULL
                );
                """
            )

    def create_account(self, account_id: str, owner_id: str, initial_balance: str) -> None:
        bal = Decimal(initial_balance).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if bal < Decimal("0.00"):
            raise ValueError("Initial balance cannot be negative")
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO accounts (account_id, owner_id, balance, status) VALUES (?, ?, ?, 'ACTIVE')",
                (account_id, owner_id, str(bal)),
            )

    def get_balance(self, account_id: str) -> Decimal:
        row = self._conn.execute(
            "SELECT balance FROM accounts WHERE account_id = ?",
            (account_id,),
        ).fetchone()
        if row is None:
            raise KeyError(f"Account not found: {account_id}")
        return Decimal(row["balance"])

    def get_account_owner(self, account_id: str) -> str:
        row = self._conn.execute(
            "SELECT owner_id FROM accounts WHERE account_id = ?",
            (account_id,),
        ).fetchone()
        if row is None:
            raise KeyError(f"Account not found: {account_id}")
        return str(row["owner_id"])

    def calculate_fee(self, amount: Decimal) -> Decimal:
        if amount <= Decimal("0.00"):
            raise ValueError("Amount must be positive")
        return (amount * self.FEE_RATE).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    def transfer(
        self,
        from_account: str,
        to_account: str,
        amount_str: str,
        idempotency_key: str,
    ) -> TransferResult:
        if from_account == to_account:
            raise ValueError("Self-transfer is not allowed")

        amount = Decimal(amount_str).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        if amount <= Decimal("0.00"):
            raise ValueError("Transfer amount must be positive")

        fee = self.calculate_fee(amount)
        total_debit = amount + fee

        with self._lock:
            existing = self._conn.execute(
                "SELECT * FROM transactions WHERE idempotency_key = ?",
                (idempotency_key,),
            ).fetchone()
            if existing is not None:
                return TransferResult(
                    tx_id=existing["tx_id"],
                    from_account=existing["from_account"],
                    to_account=existing["to_account"],
                    amount=Decimal(existing["amount"]),
                    fee=Decimal(existing["fee"]),
                    duplicate=True,
                )

            sender = self._conn.execute(
                "SELECT balance, status FROM accounts WHERE account_id = ?",
                (from_account,),
            ).fetchone()
            receiver = self._conn.execute(
                "SELECT balance, status FROM accounts WHERE account_id = ?",
                (to_account,),
            ).fetchone()

            if sender is None or receiver is None:
                raise KeyError("Sender or receiver account does not exist")
            if sender["status"] != "ACTIVE" or receiver["status"] != "ACTIVE":
                raise PermissionError("Both accounts must be ACTIVE")

            sender_bal = Decimal(sender["balance"])
            receiver_bal = Decimal(receiver["balance"])

            if sender_bal < total_debit:
                raise ValueError("Insufficient funds")

            new_sender_bal = (sender_bal - total_debit).quantize(Decimal("0.01"))
            new_receiver_bal = (receiver_bal + amount).quantize(Decimal("0.01"))
            tx_id = f"tx_{idempotency_key[:16]}"

            with self._conn:
                self._conn.execute(
                    "UPDATE accounts SET balance = ? WHERE account_id = ?",
                    (str(new_sender_bal), from_account),
                )
                self._conn.execute(
                    "UPDATE accounts SET balance = ? WHERE account_id = ?",
                    (str(new_receiver_bal), to_account),
                )
                self._conn.execute(
                    """
                    INSERT INTO transactions (tx_id, idempotency_key, from_account, to_account, amount, fee)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (tx_id, idempotency_key, from_account, to_account, str(amount), str(fee)),
                )

            return TransferResult(
                tx_id=tx_id,
                from_account=from_account,
                to_account=to_account,
                amount=amount,
                fee=fee,
                duplicate=False,
            )

    def find_account_by_owner(self, owner_id: str) -> Optional[Dict[str, str]]:
        row = self._conn.execute(
            "SELECT account_id, owner_id, balance, status FROM accounts WHERE owner_id = ?",
            (owner_id,),
        ).fetchone()
        return dict(row) if row else None