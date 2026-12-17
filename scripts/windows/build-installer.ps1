#requires -Version 5.1
<#
  Gera o instalador do Goatai (Inno Setup) a partir do pacote portátil.

  Não recompila o Chromium: usa o zip/pasta do scripts\windows\package.ps1.
  As extensões (Goatai IA e Goatai Android) são atualizadas com as do repo.

  Uso (na raiz do repo):
    powershell -ExecutionPolicy Bypass -File .\scripts\windows\build-installer.ps1 `
      -Portable dist\Goatai-0.7.3-win64.zip [-InstallInno]

  Saída: dist\Goatai-<versão>-setup.exe (+ .sha256)
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Portable,
  [string]$OutDir = '',
  [string]$Iscc = '',
  [switch]$InstallInno
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $OutDir) { $OutDir = Join-Path $Root 'dist' }
$Installer = Join-Path $PSScriptRoot 'installer'
$Cache = Join-Path $OutDir '.cache'
$Staging = Join-Path $OutDir 'installer-staging'
New-Item -ItemType Directory -Force $OutDir, $Cache | Out-Null

# Dependências fixadas (versão + SHA-256).
$PythonVersion = '3.14.4'
$PythonZip = "python-$PythonVersion-embed-amd64.zip"
$PythonUrl = "https://www.python.org/ftp/python/$PythonVersion/$PythonZip"
$PythonSha256 = 'cda80a9b1e75c0f1b4f9872ca1b417f0d19bce32facc811aea9180e70fad5fb9'
$InnoExe = 'innosetup-6.7.4.exe'
$InnoUrl = "https://github.com/jrsoftware/issrc/releases/download/is-6_7_4/$InnoExe"
$InnoSha256 = 'a549929319f9120716677c685535ca4671e4b937b5fdc87e2585f32d8eb30e8c'

function Get-Pinned([string]$Url, [string]$Name, [string]$Sha256) {
  $path = Join-Path $Cache $Name
  if (-not (Test-Path $path) -or (Get-FileHash $path -Algorithm SHA256).Hash -ne $Sha256) {
    Write-Host "   baixando $Name"
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $path
    $got = (Get-FileHash $path -Algorithm SHA256).Hash
    if ($got -ne $Sha256) {
      Remove-Item $path -Force
      throw "SHA-256 inesperado em $Name ($got)"
    }
  }
  return $path
}

function Find-Iscc {
  foreach ($p in @($Iscc,
      "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
      "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
      "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe")) {
    if ($p -and (Test-Path $p)) { return $p }
  }
  return $null
}

$version = (Get-Content (Join-Path $Root 'VERSION') -Raw).Trim()
Write-Host "== instalador do Goatai $version" -ForegroundColor Cyan

$iscc = Find-Iscc
if (-not $iscc) {
  if (-not $InstallInno) {
    throw 'Inno Setup 6 não encontrado. Instale-o ou rode com -InstallInno.'
  }
  Write-Host '== instalando o Inno Setup 6.7.4'
  $setup = Get-Pinned $InnoUrl $InnoExe $InnoSha256
  $p = Start-Process -FilePath $setup -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/ALLUSERS' -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "instalação do Inno Setup falhou (exit $($p.ExitCode))" }
  $iscc = Find-Iscc
  if (-not $iscc) { throw 'ISCC.exe não encontrado depois de instalar o Inno Setup' }
}
Write-Host "   ISCC: $iscc"

Write-Host '== preparando a pasta de trabalho'
Remove-Item -Recurse -Force $Staging -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $Staging | Out-Null
$app = Join-Path $Staging 'app'

# Pacote portátil: zip ou pasta (com chrome.exe na raiz ou numa subpasta).
$Portable = (Resolve-Path $Portable).Path
if ((Get-Item $Portable).PSIsContainer) {
  $src = $Portable
} else {
  $unz = Join-Path $Staging 'unzip'
  Expand-Archive -Path $Portable -DestinationPath $unz
  $src = $unz
}
$chrome = Get-ChildItem $src -Recurse -Filter chrome.exe -File | Select-Object -First 1
if (-not $chrome) { throw "chrome.exe não encontrado em $Portable" }
Copy-Item $chrome.Directory.FullName $app -Recurse
Remove-Item -Recurse -Force (Join-Path $Staging 'unzip') -ErrorAction SilentlyContinue

# Extensões sempre do repo (o pacote pode ser de uma versão anterior).
foreach ($e in 'goatai_ai', 'goatai_android', 'ublock_origin_lite') {
  $dst = Join-Path $app "extensions\$e"
  Remove-Item -Recurse -Force $dst -ErrorAction SilentlyContinue
  Copy-Item (Join-Path $Root "extensions\$e") $dst -Recurse
}
Get-ChildItem (Join-Path $app 'extensions') -Recurse -Directory -Filter '__pycache__' |
  Remove-Item -Recurse -Force

# uBO Lite (declarativeNetRequest) fica fora do Program Files: o Chrome grava
# e apaga <extensão>\_metadata a cada carregamento e, sem escrita na pasta da
# extensão, falha com "Internal error while parsing rules". O instalador o
# copia para %LOCALAPPDATA%\Goatai\extensions (ver goatai.iss).
$userext = Join-Path $Staging 'userext'
New-Item -ItemType Directory -Force $userext | Out-Null
Move-Item (Join-Path $app 'extensions\ublock_origin_lite') (Join-Path $userext 'ublock_origin_lite')

Write-Host "== Python embutido $PythonVersion"
$pyzip = Get-Pinned $PythonUrl $PythonZip $PythonSha256
$py = Join-Path $Staging 'python'
Expand-Archive -Path $pyzip -DestinationPath $py
# Na pasta do chrome.exe: o Goatai chama "python" para subir a ponte do
# painel Android e o Windows procura primeiro ao lado do executável. É o
# pythonw (sem console) com o nome python.exe; a biblioteca padrão fica em
# python\ (python314._pth aponta para lá).
$pyroot = Join-Path $Staging 'pyroot'
New-Item -ItemType Directory -Force $pyroot | Out-Null
Copy-Item (Join-Path $py 'pythonw.exe') (Join-Path $pyroot 'python.exe')
Copy-Item (Join-Path $py 'python314.dll') $pyroot
Set-Content -Path (Join-Path $pyroot 'python314._pth') -Value "python\python314.zip`r`npython`r`n" -Encoding ascii -NoNewline

$tools = Join-Path $Staging 'tools'
New-Item -ItemType Directory -Force $tools | Out-Null
Copy-Item (Join-Path $Installer 'android_setup.py') $tools

$welcome = Join-Path $Staging 'welcome'
New-Item -ItemType Directory -Force $welcome | Out-Null
Copy-Item (Join-Path $Installer 'welcome\index.html') $welcome
Copy-Item (Join-Path $Root 'branding\icons\product_logo_256.png') (Join-Path $welcome 'goatai.png')

Write-Host '== texto da licença do Android SDK (repositório do Google)'
$license = Join-Path $Staging 'android-sdk-license.txt'
& (Join-Path $py 'python.exe') (Join-Path $tools 'android_setup.py') --sdk $Staging --print-license |
  Set-Content -Path $license -Encoding utf8
if (-not (Test-Path $license) -or (Get-Item $license).Length -lt 1000) {
  throw 'não foi possível obter o texto da licença do Android SDK'
}

Write-Host '== compilando (ISCC)'
& $iscc "/DAppVersion=$version" "/DStaging=$Staging" "/DOutputDir=$OutDir" (Join-Path $Installer 'goatai.iss')
if ($LASTEXITCODE -ne 0) { throw "ISCC falhou (exit $LASTEXITCODE)" }

$exe = Join-Path $OutDir "Goatai-$version-setup.exe"
$hash = (Get-FileHash $exe -Algorithm SHA256).Hash
"$hash *Goatai-$version-setup.exe" | Set-Content -Path "$exe.sha256" -Encoding ascii
Write-Host ("Instalador: {0} ({1:N1} MB)" -f $exe, ((Get-Item $exe).Length / 1MB)) -ForegroundColor Green
Write-Host "SHA256: $hash"
