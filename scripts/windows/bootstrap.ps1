#requires -Version 5.1
<#
  Prepara o checkout do Chromium no Windows para o Goatai.

  Uso (PowerShell, na raiz do repo):
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\bootstrap.ps1

  Requisitos: Git for Windows, Python 3.11+, Visual Studio 2022 Build Tools
  com "Desktop development with C++" e Windows 11 SDK, ~150 GB livres,
  16 GB+ de RAM. Ver docs/BUILD_WINDOWS.md.
#>
[CmdletBinding()]
param(
  [string]$Revision = ''
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Root

# $PSScriptRoot não está preenchido durante o binding dos parâmetros no
# Windows PowerShell 5.1, então a revisão é lida depois.
if (-not $Revision) {
  $Revision = (Get-Content (Join-Path $Root 'windows\CHROMIUM_REVISION') -Raw).Trim()
}

function Invoke-Step {
  param([string]$Name, [scriptblock]$Block)
  Write-Host "== $Name" -ForegroundColor Cyan
  & $Block
  if ($LASTEXITCODE -ne 0) {
    throw "Falhou: $Name (exit $LASTEXITCODE)"
  }
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  throw 'Git não encontrado no PATH. Instale o Git for Windows.'
}
if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  throw 'Python não encontrado no PATH. Instale Python 3.11+.'
}

if (-not (Test-Path (Join-Path $Root 'depot_tools'))) {
  Invoke-Step 'clonar depot_tools' {
    git clone --depth=1 https://chromium.googlesource.com/chromium/tools/depot_tools.git (Join-Path $Root 'depot_tools')
  }
}

$env:PATH = (Join-Path $Root 'depot_tools') + ';' + $env:PATH
$env:DEPOT_TOOLS_WIN_TOOLCHAIN = '0'   # usa o Visual Studio local
$env:DEPOT_TOOLS_UPDATE = '0'

# O depot_tools do Windows precisa baixar o Python/CIPD próprio antes do
# primeiro `fetch` (senão: "python3_bin_reldir.txt not found").
$pythonMarker = Join-Path $Root 'depot_tools\python3_bin_reldir.txt'
if (-not (Test-Path $pythonMarker)) {
  Invoke-Step 'bootstrap do depot_tools (Python/CIPD)' {
    & cmd /c "`"$(Join-Path $Root 'depot_tools\bootstrap\win_tools.bat')`""
  }
}

if (-not (Test-Path (Join-Path $Root 'src'))) {
  Invoke-Step 'fetch chromium (--no-history)' {
    fetch --nohooks --no-history chromium
  }
}

# O gclient só aplica --no-history no clone; ao trocar de revisão ele
# buscaria o histórico inteiro. Buscar o commit fixado com --depth=1 antes
# evita esse download (os blobs já presentes são reaproveitados).
if (Test-Path (Join-Path $Root 'src\.git')) {
  Invoke-Step "pré-fetch da revisão $Revision (depth 1)" {
    git -C (Join-Path $Root 'src') fetch --depth=1 --no-tags origin $Revision
  }
}

Invoke-Step "sync na revisão $Revision" {
  gclient sync --revision "src@$Revision" --no-history --nohooks
}

Invoke-Step 'gclient runhooks' {
  gclient runhooks
}

# O patch é gerado com finais de linha LF; sem isso o Windows converte para
# CRLF no checkout e o `git apply` falha.
Invoke-Step 'git config core.autocrlf false (src)' {
  git -C (Join-Path $Root 'src') config core.autocrlf false
}

$patch = Join-Path $Root 'branding\patches\goatai-branding.patch'
Push-Location (Join-Path $Root 'src')
try {
  # O git escreve o diagnóstico em stderr; com ErrorActionPreference=Stop o
  # PowerShell transformaria isso em exceção antes de checar o exit code.
  $oldPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  git apply --check $patch 2>$null
  $canApply = ($LASTEXITCODE -eq 0)
  $alreadyApplied = $false
  if (-not $canApply) {
    git apply --reverse --check $patch 2>$null
    $alreadyApplied = ($LASTEXITCODE -eq 0)
  }
  $ErrorActionPreference = $oldPreference

  if ($canApply) {
    Invoke-Step 'aplicar patch de branding' { git apply $patch }
  } elseif ($alreadyApplied) {
    Write-Host '== patch de branding já aplicado' -ForegroundColor Yellow
  } else {
    throw 'O patch de branding não aplica nem está aplicado. Confira a revisão do Chromium.'
  }
} finally {
  Pop-Location
}

Write-Host ''
Write-Host 'Checkout pronto. Agora rode:' -ForegroundColor Green
Write-Host '  powershell -ExecutionPolicy Bypass -File .\scripts\windows\build.ps1'
