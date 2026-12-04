param(
    [switch]$PurgeData
)

$ErrorActionPreference = "Stop"

$PluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\antigravity-pet"
$DataDir = Join-Path $env:USERPROFILE ".gemini\antigravity\plugin-data\antigravity-pet"

Get-Process -Name "pet-overlay" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 150

if (Test-Path $PluginDir) {
    Remove-Item -Path $PluginDir -Recurse -Force
    Write-Host "Removed plugin directory: $PluginDir"
} else {
    Write-Host "Plugin directory not found: $PluginDir"
}

if ($PurgeData) {
    if (Test-Path $DataDir) {
        Remove-Item -Path $DataDir -Recurse -Force
        Write-Host "Purged saved pet state directory: $DataDir"
    } else {
        Write-Host "Pet state directory not found: $DataDir"
    }
} elseif (Test-Path $DataDir) {
    Write-Host "Preserved saved pet state (level/XP/settings) at: $DataDir"
    Write-Host "Re-run with -PurgeData if you also want to delete saved progress."
}
