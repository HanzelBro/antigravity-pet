param(
    [string]$Repo = "HanzelBro/antigravity-pet",
    [string]$Version = "latest",
    [switch]$FromSource,
    [switch]$FromRelease
)

$ErrorActionPreference = "Stop"

if ($env:OS -ne "Windows_NT") {
    throw "Antigravity Pet currently supports Windows 10/11 only."
}

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $NodeCmd) {
    Write-Warning "Node.js (>= 18) was not found in PATH. Install Node.js from https://nodejs.org/ before restarting Antigravity Desktop."
}

$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\antigravity-pet"

$LocalRepoRoot = $null
if ($PSScriptRoot) {
    $CandidateRoot = Split-Path -Parent $PSScriptRoot
    if (Test-Path (Join-Path $CandidateRoot "plugin\plugin.json")) {
        $LocalRepoRoot = $CandidateRoot
    }
}

$UseLocalSource = $FromSource -or ((-not $FromRelease) -and ($null -ne $LocalRepoRoot))

if ($UseLocalSource) {
    if (-not $LocalRepoRoot) {
        throw "Local repository root not found. Clone the repository first or run without -FromSource."
    }

    Write-Host "Installing Antigravity Pet from local source ($LocalRepoRoot)..."
    Push-Location $LocalRepoRoot
    try {
        if (-not (Test-Path (Join-Path $LocalRepoRoot "node_modules"))) {
            Write-Host "Installing build devDependencies..."
            & npm.cmd install
            if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
        }
        & powershell -ExecutionPolicy Bypass -File (Join-Path $LocalRepoRoot "scripts\deploy-plugin.ps1")
        if ($LASTEXITCODE -ne 0) { throw "Deploy failed" }
    } finally {
        Pop-Location
    }
} else {
    if ($Repo -like "YOUR_GITHUB_USERNAME/*") {
        throw "Repository placeholder is not configured yet. Pass -Repo '<owner>/<repo>' when running install.ps1."
    }

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $Headers = @{ "User-Agent" = "antigravity-pet-installer" }

    $ApiUrl = if ($Version -eq "latest") {
        "https://api.github.com/repos/$Repo/releases/latest"
    } else {
        "https://api.github.com/repos/$Repo/releases/tags/$Version"
    }

    Write-Host "Fetching release metadata from $ApiUrl..."
    $Release = Invoke-RestMethod -Uri $ApiUrl -Headers $Headers -Method Get

    $Arch = "x64"
    try {
        $osArch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
        if ($osArch -eq "arm64") { $Arch = "arm64" }
    } catch {
        if ($env:PROCESSOR_ARCHITECTURE -match "ARM64") { $Arch = "arm64" }
    }

    $Asset = $Release.assets | Where-Object { $_.name -like "*antigravity-pet*windows-$Arch*.zip" } | Select-Object -First 1
    if (-not $Asset -and $Arch -eq "arm64") {
        $Asset = $Release.assets | Where-Object { $_.name -like "*antigravity-pet*windows-x64*.zip" } | Select-Object -First 1
        if ($Asset) {
            Write-Host "Note: Windows ARM64 detected; falling back to $($Asset.name) (runs via x64 emulation)."
        }
    }
    if (-not $Asset) {
        $Asset = $Release.assets | Where-Object { $_.name -like "*antigravity-pet*windows*.zip" } | Select-Object -First 1
    }
    if (-not $Asset) {
        $Asset = $Release.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1
    }
    if (-not $Asset) {
        throw "No Windows release ZIP asset found in release $($Release.tag_name)."
    }

    $TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("antigravity-pet-install-" + [guid]::NewGuid().ToString("N"))
    $ZipFile = Join-Path $TempRoot $Asset.name
    $ExtractDir = Join-Path $TempRoot "extracted"
    New-Item -ItemType Directory -Force -Path $ExtractDir | Out-Null

    try {
        Write-Host "Downloading $($Asset.name) ($($Release.tag_name))..."
        Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $ZipFile -Headers $Headers -UseBasicParsing

        $ShaAsset = $Release.assets | Where-Object { $_.name -eq "$($Asset.name).sha256" } | Select-Object -First 1
        if (-not $ShaAsset) {
            $AllShaAssets = @($Release.assets | Where-Object { $_.name -like "*.sha256" })
            if ($AllShaAssets.Count -eq 1) {
                $ShaAsset = $AllShaAssets[0]
            }
        }
        if ($ShaAsset) {
            $ShaPath = Join-Path $TempRoot $ShaAsset.name
            Invoke-WebRequest -Uri $ShaAsset.browser_download_url -OutFile $ShaPath -Headers $Headers -UseBasicParsing
            $RawSha = (Get-Content -Path $ShaPath -Raw).Trim()
            if ($RawSha -match "^([0-9a-fA-F]{64})\b") {
                $ExpectedHash = $Matches[1].ToLowerInvariant()
                $ActualHash = (Get-FileHash -Path $ZipFile -Algorithm SHA256).Hash.ToLowerInvariant()
                if ($ActualHash -ne $ExpectedHash) {
                    throw "SHA-256 checksum mismatch for $($Asset.name)! Expected $ExpectedHash, got $ActualHash."
                }
                Write-Host "Verified SHA-256 checksum: $ActualHash"
            }
        }

        Write-Host "Extracting plugin bundle..."
        Expand-Archive -Path $ZipFile -DestinationPath $ExtractDir -Force

        $SourceRoot = $ExtractDir
        if (-not (Test-Path (Join-Path $SourceRoot "plugin.json"))) {
            $Nested = Get-ChildItem $ExtractDir -Directory | Select-Object -First 1
            if ($Nested -and (Test-Path (Join-Path $Nested.FullName "plugin.json"))) {
                $SourceRoot = $Nested.FullName
            }
        }

        if (-not (Test-Path (Join-Path $SourceRoot "plugin.json")) -or -not (Test-Path (Join-Path $SourceRoot "bin\pet-overlay.exe"))) {
            throw "Downloaded archive does not look like a valid Antigravity Pet plugin bundle."
        }

        Get-Process -Name "pet-overlay" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 150

        $ParentDir = Split-Path -Parent $TargetDir
        New-Item -ItemType Directory -Force -Path $ParentDir | Out-Null

        $StageTarget = Join-Path $ParentDir ("antigravity-pet.staging-" + [guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Force -Path $StageTarget | Out-Null
        Copy-Item -Path (Join-Path $SourceRoot "*") -Destination $StageTarget -Recurse -Force

        if (Test-Path $TargetDir) {
            Remove-Item -Path $TargetDir -Recurse -Force
        }
        Move-Item -Path $StageTarget -Destination $TargetDir
        Write-Host "Installed Antigravity Pet $($Release.tag_name) to $TargetDir"
    } finally {
        if (Test-Path $TempRoot) {
            Remove-Item -Path $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Restart Antigravity Desktop (or reload MCP servers in Settings -> Plugins)."
Write-Host "  2. Open 'Antigravity Pet' from the sidebar or ask the agent: 'Open the Antigravity Pet panel'."
