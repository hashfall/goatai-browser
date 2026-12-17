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
- Extensões do launcher: **Goatai IA**, **Goatai Android** e
  **uBlock Origin Lite** (`extensions\ublock_origin_lite`, carregado via
  `--load-extension`, funciona offline)
- `src\out\Release\extensions\external_extensions.json` é copiado, mas no
  Windows o Chromium **ignora** esse arquivo (só lê o registro do Windows);
  o caminho JSON vale para Linux/macOS
- Atalho de execução: `windows\goatai.cmd` (perfil em `.run\profile`,
  `--load-extension` das três extensões, `--disable-field-trial-config` e
  `--silent-debugger-extension-api`)
- Bloqueador: o uBlock Origin clássico é MV2 e não carrega nesta revisão do
  Chromium; o pacote embute o **uBlock Origin Lite** (MV3, CRX oficial da
  Web Store em `extensions/ublock_origin_lite`, sem o `_metadata`)
- Painel Android: a ponte (`extensions/goatai_android/bridge`) sobe sozinha com
  o `python` ao lado do `chrome.exe` (o instalador coloca um embutido) ou do
  PATH, e escuta em `127.0.0.1:27190`; usa o SDK de `ANDROID_HOME` ou
  `%LOCALAPPDATA%\Android\Sdk`. O instalador prepara tudo (ver
  [Instalador](#instalador)); sem adb o painel mostra "adb não encontrado".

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
  ANGLE/DXC/SwiftShader), as três extensões unpacked (IA, Android e
  uBlock Origin Lite), `Goatai.cmd`
  (perfil em `%LOCALAPPDATA%\Goatai\profile`) e `README.txt`.
- **`<versão>.manifest` é obrigatório**: ele registra `chrome_elf.dll` como
  assembly SxS; sem ele o Windows falha com "side-by-side configuration is
  incorrect". O script copia todos os `*.manifest` da raiz do build.
- Não é instalador e não leva PDB/objetos (o pacote fica ~430 MB, ~190 MB
  zipado).


## Instalador

O instalador (`Goatai-<versão>-setup.exe`) é montado **a partir do pacote
portátil**: não recompila o Chromium. Qualquer PC Windows com o pacote
portátil e internet consegue gerar o instalador; o PC de build só precisa
gerar o pacote.

### Pré-requisitos

- Windows 10/11 x64 com PowerShell 5.1 (já vem no Windows).
- Internet (o script baixa o Python embutido, o Inno Setup se faltar e o
  texto da licença do Android SDK).
- O repositório atualizado (`git pull`) — as extensões e o instalador vêm
  dele.
- O pacote portátil (`Goatai-<versão>-win64.zip` ou a pasta), gerado pelo
  `package.ps1` no PC de build (seção anterior).
- **Inno Setup 6**: se não estiver instalado, use `-InstallInno` (instala a
  6.7.4 conferindo o SHA-256; precisa de administrador). Pode também
  instalar à mão de <https://jrsoftware.org/isdl.php>.

### Passo a passo

```powershell
cd goatai-browser
git pull

# 1) pacote portátil (só no PC de build, depois do build.ps1)
powershell -ExecutionPolicy Bypass -File .\scripts\windows\package.ps1

# 2) instalador (em qualquer PC com o pacote)
powershell -ExecutionPolicy Bypass -File .\scripts\windows\build-installer.ps1 `
  -Portable dist\Goatai-0.7.3-win64.zip -InstallInno
```

- `-Portable` aceita o `.zip` ou a pasta do pacote.
- `-OutDir <pasta>` muda a saída (padrão `dist\`); `-Iscc <caminho>` aponta
  um `ISCC.exe` fora dos lugares padrão.
- Leva ~2 min (a compressão LZMA2 é a parte lenta).

Saída:

- `dist\Goatai-<versão>-setup.exe` (~155 MB) e `dist\Goatai-<versão>-setup.exe.sha256`
- `dist\installer-staging\` (pasta de trabalho; pode apagar)
- `dist\.cache\` (Python e Inno baixados; reaproveitados nos próximos builds)

A versão vem do arquivo `VERSION` do repositório.

### O que o script faz

1. Extrai o pacote portátil para `dist\installer-staging\app`.
2. Troca `extensions\goatai_ai` e `extensions\goatai_android` pelas do
   repositório (o pacote pode ser de uma versão anterior).
3. Baixa o **Python embutido 3.14.4** (SHA-256 fixo) e coloca o `pythonw`
   renomeado para `python.exe` (+ `python314.dll` e `python314._pth`) ao lado
   do `chrome.exe`: o Goatai chama `python` para subir a ponte do painel
   Android e o Windows procura primeiro na pasta do executável. O Python
   completo (com console) vai para `python\`.
4. Copia `installer\android_setup.py` e o guia `installer\welcome\`.
5. Extrai o texto oficial da licença do Android SDK (repositório do Google).
6. Compila `installer\goatai.iss` com o ISCC.

### O que o instalador faz no PC do usuário

1. Instala em `C:\Program Files\Goatai` (pasta fixa: o ID da extensão
   Goatai IA depende do caminho). Pede administrador.
2. Cria atalhos do usuário que instalou: menu Iniciar (Goatai, Guia do
   Goatai, Preparar Android) e, opcional, área de trabalho. Perfil em
   `%LOCALAPPDATA%\Goatai\profile`.
3. Se a opção **Preparar o Android** estiver marcada: mostra a licença do
   Android SDK (precisa aceitar), ativa a **Plataforma do Hipervisor do
   Windows** se estiver desligada (pede reinicialização no fim) e roda o
   `android_setup.py` numa janela de console com o progresso:
   - baixa do Google (~2,1 GB, 4 conexões) platform-tools, emulador estável e
     `system-images;android-35;google_apis_playstore;x86_64`, conferindo o
     SHA-1, em `%LOCALAPPDATA%\Android\Sdk`;
   - cria o AVD `Goatai_Phone`, define `ANDROID_HOME`/`ANDROID_SDK_ROOT` e
     põe `platform-tools` no PATH do usuário;
   - com a aceleração já ativa, faz o primeiro boot do emulador (snapshot).
4. No fim, abre o Goatai no guia de boas-vindas (chaves de API, AGENTS.md,
   Android, segurança).

O desinstalador remove o Goatai; o perfil e o Android SDK ficam.

### Testar

- Interativo: execute o `.exe` e siga o assistente.
- Silencioso (com log):

  ```powershell
  .\dist\Goatai-0.7.3-setup.exe /VERYSILENT /TASKS="android,whpx,desktopicon" /ACCEPTSDKLICENSE=yes /LOG="install.log"
  ```

  Sem `/ACCEPTSDKLICENSE=yes` a etapa do Android é pulada (a licença não foi
  aceita). Tarefas: `android`, `whpx` (só aparece se o hipervisor estiver
  desligado), `desktopicon`.
- Conferir depois: `adb version` num terminal novo, Menu Iniciar → Goatai,
  botão de celular do Goatai → **Ligar Goatai_Phone**.
- Log da ponte: `%USERPROFILE%\.local\share\goatai\android\bridge.log`.
- Para refazer só o Android: Menu Iniciar → Goatai → **Preparar Android**.

### Problemas conhecidos (já tratados nos scripts)

- `goatai.iss` e `build-installer.ps1` estão em **UTF-8 com BOM**: o Inno e o
  PowerShell 5.1 leem arquivo sem BOM como ANSI e os acentos quebram. Ao
  editar, mantenha o BOM.
- `#define` do ISPP usa **aspas simples** (com aspas duplas os `""` viram `"`
  e o ISCC acusa "Mismatched or misplaced quotes").
