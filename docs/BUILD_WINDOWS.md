# Goatai — build no Windows

O Chromium **não compila de Linux para Windows**. Este é o caminho suportado:
um checkout no Windows, na mesma revisão usada no Linux, mais o patch do
Goatai (`branding/patches/goatai-branding.patch`).

## Requisitos

- Windows 10/11 x64 (build também funciona em ARM64, mas docs assumem x64)
- **Visual Studio 2026** (18.x) ou **2022** com o SDK **10.0.28000.0**
  - Desktop development with C++
  - MSVC v143/v145 (x64/x86)
  - Windows 11 SDK 10.0.28000.0 (a revisão do Chromium usa esse SDK;
    `build/vs_toolchain.py` valida `SDK_VERSION = '10.0.28000.0'`)
  - Debugging Tools for Windows (para símbolos)
- Git for Windows
- **150 GB livres** (NTFS), 16 GB de RAM (32 GB recomendado), 8+ núcleos
- Long paths habilitado (policy do Windows + `git config core.longpaths true`)
- Exclusões no Windows Defender para a pasta do checkout e `src\out`
  (build fica 2–3x mais rápido)
- Page file gerenciado pelo sistema (link do `chrome.exe` usa bastante RAM)

O `depot_tools` baixa o próprio Python/CIPD no primeiro bootstrap — não é
preciso instalar Python no sistema (o script roda `bootstrap\win_tools.bat`
quando `python3_bin_reldir.txt` ainda não existe).

## Passo a passo

```powershell
git clone https://github.com/hashfall/goatai-browser.git
cd goatai-browser

# 1) checkout do Chromium na revisão fixada + patch de branding
powershell -ExecutionPolicy Bypass -File .\scripts\windows\bootstrap.ps1

# 2) build (16 núcleos = máquina de 16 threads/32 GB)
powershell -ExecutionPolicy Bypass -File .\scripts\windows\build.ps1 -Jobs 16
```

O primeiro passo baixa ~30 GB (Chromium `--no-history`) e roda os hooks;
o build completo leva horas e gera ~40 GB em `src\out\Release`.

## Resultado

- Executável: `src\out\Release\chrome.exe`
- Extensões padrão: `src\out\Release\extensions\external_extensions.json`
  (uBlock Origin Lite, Tampermonkey, OpenCode Browse — instalam no primeiro
  uso do perfil, baixando da Web Store)
- Atalho de execução: `windows\goatai.cmd` (perfil em `.run\profile`,
  `--load-extension` das extensões **Goatai IA** e **Goatai Android**,
  `--disable-field-trial-config` e `--silent-debugger-extension-api`)
- Painel Android: a ponte (`extensions/goatai_android/bridge`) sobe sozinha com
  `python` do PATH e escuta em `127.0.0.1:27190`; para usar o aparelho
  instale o **adb** (Android SDK/Android Studio) ou defina `ANDROID_HOME`.
  Sem adb o painel mostra "adb não encontrado".

> No Windows o executável ainda se chama `chrome.exe` (o rename para
> `goatai.exe` foi feito só no Linux, para não quebrar chrome_elf/instalador).
> O produto, ícone, strings e janela são **Goatai**.

## Pacote portátil

```powershell
.\scripts\windows\package.ps1 -OutDir E:\Downloads
```

- Gera `Goatai-<versão>-win64\`, o `.zip` e o `.sha256` (usa 7-Zip se
  estiver instalado; senão `Compress-Archive`).
- Inclui o runtime (chrome.dll, paks, locales en-US/pt-BR/es,
  ANGLE/DXC/SwiftShader), as duas extensões unpacked, `Goatai.cmd`
  (perfil em `%LOCALAPPDATA%\Goatai\profile`) e `README.txt`.
- **`<versão>.manifest` é obrigatório**: ele registra `chrome_elf.dll` como
  assembly SxS; sem ele o Windows falha com "side-by-side configuration is
  incorrect". O script copia todos os `*.manifest` da raiz do build.
- Não é instalador e não leva PDB/objetos (o pacote fica ~430 MB, ~190 MB
  zipado).


## Revisão e patch

- Revisão do Chromium: `windows/CHROMIUM_REVISION`
  (`53b8c8040740a721de3f3bacab7af5467aff7dc6`)
- Patch: `branding/patches/goatai-branding.patch` (aplicado pelo bootstrap;
  se mudar o patch, rode `git -C src checkout .` antes de reaplicar)
- Ícones do Windows: o patch substitui
  `chrome/app/theme/chromium/win/chromium.ico` e `chromium_doc.ico`
  (gerados de `branding/icons/win/`), senão o `.exe` fica com o ícone do
  Chromium
- `windows/args.gn`: release sem PGO/LTO, H.264/AAC habilitados,
  `disable_fieldtrial_testing_config=true`, `dcheck_always_on=false`

## Detalhes que já quebraram (não remover)

- **`fetch --no-history`**: o `fetch` só aplica `--no-history` no clone.
  Trocar para a revisão fixa com `gclient sync --revision` faria o gclient
  buscar o **histórico inteiro** (dezenas de GB). O bootstrap faz um
  pré-`git fetch --depth=1 origin <revisão>` antes do sync; com o commit já
  presente, o gclient não busca nada.
- **`core.autocrlf=false`**: o patch é gerado com LF. Com o padrão do Git
  for Windows (CRLF no checkout) o `git apply` falha.
- **`$PSScriptRoot` no bloco `param()`**: no Windows PowerShell 5.1 ele vem
  vazio na avaliação do default. A revisão é lida no corpo do script.
- **Python do depot_tools**: sem `bootstrap\win_tools.bat` o `fetch` falha
  com `python3_bin_reldir.txt not found`.

## Alternativas e ajustes

- **Build mais rápido para desenvolver**: troque `is_component_build = false`
  por `true` em `windows/args.gn` (link incremental rápido, DLLs no out).
- **Mais paralelismo**: `-Jobs 16` (use núcleos-1 com 16 GB de RAM).
- **Atualizar**: `git pull`, depois rode o bootstrap de novo (ele sincroniza
  na revisão fixada) e o build.
- **Assinatura/instalador**: o binário sai sem assinatura Authenticode. Para
  distribuir, gere um instalador (`mini_installer`) e assine com um
  certificado de code signing.
