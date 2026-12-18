$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$py = Join-Path $root ".venv\Scripts\python.exe"
$logs = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null

# Stop any prior PatchGuard background processes first
$pidFile = Join-Path $logs "pids.json"
if (Test-Path $pidFile) {
    $oldPids = Get-Content $pidFile | ConvertFrom-Json
    foreach ($p in $oldPids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
}

$p1 = Start-Process -FilePath $py `
    -ArgumentList "-m","uvicorn","app:app","--host","127.0.0.1","--port","8001" `
    -WorkingDirectory (Join-Path $root "services\ml-router") `
    -RedirectStandardOutput (Join-Path $logs "ml-router.out.log") `
    -RedirectStandardError (Join-Path $logs "ml-router.err.log") `
    -WindowStyle Hidden -PassThru

$p2 = Start-Process -FilePath $py `
    -ArgumentList "-m","uvicorn","app:app","--host","127.0.0.1","--port","8002" `
    -WorkingDirectory (Join-Path $root "services\sandbox-oracle") `
    -RedirectStandardOutput (Join-Path $logs "sandbox-oracle.out.log") `
    -RedirectStandardError (Join-Path $logs "sandbox-oracle.err.log") `
    -WindowStyle Hidden -PassThru

$p3 = Start-Process -FilePath "node" `
    -ArgumentList ".\node_modules\tsx\dist\cli.mjs","src\server.ts" `
    -WorkingDirectory (Join-Path $root "services\ts-gateway") `
    -RedirectStandardOutput (Join-Path $logs "ts-gateway.out.log") `
    -RedirectStandardError (Join-Path $logs "ts-gateway.err.log") `
    -WindowStyle Hidden -PassThru

@($p1.Id, $p2.Id, $p3.Id) | ConvertTo-Json | Set-Content $pidFile

Write-Host "Started PatchGuard backend services (PIDs: $($p1.Id), $($p2.Id), $($p3.Id)). Waiting for health..."
for ($i = 0; $i -lt 15; $i++) { Start-Sleep -Seconds 1; try { $h = Invoke-RestMethod -Uri "http://127.0.0.1:3001/health" -TimeoutSec 2; if ($h.services.ml_router -eq "ok" -and $h.services.sandbox_oracle -eq "ok") { break } } catch {} }

try {
    $health = Invoke-RestMethod -Uri "http://127.0.0.1:3001/health" -TimeoutSec 5
    $health | ConvertTo-Json -Depth 4
} catch {
    Write-Host "Health check failed! Inspect logs\*.err.log" -ForegroundColor Red
    Get-Content (Join-Path $logs "*.err.log") -Tail 20
}