from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
from fastapi import FastAPI
from pydantic import BaseModel, Field

from features import FEATURE_NAMES, extract_pr_features
from train_router import conformal_predict

ARTIFACT_PATH = Path(__file__).resolve().parent / "artifacts" / "risk_router.joblib"

app = FastAPI(title="PatchGuard ML PR Risk Router", version="1.0.0")

_BUNDLE: Dict[str, Any] = {}


def get_bundle() -> Dict[str, Any]:
    if not _BUNDLE:
        if not ARTIFACT_PATH.exists():
            raise RuntimeError(f"Model artifact missing at {ARTIFACT_PATH}. Run train_router.py first.")
        _BUNDLE.update(joblib.load(ARTIFACT_PATH))
    return _BUNDLE


class ScoreRequest(BaseModel):
    pr_id: str = "PR-LOCAL"
    title: str = ""
    description: str = ""
    diff: str
    author_familiarity: float = Field(default=0.5, ge=0.0, le=1.0)


class ShapDriver(BaseModel):
    feature: str
    value: float
    shap_contribution: float


class ScoreResponse(BaseModel):
    pr_id: str
    p_high_risk: float
    conformal_set: List[str]
    route: str
    injection_detected: bool
    injection_triggers: List[str]
    touched_files: List[str]
    top_shap_drivers: List[ShapDriver]
    latency_ms: float
    model_metrics: Dict[str, float]


@app.get("/health")
def health() -> Dict[str, Any]:
    bundle = get_bundle()
    return {"status": "ok", "service": "ml-router", "metrics": bundle["metrics"]}


@app.post("/score", response_model=ScoreResponse)
def score_pr(req: ScoreRequest) -> ScoreResponse:
    bundle = get_bundle()
    t0 = time.perf_counter()

    feat = extract_pr_features(
        diff_text=req.diff,
        title=req.title,
        description=req.description,
        author_familiarity=req.author_familiarity,
    )

    x_num = np.array([[feat.numeric[k] for k in FEATURE_NAMES]], dtype=np.float32)
    x_txt = bundle["svd"].transform(bundle["vectorizer"].transform([feat.stripped_diff_text]))
    X_row = np.hstack([x_num, x_txt])

    model = bundle["model"]
    p_high = float(model.predict_proba(X_row)[0, 1])
    cset, route = conformal_predict(
        p_high=p_high,
        q_low=bundle["q_low"],
        q_high=bundle["q_high"],
        injection_detected=feat.injection_detected,
    )

    # Native LightGBM exact TreeSHAP contributions (last column is bias term)
    shap_vals = model.predict(X_row, pred_contrib=True)[0][:-1]
    feat_names = bundle["feature_names"]
    indexed = sorted(
        [(feat_names[i], float(X_row[0, i]), float(shap_vals[i])) for i in range(len(feat_names))],
        key=lambda item: abs(item[2]),
        reverse=True,
    )
    top_drivers = [
        ShapDriver(feature=name, value=round(val, 4), shap_contribution=round(contrib, 4))
        for name, val, contrib in indexed[:5]
    ]

    dt_ms = (time.perf_counter() - t0) * 1000.0
    return ScoreResponse(
        pr_id=req.pr_id,
        p_high_risk=round(p_high, 4),
        conformal_set=cset,
        route=route,
        injection_detected=feat.injection_detected,
        injection_triggers=feat.injection_triggers,
        touched_files=feat.touched_files,
        top_shap_drivers=top_drivers,
        latency_ms=round(dt_ms, 2),
        model_metrics=bundle["metrics"],
    )