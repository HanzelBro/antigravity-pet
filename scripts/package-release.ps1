param(
    [switch]$SkipBuild,
    [string]$OutZip = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DistDir = Join-Path $RepoRoot "dist"
if (-not $OutZip) {
    $OutZip = Join-Path $DistDir "antigravity-pet-windows-x64.zip"
}

if (-not $SkipBuild) {
    Push-Location $RepoRoot
    try {
        Write-Host "Building UI..."
        & npm.cmd run build:ui
        if ($LASTEXITCODE -ne 0) { throw "UI build failed" }

        Write-Host "Building Native Win32 C++ binaries..."
        & powershell -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "build-native.ps1")
        if ($LASTEXITCODE -ne 0) { throw "Native build failed" }
    } finally {
        Pop-Location
    }
}

$RequiredFiles = @(
    (Join-Path $DistDir "panel.html"),
    (Join-Path $DistDir "bin\pet-hook.exe"),
    (Join-Path $DistDir "bin\pet-overlay.exe")
)
foreach ($req in $RequiredFiles) {
    if (-not (Test-Path $req)) {
        throw "Required build artifact missing: $req"
    }
}

$StageDir = Join-Path ([System.IO.Path]::GetTempPath()) ("antigravity-pet-pkg-" + [guid]::NewGuid().ToString("N"))

try {
    $Dirs = @(
        $StageDir,
        (Join-Path $StageDir "server"),
        (Join-Path $StageDir "shared"),
        (Join-Path $StageDir "ui"),
        (Join-Path $StageDir "bin"),
        (Join-Path $StageDir "rules"),
        (Join-Path $StageDir "assets")
    )
    foreach ($d in $Dirs) {
        New-Item -ItemType Directory -Force -Path $d | Out-Null
    }

    Copy-Item (Join-Path $RepoRoot "plugin\plugin.json") (Join-Path $StageDir "plugin.json") -Force
    Copy-Item (Join-Path $RepoRoot "plugin\mcp_config.json") (Join-Path $StageDir "mcp_config.json") -Force
    Copy-Item (Join-Path $RepoRoot "plugin\hooks.json") (Join-Path $StageDir "hooks.json") -Force
    Copy-Item (Join-Path $RepoRoot "plugin\rules\AGENTS.md") (Join-Path $StageDir "rules\AGENTS.md") -Force
    Copy-Item (Join-Path $RepoRoot "plugin\assets\logo.svg") (Join-Path $StageDir "assets\logo.svg") -Force

    Copy-Item (Join-Path $RepoRoot "server\mcp-server.mjs") (Join-Path $StageDir "server\mcp-server.mjs") -Force
    Copy-Item (Join-Path $RepoRoot "server\state-engine.mjs") (Join-Path $StageDir "server\state-engine.mjs") -Force
    Copy-Item (Join-Path $RepoRoot "shared\pet-sprites.json") (Join-Path $StageDir "shared\pet-sprites.json") -Force
    Copy-Item (Join-Path $DistDir "panel.html") (Join-Path $StageDir "ui\panel.html") -Force
    Copy-Item (Join-Path $DistDir "bin\pet-hook.exe") (Join-Path $StageDir "bin\pet-hook.exe") -Force
    Copy-Item (Join-Path $DistDir "bin\pet-overlay.exe") (Join-Path $StageDir "bin\pet-overlay.exe") -Force

    $NodeModulesCheck = Get-ChildItem $StageDir -Filter "node_modules" -Recurse -ErrorAction SilentlyContinue
    if ($NodeModulesCheck) {
        throw "Unexpected node_modules found in staging directory!"
    }

    $OutParent = Split-Path -Parent $OutZip
    if ($OutParent) {
        New-Item -ItemType Directory -Force -Path $OutParent | Out-Null
    }
    if (Test-Path $OutZip) {
        Remove-Item $OutZip -Force
    }

    Compress-Archive -Path (Join-Path $StageDir "*") -DestinationPath $OutZip -Force
    $ZipKB = [math]::Round((Get-Item $OutZip).Length / 1KB, 1)
    $HashHex = (Get-FileHash -Path $OutZip -Algorithm SHA256).Hash.ToLowerInvariant()
    $ZipName = Split-Path -Leaf $OutZip
    $ShaFile = "$OutZip.sha256"
    Set-Content -Path $ShaFile -Value "$HashHex  $ZipName" -Encoding ASCII
    Write-Host "Created release archive: $OutZip ($ZipKB KB, SHA-256: $HashHex)"
} finally {
    if (Test-Path $StageDir) {
        Remove-Item $StageDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
