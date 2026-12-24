# One-step installer for Windows: installs npm dependencies, Ollama (if missing),
# starts Ollama, pulls the local model (default qwen3.5:2b), and verifies the app.
param(
  [string]$Model = $(if ($env:OLLAMA_MODEL) { $env:OLLAMA_MODEL } else { "qwen3.5:2b" }),
  [string]$OllamaUrl = $(if ($env:OLLAMA_URL) { $env:OLLAMA_URL.TrimEnd('/') } else { "http://127.0.0.1:11434" })
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host "== AI Interactive Interface Setup ==" -ForegroundColor Cyan

# 1. Check Node.js
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "Installing Node.js LTS via winget..."
    winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
  } else {
    Write-Error "Node.js 18+ is required. Install it from https://nodejs.org and re-run install.ps1."
  }
}
Write-Host ("Node.js: " + (node -v))

# 2. Install npm dependencies (Electron, electron-builder)
Write-Host "`nInstalling desktop app dependencies (npm install)..." -ForegroundColor Cyan
npm install
if ($LASTEXITCODE -ne 0) { Write-Error "npm install failed." }

# 3. Install Ollama if missing
$ollamaBin = (Get-Command ollama -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $ollamaBin) {
  $defaultBin = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
  if (Test-Path $defaultBin) { $ollamaBin = $defaultBin }
}
if (-not $ollamaBin) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host "`nInstalling Ollama via winget..." -ForegroundColor Cyan
    winget install --id Ollama.Ollama -e --silent --accept-package-agreements --accept-source-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    $ollamaBin = (Get-Command ollama -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
    if (-not $ollamaBin) {
      $defaultBin = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
      if (Test-Path $defaultBin) { $ollamaBin = $defaultBin }
    }
  }
}
if (-not $ollamaBin) {
  Write-Error "Could not install Ollama automatically. Download it from https://ollama.com and re-run install.ps1."
}
Write-Host "Ollama binary: $ollamaBin"

# 4. Ensure Ollama service is running
function Test-Ollama {
  try {
    Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

if (-not (Test-Ollama)) {
  Write-Host "`nStarting Ollama service..." -ForegroundColor Cyan
  Start-Process -FilePath $ollamaBin -ArgumentList "serve" -WindowStyle Hidden | Out-Null
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Ollama) { $ready = $true; break }
  }
  if (-not $ready) {
    Write-Error "Ollama did not respond at $OllamaUrl. Open Ollama manually and re-run install.ps1."
  }
}
Write-Host "Ollama service is running at $OllamaUrl"

# 5. Pull the model if missing
$tags = Invoke-RestMethod -Uri "$OllamaUrl/api/tags" -TimeoutSec 5
$baseModel = if ($Model.Contains(":")) { $Model } else { "${Model}:latest" }
$hasModel = @($tags.models | ForEach-Object { $_.name }) | Where-Object { $_ -eq $Model -or $_ -eq $baseModel }
if (-not $hasModel) {
  Write-Host "`nPulling Ollama model '$Model'..." -ForegroundColor Cyan
  & $ollamaBin pull $Model
  if ($LASTEXITCODE -ne 0) { Write-Error "Failed to pull model '$Model'." }
} else {
  Write-Host "Ollama model '$Model' is already installed."
}

# 6. Run unit tests
Write-Host "`nRunning verification checks (npm test)..." -ForegroundColor Cyan
npm test
if ($LASTEXITCODE -ne 0) { Write-Error "Tests failed." }

Write-Host "`nSetup complete!" -ForegroundColor Green
Write-Host "Run desktop app:    npm start"
Write-Host "Build installer:    npm run dist"
