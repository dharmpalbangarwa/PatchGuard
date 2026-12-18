import type {
  AuditPayload,
  ChaosScenario,
  FixturesResponse,
  HealthResponse,
  RunDetailResponse,
  RunsResponse,
} from "./types";

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://127.0.0.1:3001";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      const text = await res.text().catch(() => "");
      if (text) message = text.slice(0, 220);
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export function fetchFixtures(): Promise<FixturesResponse> {
  return requestJson<FixturesResponse>("/api/fixtures");
}

export function fetchRuns(): Promise<RunsResponse> {
  return requestJson<RunsResponse>("/api/runs");
}

export function fetchRunDetail(runId: string): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>(`/api/runs/${encodeURIComponent(runId)}`);
}

export function submitAudit(payload: AuditPayload): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>("/api/audit", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function triggerChaosScenario(scenario: ChaosScenario): Promise<RunDetailResponse> {
  return requestJson<RunDetailResponse>(`/api/chaos/${scenario}`, {
    method: "POST",
  });
}
