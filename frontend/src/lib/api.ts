import type {
  AuditPayload,
  ChaosScenario,
  FixturesResponse,
  HealthResponse,
  RunDetailResponse,
  RunsResponse,
} from "./types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:3001"
).replace(/\/$/, "");

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs?: number
): Promise<T> {
  const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : init?.signal;
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    signal,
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
    throw new ApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export function fetchHealth(timeoutMs = 10_000): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health", undefined, timeoutMs);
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
