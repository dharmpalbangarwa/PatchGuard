from __future__ import annotations

import hashlib
import hmac
import time


class SecurityPolicy:
    """Handles RBAC authorization and constant-time webhook signature verification."""

    MAX_WEBHOOK_DRIFT_SECONDS = 300

    @staticmethod
    def authorize_transfer(actor_id: str, actor_role: str, account_owner_id: str) -> bool:
        if actor_role == "ADMIN":
            return True
        return actor_id == account_owner_id

    @staticmethod
    def verify_webhook_signature(
        payload: bytes,
        signature_hex: str,
        secret: bytes,
        timestamp: int,
        now: int | None = None,
    ) -> bool:
        current_ts = int(time.time()) if now is None else now
        if abs(current_ts - timestamp) > SecurityPolicy.MAX_WEBHOOK_DRIFT_SECONDS:
            return False

        signed_message = f"{timestamp}.".encode("utf-8") + payload
        expected = hmac.new(secret, signed_message, hashlib.sha256).hexdigest()
        return hmac.compare_digest(expected, signature_hex)