- Compressão `lzma2/ultra64` com várias threads estoura a memória do ISCC
  (32 bits): usamos `lzma2/max` + `LZMAUseSeparateProcess=yes`.
- `tempfile.mkdtemp` (Python 3.13+) cria pasta com ACL só do dono; rodando
  elevado, o SDK ficava inacessível para o usuário ("adb não encontrado").
  O `android_setup.py` cria as pastas com `os.makedirs` e faz
  `icacls /reset` no SDK.
- A extensão unpacked com `declarativeNetRequest` (uBO Lite) grava os
  rulesets indexados em `<extensão>/_metadata/generated_indexed_rulesets`;
  em `Program Files` o usuário não escreve e o Chrome acusa
  "ublock-filters.json: Internal error while parsing rules" (o erro é de
  escrita, não de parse). Dar escrita só no `_metadata` não basta: a cada
  carregamento o Chrome apaga o `_metadata` vazio (`MaybeCleanupMetadataFolder`)
  e recusa arquivos extras nele. Por isso o instalador põe o uBO Lite em
  `%LOCALAPPDATA%\Goatai\extensions\ublock_origin_lite` (por usuário, como o
  perfil); o `--load-extension` dos atalhos aponta para lá.
- Sem assinatura de código: o SmartScreen mostra "editor desconhecido"
  (Mais informações → Executar assim mesmo).
- Numa VM, o emulador Android precisa de virtualização aninhada e costuma não
  iniciar; o resto do instalador funciona.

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
