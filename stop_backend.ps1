$pidFile = Join-Path $PSScriptRoot "logs\pids.json"
if (Test-Path $pidFile) {
    $pids = Get-Content $pidFile | ConvertFrom-Json
    foreach ($p in $pids) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    Write-Host "Stopped PatchGuard backend services."
} else {
    Write-Host "No running PID file found."
}