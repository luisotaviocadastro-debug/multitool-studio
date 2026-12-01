# Script de Empacotamento Portatil Windows 11 (64 bits) - Multitool Studio
$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

Write-Host "=== Preparando empacotamento portatil Multitool Studio ===" -ForegroundColor Cyan

if (-not (Test-Path ".venv")) {
    python -m venv .venv
}

& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt

& .\.venv\Scripts\pyinstaller.exe `
    --noconfirm `
    --onedir `
    --windowed `
    --name "MultitoolStudio" `
    --paths "." `
    --add-data "app/resources;app/resources" `
    app/main.py

$DistDir = Join-Path $RootDir "dist\MultitoolStudio"
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "engine") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "runtime\data") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "runtime\logs") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "runtime\temp") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "output\GIFs") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "output\Videos") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "output\Audios") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $DistDir "output\Downloads") | Out-Null

if (Test-Path "engine") {
    Copy-Item "engine\*" (Join-Path $DistDir "engine") -Force -ErrorAction SilentlyContinue
}
Copy-Item "Iniciar.bat" $DistDir -Force
Copy-Item "README.md" $DistDir -Force
Copy-Item -Recurse "LICENSES" (Join-Path $DistDir "LICENSES") -Force

Write-Host "Pacote portatil gerado em: $DistDir" -ForegroundColor Green
