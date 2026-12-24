# Glint Desktop Build & Run Script
$env:PATH = "$env:USERPROFILE\.cargo\bin;C:\glint-mingw64\mingw64\bin;$env:LOCALAPPDATA\GlintToolchain\node-v22.14.0-win-x64;" + $env:PATH
$env:CARGO_TARGET_DIR = "C:\glint-target"
Set-Location $PSScriptRoot
npm run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Set-Location "$PSScriptRoot\src-tauri"
cargo build --release
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host "Built: C:\glint-target\release\glint.exe" -ForegroundColor Green
