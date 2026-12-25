param(
    [ValidateSet("x64", "arm64")]
    [string]$Arch = ""
)

$ErrorActionPreference = "Stop"

if (-not $Arch) {
    try {
        $osArch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
        if ($osArch -eq "arm64") { $Arch = "arm64" } else { $Arch = "x64" }
    } catch {
        if ($env:PROCESSOR_ARCHITECTURE -match "ARM64") { $Arch = "arm64" } else { $Arch = "x64" }
    }
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$BinDir = Join-Path $RepoRoot "dist\bin"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$Gxx = $null
if ($env:CXX -and (Test-Path $env:CXX)) {
    $Gxx = $env:CXX
} elseif ($Arch -eq "arm64" -and (Test-Path "C:\msys64\clangarm64\bin\clang++.exe")) {
    $Gxx = "C:\msys64\clangarm64\bin\clang++.exe"
} elseif (Test-Path "C:\msys64\ucrt64\bin\g++.exe") {
    $Gxx = "C:\msys64\ucrt64\bin\g++.exe"
} elseif (Test-Path "C:\msys64\mingw64\bin\g++.exe") {
    $Gxx = "C:\msys64\mingw64\bin\g++.exe"
} else {
    $Gxx = (Get-Command g++ -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
    if (-not $Gxx -and $Arch -eq "arm64") {
        $Gxx = (Get-Command clang++ -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
    }
}

if (-not $Gxx) {
    if ($Arch -eq "arm64") {
        throw "C++ compiler not found. Set `$env:CXX or install MSYS2 CLANGARM64 (C:\msys64\clangarm64\bin\clang++.exe) or UCRT64 (C:\msys64\ucrt64\bin\g++.exe)."
    }
    throw "g++ not found. Set `$env:CXX or install MSYS2 UCRT64 (C:\msys64\ucrt64\bin\g++.exe)."
}

Write-Host "Target arch: $Arch | Using compiler: $Gxx"
$GxxDir = Split-Path -Parent $Gxx
if ($GxxDir -and (($env:PATH -split ';') -notcontains $GxxDir)) {
    $env:PATH = "$GxxDir;$env:PATH"
}

$HookSrc = Join-Path $RepoRoot "native\pet-hook.cpp"
$HookOut = Join-Path $BinDir "pet-hook.exe"
$OverlaySrc = Join-Path $RepoRoot "native\pet-overlay.cpp"
$OverlayOut = Join-Path $BinDir "pet-overlay.exe"

Write-Host "Compiling pet-hook.exe..."
& $Gxx -O2 -s -std=c++17 -static -static-libgcc -static-libstdc++ $HookSrc -o $HookOut -lwinhttp
if ($LASTEXITCODE -ne 0) { throw "Failed compiling pet-hook.cpp (exit code $LASTEXITCODE)" }

Write-Host "Compiling pet-overlay.exe..."
& $Gxx -O2 -s -std=c++17 -mwindows -municode -static -static-libgcc -static-libstdc++ $OverlaySrc -o $OverlayOut -lgdiplus -lgdi32 -luser32 -lshell32 -lwinhttp -lwinmm -ladvapi32
if ($LASTEXITCODE -ne 0) { throw "Failed compiling pet-overlay.cpp (exit code $LASTEXITCODE)" }

$HookKB = [math]::Round((Get-Item $HookOut).Length / 1KB, 1)
$OverlayKB = [math]::Round((Get-Item $OverlayOut).Length / 1KB, 1)
Write-Host "Built pet-hook.exe ($HookKB KB) and pet-overlay.exe ($OverlayKB KB)"
