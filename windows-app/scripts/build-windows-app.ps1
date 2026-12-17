param(
    [string]$HostPython = "python",
    [switch]$SkipBrain
)

$ErrorActionPreference = "Stop"

$Root = (Resolve-Path "$PSScriptRoot\..\..").Path
$AppDir = "$Root\windows-app"

Write-Host "==> Running freefall-windows-ui-core tests..."
cargo test --manifest-path "$AppDir\core\Cargo.toml"

Write-Host "==> Building React + TypeScript UI..."
Push-Location $AppDir
try {
    if (Test-Path "package-lock.json") {
        npm ci
    } else {
        npm install
    }
    npm run build

    Write-Host "==> Building Freefall Desktop for Windows (Tauri v2 MSI + NSIS)..."
    npx tauri build
} finally {
    Pop-Location
}

if (-not $SkipBrain) {
    Write-Host "==> Building embedded Python brain MSI stage..."
    & "$Root\clients\windows\packaging\build-msi.ps1" -HostPython $HostPython
}

Write-Host "Done! Installers are in:"
Write-Host "  $AppDir\src-tauri\target\release\bundle\msi\"
Write-Host "  $AppDir\src-tauri\target\release\bundle\nsis\"
