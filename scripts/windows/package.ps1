#requires -Version 5.1
<#
  Gera o pacote portatil do Goatai no Windows (pasta + ZIP + SHA-256).

  Uso (na raiz do repo, depois do build em src\out\Release):
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\package.ps1
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\package.ps1 -OutDir E:\Downloads

  O pacote e o build de src\out\Release (non-component) sem PDB/objetos,
  com as duas extensoes (Goatai IA e Goatai Android) e um launcher proprio.
  Nao e instalador: e so extrair e rodar Goatai.cmd.
#>
[CmdletBinding()]
param(
  [string]$OutDir = '',
  [string]$ReleaseDir = 'src\out\Release',
  [switch]$SkipZip
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Root

# $PSScriptRoot não existe no binding dos parâmetros no PowerShell 5.1.
if (-not $OutDir) {
  $OutDir = Join-Path $Root 'dist'
}
$ReleaseDir = Join-Path $Root $ReleaseDir
$exe = Join-Path $ReleaseDir 'chrome.exe'
if (-not (Test-Path $exe)) {
  throw "Build nao encontrado em $ReleaseDir (rode scripts\windows\build.ps1 antes)."
}

$version = (Get-Content (Join-Path $Root 'VERSION') -Raw).Trim()
$name = "Goatai-$version-win64"
$dst = Join-Path $OutDir $name
$zip = Join-Path $OutDir "$name.zip"

Write-Host "== pacote $name" -ForegroundColor Cyan
Remove-Item -Recurse -Force $dst -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $dst | Out-Null

# Arquivos de runtime do Chrome (non-component: o grosso esta em chrome.dll).
$files = @(
  'chrome.exe', 'chrome.dll', 'chrome_elf.dll', 'chrome_wer.dll',
  'chrome_proxy.exe', 'chrome_pwa_launcher.exe', 'elevation_service.exe',
  'notification_helper.exe', 'eventlog_provider.dll',
  'd3dcompiler_47.dll', 'dxcompiler.dll', 'libEGL.dll', 'libGLESv2.dll',
  'vk_swiftshader.dll', 'vulkan-1.dll',
  'msvcp140.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll',
  'vcruntime140_1.dll', 'vccorlib140.dll',
  'icudtl.dat', 'snapshot_blob.bin', 'v8_context_snapshot.bin',
  'chrome_100_percent.pak', 'chrome_200_percent.pak', 'resources.pak'
)
foreach ($f in $files) {
  $p = Join-Path $ReleaseDir $f
  if (Test-Path $p) {
    Copy-Item $p $dst -Force
  } else {
    Write-Host "   aviso: $f ausente no build" -ForegroundColor Yellow
  }
}

# O manifesto SxS <versao>.manifest registra chrome_elf.dll como assembly;
# sem ele o Windows falha com "side-by-side configuration is incorrect".
Get-ChildItem $ReleaseDir -Filter *.manifest -File | Copy-Item -Destination $dst -Force

foreach ($d in 'resources', 'hyphen-data', 'angledata', 'MEIPreload', 'IwaKeyDistribution') {
  $p = Join-Path $ReleaseDir $d
  if (Test-Path $p) {
    Copy-Item $p $dst -Recurse -Force
  }
}

New-Item -ItemType Directory -Force (Join-Path $dst 'locales') | Out-Null
foreach ($l in 'en-US.pak', 'pt-BR.pak', 'es.pak', 'es-419.pak') {
  $p = Join-Path $ReleaseDir "locales\$l"
  if (Test-Path $p) {
    Copy-Item $p (Join-Path $dst 'locales') -Force
  }
}

# Extensoes unpacked (IDs dependem do caminho; carregadas pelo launcher).
$ext = Join-Path $dst 'extensions'
New-Item -ItemType Directory -Force $ext | Out-Null
Copy-Item (Join-Path $ReleaseDir 'extensions\external_extensions.json') $ext -Force
foreach ($e in 'goatai_ai', 'goatai_android', 'ublock_origin_lite') {
  Copy-Item (Join-Path $Root "extensions\$e") $ext -Recurse -Force
}
Get-ChildItem $ext -Recurse -Directory -Filter '__pycache__' -ErrorAction SilentlyContinue |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

$launcher = @"
@echo off
rem Goatai $version - pacote portatil (Windows x64)
rem Perfil: %LOCALAPPDATA%\Goatai\profile (defina GOATAI_USER_DATA_DIR para outro)
setlocal
set "ROOT=%~dp0"
if not defined GOATAI_USER_DATA_DIR set "GOATAI_USER_DATA_DIR=%LOCALAPPDATA%\Goatai\profile"
if not exist "%GOATAI_USER_DATA_DIR%" mkdir "%GOATAI_USER_DATA_DIR%"
"%ROOT%chrome.exe" ^
  --user-data-dir="%GOATAI_USER_DATA_DIR%" ^
  --load-extension="%ROOT%extensions\goatai_ai,%ROOT%extensions\goatai_android,%ROOT%extensions\ublock_origin_lite" ^
  --disable-field-trial-config --silent-debugger-extension-api ^
  --no-first-run --no-default-browser-check %*
"@
# cmd.exe exige CRLF.
$launcher = $launcher -replace "`r?`n", "`r`n"
Set-Content -Path (Join-Path $dst 'Goatai.cmd') -Value $launcher -Encoding ascii -NoNewline
Add-Content -Path (Join-Path $dst 'Goatai.cmd') -Value "`r`n" -Encoding ascii

$readme = @"
Goatai $version - pacote portatil (Windows x64)
===========================================

Chromium 160.0.8187.0 com a identidade, tema e paineis do Goatai.
Nao e instalador: e so extrair e executar.

Como usar
---------
1. Extraia a pasta $name em qualquer lugar.
2. Rode Goatai.cmd.

O perfil fica em %LOCALAPPDATA%\Goatai\profile.
Para usar outro perfil, defina a variavel GOATAI_USER_DATA_DIR antes de abrir.
Para abrir um link/arquivo direto: Goatai.cmd "https://exemplo.com"

Conteudo
--------
- chrome.exe / chrome.dll  (motor; o nome do exe e chrome.exe porque o
  Chromium depende disso para chrome_elf/sandbox)
- Goatai IA      (extensions\goatai_ai)      - painel lateral de IA
- Goatai Android (extensions\goatai_android) - dock Android (scrcpy)
- uBlock Origin Lite (extensions\ublock_origin_lite) - bloqueador ja ativo

Bloqueador
----------
O uBlock Origin Lite (MV3) ja vem embutido e carregado por padrao; o icone
dele aparece na toolbar. No Windows o Chromium ignora o
external_extensions.json (so usa o registro do Windows) e o uBlock Origin
classico e MV2, que nao carrega nesta revisao - por isso o Lite vai junto.

Painel de IA
------------
Abra pelo botao de chat na toolbar. A chave de API fica salva no perfil
(chrome.storage.local) e as requisicoes saem do processo da extensao.
Provedores: GPT (OpenAI), Gemini, DeepSeek, Claude.

Painel Android
--------------
A ponte sobe sozinha em 127.0.0.1:27190 e usa o "python" do PATH.
Para controlar um aparelho/emulador e preciso o adb:
  - instale o Android SDK (Android Studio), ou
  - defina ANDROID_HOME apontando para o SDK.
Sem adb o painel mostra "adb nao encontrado" (o resto do navegador funciona).

Observacoes
-----------
- Binario nao assinado: o SmartScreen pode pedir confirmacao na primeira vez.
- Sem auto-update, sem telemetria (build nao-branded, sem chaves oficiais).
- Codecs proprietarios (H.264/AAC) inclusos.
- Locales incluidas: en-US, pt-BR, es.
"@
# UTF-8 com BOM para o Notepad do Windows reconhecer os acentos.
Set-Content -Path (Join-Path $dst 'README.txt') -Value $readme -Encoding utf8

Copy-Item (Join-Path $Root 'branding\icons\win\chromium.ico') (Join-Path $dst 'Goatai.ico') -Force

$size = (Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum
Write-Host ("   {0} arquivos, {1:N1} MB" -f (Get-ChildItem $dst -Recurse -File).Count, ($size / 1MB))

if ($SkipZip) {
  Write-Host "Pacote: $dst" -ForegroundColor Green
  return
}

Write-Host '== zip' -ForegroundColor Cyan
Remove-Item -Force $zip -ErrorAction SilentlyContinue
$sevenZip = 'C:\Program Files\7-Zip\7z.exe'
if (Test-Path $sevenZip) {
  Push-Location $OutDir
  try {
    & $sevenZip a -tzip -mx=5 "$name.zip" "$name" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "7z falhou (exit $LASTEXITCODE)" }
  } finally {
    Pop-Location
  }
} else {
  Compress-Archive -Path $dst -DestinationPath $zip -CompressionLevel Optimal
}

$hash = (Get-FileHash $zip -Algorithm SHA256).Hash
"$hash *$name.zip" | Set-Content -Path "$zip.sha256" -Encoding ascii
Write-Host ("Pacote: {0} ({1:N1} MB)" -f $zip, ((Get-Item $zip).Length / 1MB)) -ForegroundColor Green
Write-Host "SHA256: $hash"
