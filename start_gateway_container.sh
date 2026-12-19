#!/usr/bin/env sh
set -eu

# Launch Layer 3 Zero-Trust Sandbox Proof Oracle on loopback inside the gateway container
uvicorn app:app --app-dir services/sandbox-oracle --host 127.0.0.1 --port 8002 &
ORACLE_PID=$!

cleanup() {
  kill "$ORACLE_PID" 2>/dev/null || true
}
trap cleanup INT TERM EXIT

echo "[startup] Waiting for Sandbox Proof Oracle on http://127.0.0.1:8002/health ..."
i=0
while [ "$i" -lt 30 ]; do
  if python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8002/health', timeout=2)" >/dev/null 2>&1; then
    echo "[startup] Sandbox Proof Oracle is ready."
    break
  fi
  if ! kill -0 "$ORACLE_PID" 2>/dev/null; then
    echo "[startup] Sandbox Proof Oracle exited unexpectedly!" >&2
    exit 1
  fi
  i=$((i + 1))
  sleep 1
done

echo "[startup] Launching PatchGuard TypeScript Gateway on port ${PORT:-3001}..."
exec node services/ts-gateway/dist/server.js
