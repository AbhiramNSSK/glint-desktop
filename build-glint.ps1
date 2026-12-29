# Glint Desktop Build & Run Script
$env:PATH = "$env:USERPROFILE\.cargo\bin;C:\glint-mingw64\mingw64\bin;$env:LOCALAPPDATA\GlintToolchain\node-v22.14.0-win-x64;" + $env:PATH
$env:CARGO_TARGET_DIR = "C:\glint-target"
Set-Location $PSScriptRoot
npx tauri build --no-bundle
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item -Path "C:\glint-target\release\glint.exe" -Destination "$PSScriptRoot\dist-app\glint.exe" -Force
Write-Host "Built: C:\glint-target\release\glint.exe and $PSScriptRoot\dist-app\glint.exe" -ForegroundColor Green
