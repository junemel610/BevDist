[CmdletBinding()]
param(
    # Use after you have already pulled the intended commit manually.
    [switch]$SkipPull
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$backendPath = Join-Path $repoRoot 'mobileBackend'
$frontendPath = Join-Path $repoRoot 'mobileFrontend'
$manager = Join-Path $PSScriptRoot 'manage-server.ps1'
$stagingPath = Join-Path $env:LOCALAPPDATA ('BevDist\web-build-' + [Guid]::NewGuid().ToString('N'))
$previousApiUrl = $env:EXPO_PUBLIC_API_URL
$maintenanceStarted = $false

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Command $($Arguments -join ' ') failed (exit $LASTEXITCODE)."
    }
}

Push-Location $repoRoot
try {
    foreach ($command in @('git.exe', 'node.exe', 'npm.cmd', 'npx.cmd')) {
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
            throw "$command is missing. Install Git/Node.js and reopen PowerShell."
        }
    }
    if (-not (Test-Path (Join-Path $backendPath '.env'))) {
        throw 'Run ops\setup-server.ps1 first. This updater requires an existing configured database.'
    }
    $changes = & git.exe status --porcelain --untracked-files=no
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read Git status.' }
    if ($changes) { throw 'Tracked files have local changes. Commit or resolve them before updating.' }
    if (-not $SkipPull) {
        Invoke-Checked -Command 'git.exe' -Arguments @('fetch')
        Invoke-Checked -Command 'git.exe' -Arguments @('rev-parse', '--verify', '@{upstream}')
    }

    Write-Host 'Close the POS browser and do not use it until the update completes.' -ForegroundColor Yellow
    $maintenanceStarted = $true
    & $manager -Action stop
    # Refuse to migrate if another server is still listening on the POS port.
    if (Get-NetTCPConnection -LocalPort 5000 -State Listen -ErrorAction SilentlyContinue) {
        throw 'Port 5000 is still in use. Stop the other API process before updating.'
    }
    & (Join-Path $PSScriptRoot 'backup-cloud.ps1')
    if (-not $SkipPull) {
        Invoke-Checked -Command 'git.exe' -Arguments @('pull', '--ff-only')
    }
    Invoke-Checked -Command 'git.exe' -Arguments @('log', '-1', '--oneline')

    Set-Location $backendPath
    Invoke-Checked -Command 'npm.cmd' -Arguments @('ci', '--omit=dev')
    Invoke-Checked -Command 'npm.cmd' -Arguments @('run', 'db:check')

    Set-Location $frontendPath
    Invoke-Checked -Command 'npm.cmd' -Arguments @('ci', '--include=dev')
    $env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5000'
    Invoke-Checked -Command 'npx.cmd' -Arguments @('expo', 'export', '--platform', 'web', '--output-dir', $stagingPath)
    if (-not (Test-Path (Join-Path $stagingPath 'index.html'))) {
        throw 'Web build did not produce index.html.'
    }

    Set-Location $backendPath
    Invoke-Checked -Command 'npm.cmd' -Arguments @('run', 'db:migrate')
    # Publish only a complete export. The prior build is retained for diagnosis.
    $distPath = Join-Path $frontendPath 'dist'
    $previousDistPath = Join-Path $env:LOCALAPPDATA 'BevDist\web-previous'
    if (Test-Path $previousDistPath) { Remove-Item $previousDistPath -Recurse -Force }
    if (Test-Path $distPath) {
        Copy-Item $distPath $previousDistPath -Recurse -Force
        Remove-Item $distPath -Recurse -Force
    }
    New-Item -ItemType Directory -Path $distPath | Out-Null
    Copy-Item (Join-Path $stagingPath '*') $distPath -Recurse -Force

    & $manager -Action start
    $healthy = $false
    for ($attempt = 0; $attempt -lt 15; $attempt++) {
        try {
            $health = Invoke-RestMethod 'http://127.0.0.1:5000/health' -TimeoutSec 3
            if ($health.status -eq 'ok' -and $health.database -eq 'connected') {
                $healthy = $true
                break
            }
        } catch { }
        Start-Sleep -Seconds 1
    }
    if (-not $healthy) { throw 'API/database health check failed. Check %LOCALAPPDATA%\BevDist\logs.' }
    Write-Host 'Update complete. Open http://127.0.0.1:5000 and press Ctrl+F5.' -ForegroundColor Green
} catch {
    if ($maintenanceStarted) {
        Write-Warning 'Update failed. Do not use the POS until the error is resolved. No automatic code/database rollback was attempted. The backup path was printed above if backup completed.'
    }
    throw
} finally {
    $env:EXPO_PUBLIC_API_URL = $previousApiUrl
    if (Test-Path $stagingPath) { Remove-Item $stagingPath -Recurse -Force }
    Pop-Location
}
