param(
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\antigravity-pet"

if (-not $SkipBuild) {
    Write-Host "Building UI..."
    Push-Location $RepoRoot
    try {
        & npm.cmd run build:ui
        if ($LASTEXITCODE -ne 0) { throw "UI build failed" }

        Write-Host "Building Native Win32 C++ binaries..."
        & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "build-native.ps1")
        if ($LASTEXITCODE -ne 0) { throw "Native build failed" }
    } finally {
        Pop-Location
    }
}

# Stop running overlay briefly if present so .exe can be updated cleanly
Get-Process -Name "pet-overlay" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 150

$Dirs = @(
    $TargetDir,
    (Join-Path $TargetDir "server"),
    (Join-Path $TargetDir "shared"),
    (Join-Path $TargetDir "ui"),
    (Join-Path $TargetDir "bin"),
    (Join-Path $TargetDir "rules"),
    (Join-Path $TargetDir "assets")
)
foreach ($d in $Dirs) {
    New-Item -ItemType Directory -Force -Path $d | Out-Null
}

Copy-Item (Join-Path $RepoRoot "plugin\plugin.json") (Join-Path $TargetDir "plugin.json") -Force
Copy-Item (Join-Path $RepoRoot "plugin\mcp_config.json") (Join-Path $TargetDir "mcp_config.json") -Force
Copy-Item (Join-Path $RepoRoot "plugin\hooks.json") (Join-Path $TargetDir "hooks.json") -Force
Copy-Item (Join-Path $RepoRoot "plugin\rules\AGENTS.md") (Join-Path $TargetDir "rules\AGENTS.md") -Force
Copy-Item (Join-Path $RepoRoot "plugin\assets\logo.svg") (Join-Path $TargetDir "assets\logo.svg") -Force

$PetHookSrc = Join-Path $RepoRoot "server\pet-hook.mjs"
if (-not (Test-Path $PetHookSrc)) {
    throw "Required file missing: $PetHookSrc"
}

Copy-Item (Join-Path $RepoRoot "server\mcp-server.mjs") (Join-Path $TargetDir "server\mcp-server.mjs") -Force
Copy-Item (Join-Path $RepoRoot "server\state-engine.mjs") (Join-Path $TargetDir "server\state-engine.mjs") -Force
Copy-Item $PetHookSrc (Join-Path $TargetDir "server\pet-hook.mjs") -Force
Copy-Item (Join-Path $RepoRoot "shared\pet-sprites.json") (Join-Path $TargetDir "shared\pet-sprites.json") -Force
Copy-Item (Join-Path $RepoRoot "dist\panel.html") (Join-Path $TargetDir "ui\panel.html") -Force
Copy-Item (Join-Path $RepoRoot "dist\bin\pet-hook.exe") (Join-Path $TargetDir "bin\pet-hook.exe") -Force
Copy-Item (Join-Path $RepoRoot "dist\bin\pet-overlay.exe") (Join-Path $TargetDir "bin\pet-overlay.exe") -Force

$NodeModulesCheck = Get-ChildItem $TargetDir -Filter "node_modules" -Recurse -ErrorAction SilentlyContinue
if ($NodeModulesCheck) {
    throw "Unexpected node_modules found in deployed plugin directory!"
}

$TotalBytes = (Get-ChildItem $TargetDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
$TotalKB = [math]::Round($TotalBytes / 1KB, 1)
Write-Host "Deployed cleanly to $TargetDir ($TotalKB KB total, 0 node_modules)"
