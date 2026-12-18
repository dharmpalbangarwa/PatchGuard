from __future__ import annotations

from dataclasses import asdict
from typing import Any, Dict, Optional

from fastapi import FastAPI
from pydantic import BaseModel

from sandbox import verify_bug_and_fix, verify_repro_only

app = FastAPI(title="PatchGuard Deterministic Sandbox Oracle", version="1.0.0")


class VerifyReproRequest(BaseModel):
    pr_diff: str
    repro_test_code: str
    timeout_s: float = 8.0


class VerifyFixRequest(BaseModel):
    pr_diff: str
    repro_test_code: str
    candidate_patch: Optional[str] = None
    timeout_s: float = 8.0


@app.get("/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "service": "sandbox-oracle", "driver": "native-audit-sandbox"}


@app.post("/verify-repro")
def api_verify_repro(req: VerifyReproRequest) -> Dict[str, Any]:
    return asdict(verify_repro_only(req.pr_diff, req.repro_test_code, timeout_s=req.timeout_s))


@app.post("/verify-fix")
def api_verify_fix(req: VerifyFixRequest) -> Dict[str, Any]:
    return asdict(
        verify_bug_and_fix(
            req.pr_diff,
            req.repro_test_code,
            candidate_patch=req.candidate_patch,
            timeout_s=req.timeout_s,
        )
    )