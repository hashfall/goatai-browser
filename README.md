# GoatAI Browser

**Versão atual: v0.8.0** — Chromium 160.0.8187.0

Navegador baseado no Chromium (upstream, sem histórico), com branding Goatai,
tema retrô vaporwave (cantos retos, bordas neon), abas verticais e
folders de pins com perfis de cor.

## Versão

- `VERSION` / tag git `v0.8.0`
- Commit de referência: o commit imediatamente anterior à tag

### v0.8.0

- **Goatai Sync (GitHub)**: login no navegador com a conta do GitHub
  (`chrome://goatai-sync` ou botão direito na barra de pastas → "Sync with
  GitHub..."). Favoritos, **pastas e pins** (com cor, ordem e ícone) e
  **grupos de abas salvos** ficam num repositório **privado** `goatai-sync`
  e sincronizam entre PCs: ao abrir, alguns segundos após cada mudança e a
  cada 3 minutos. Mudanças nos dois PCs são juntadas item a item; cada envio
  é um commit (histórico e volta de versões pelo GitHub). Grupo aberto nos
  dois PCs acompanha abas, título e cor. Abas soltas, histórico e chaves não
  são enviados; o token fica cifrado no perfil.

### v0.7.4

- **Pastas de pins**: os links dentro de uma pasta podem ser **reordenados
  arrastando** no dropdown (linha ciano mostra onde vão cair); os
  **favicons ficam salvos** no próprio pin no primeiro acesso (aparecem
  mesmo se o site redireciona ou o histórico é limpo); o painel de abas
  **fica expandido** enquanto o dropdown da pasta estiver aberto.
- **Goatai Android**: botão ⚙ no painel para ajustar CPUs (até 6), RAM e
  armazenamento do emulador; com ele ligado, salvar reinicia.
- **Windows**: instalador próprio (`build-installer.ps1`, Inno Setup) que
  instala o Goatai, prepara o Android SDK + o emulador `Goatai_Phone` com o
  adb no PATH e abre um guia de chaves de API e do AGENTS.md
  (`docs/BUILD_WINDOWS.md` → "Instalador").

### v0.7.3

- **Goatai Android: arrastar e soltar** arquivos do PC na tela do Android.
  Fotos, vídeos e outros arquivos vão para `Download` e aparecem na galeria;
  APKs são instalados. Progresso e resultado aparecem no painel.

### v0.7.2

- **NTP sem Doodles do Google**: o Doodle do dia (ex.: o de Natal) substituía
  o logo Goatai na nova guia quando o buscador padrão é o Google. A NTP não
  busca mais o Doodle; o logo Goatai aparece sempre.

### v0.7.1

- **Performance do Goatai Android**: o emulador iniciado pela ponte usa a GPU
  do computador (`-gpu host`) mesmo sem janela, com fallback para software.
  Antes o modo automático renderizava pela CPU (qemu a ~400%) e descartava o
  snapshot a cada boot; agora fica em ~50–70% de um núcleo e inicia em ~10 s.

### v0.7.0

- **Goatai Android**: nova extensão padrão (`extensions/goatai_android`) com
  painel nativo que mostra um emulador do Android Studio (ou aparelho via adb)
  dentro do navegador. Vídeo pelo **scrcpy-server 5.0.1 (H.264)** decodificado
  com **WebCodecs**; toque, rolagem, teclado (acentos via colar) e botões
  Voltar/Início/Recentes/volume/girar/energia. Liga e desliga AVDs sem janela.
- **Dock lateral**: IA e Android ficam **lado a lado** no side panel direito;
  cada botão da toolbar liga/desliga o seu painel, cada painel tem cabeçalho
  com fechar, e a largura da IA é preservada.
- **Ponte local** (`bridge/goatai_android_bridge.py`, só stdlib) iniciada
  pelo navegador ao abrir o painel; escuta em `127.0.0.1:27190`, só aceita a
  origem da extensão e encerra junto com o navegador (desliga o emulador que
  ela ligou).
- **Goatai IA 0.4.0**: ferramentas `android_*` (UI com refs, toque, digitar,
  swipe, teclas, apps, URL, shell, APK, screenshot) e skill `android`. Dump
  de UI próprio (`GoataiUiDump`) que funciona em telas com animação contínua.

### v0.6.6

- Sidebar vertical: removidos os botões **"Tab groups"** e **"Tab search"** do
  topo (combo `TabStripComboButton`), a pedido. Ficam só o botão de colapsar e
  o "+" de nova aba; `browser_view.cc` ganhou guarda para o combo ausente.

### v0.6.5

- **Performance de vídeo/render e clipboard (Linux)**: builds não-branded
  aplicam por padrão o `fieldtrial_testing_config` (estudos experimentais de
  teste), o que derrubava o render de páginas com vídeo (~1 fps no YouTube),
  quebrava o clipboard entre aplicativos e gerava flags V8 inexistentes em
  cada processo. Novo build **release non-component** (`out/Release`) com
  `disable_fieldtrial_testing_config=true` e `dcheck_always_on=false`
  (`scripts/build-release.sh`); launcher/atalho apontam para ele.
- Validado com cópia do perfil real: YouTube 1080p, **0 frames perdidos** em
  8 s, renderer ~15%, GPU ~9%; clipboard ok.

### v0.6.4

- **Vídeo com aceleração de hardware (VA-API) consertado no Linux/AMD**: no
  build component, os ponteiros dos stubs da libva eram internos e só a cópia
  de um dos DSOs era inicializada; ao destruir buffers de VP9/AV1 dentro do
  `libmedia_gpu.so`, o stub `vaDestroyBuffer` era NULL e **o processo GPU
  morria (SIGSEGV)**, caindo para decodificação por software (dav1d/libvpx) e
  travando o YouTube. Agora os ponteiros são globais e compartilhados; VP9 e
  AV1 fazem decode por hardware, sem crash e com muito menos CPU
  (`chrome://gpu` mostra "Video Decode: Hardware accelerated")

### v0.6.3

- Durante a animação de expansão/colapso da sidebar, os folders ficam com a
  altura congelada e as linhas se comprimem (ícones se sobrepõem), em vez de
  empurrar as abas para baixo; ao terminar, ocupam o espaço final em ordem

### v0.6.2

- Corrige o crash no fechamento que fazia aparecer "Restore pages? Chromium
  didn't shut down correctly" a cada vez (raw_ptr pendurado no
  `ToolbarAutoHideController`; agora observa o Widget e limpa no
  `OnWidgetDestroying`)

### v0.6.1

- Auto-hide não esconde/mexe no layout enquanto o botão do mouse está
  pressionado (drag de folder/aba, seleção de texto)
- Folder bar acompanha a expansão por hover: mostra folders + pins + "+" no
  hover e volta ao modo collapsed (1 ícone por linha) ao sair
- Reordenar folders por drag validado (antes/depois pelo lado do drop)

### v0.6.0

- Sidebar colapsada mostra 1 ícone de folder por linha que os folders ocupam
  (2 linhas → 2 ícones, 3 → 3, ...)
- Folders podem ser reordenados arrastando um sobre o outro (metade
  esquerda/direita insere antes/depois)

### v0.5.4

- Removido o botão "Customize Goatai" da New Tab Page

### v0.5.3

- Removido o "X" de fechar a janela no Linux; fechar fica por conta do
  gerenciador de janelas (niri) ou do atalho do sistema

### v0.5.2

- Auto-hide vira um deslize de verdade: a barra mantém a altura cheia e desce
  ou sobe (transform), com o conteúdo acompanhando (sem fade e sem esmagar)

### v0.5.1

- Auto-hide vira animação de "drawer": a barra recolhe/expande em 500 ms, sem
  fade de opacidade

### v0.5.0

- Toolbar desliza suavemente para fora/para dentro do topo (200 ms)
- Chave de API da IA agora fica salva no perfil (`chrome.storage.local`),
  persistindo entre reinícios
- Página fica por baixo da barra durante a animação (sem "salto" de layout)

### v0.4.0

- Toolbar com auto-hide estilo Zen: some quando a página está em foco e o
  mouse não está sobre ela
- Aparece ao encostar o mouse no topo (faixa de 4px), ao focar a omnibox e em
  atalhos como Ctrl+L/K/E/T, Alt+D e F6
- Fica visível enquanto menus, bolhas ou a própria barra estiverem em foco
- Desativado em fullscreen (o modo imersivo cuida da barra)

### v0.3.0

- Painel lateral direito **Goatai IA** com botão de toggle na toolbar
- Provedores: GPT (OpenAI), Gemini, DeepSeek e Claude (modelo editável)
- Chave de API salva no perfil (`chrome.storage.local`), sem logs
- A IA pode controlar o navegador: abrir/alternar/fechar abas, navegar,
  ler a página, clicar, digitar e rolar (toggle de permissão no painel)
- Painel é um side panel nativo que hospeda a página da extensão
  `extensions/goatai_ai` (carregada via `--load-extension`)

### v0.2.1

- App ID / WM_CLASS agora é **`goatai`** (X11 e Wayland), em minúsculas
- `CHROME_DESKTOP` padrão do binário passa a ser `goatai.desktop`
- `.desktop` com `StartupWMClass=goatai` para o agrupamento/janela corretos

### v0.2.0

- Tema retrô vaporwave: navy profundo, ciano neon e magenta
- Cantos retos em todo o navegador (Views, WebUI e páginas internas)
- Bordas/glow neon ciano na barra de endereço, chips, telhas e botões
- New Tab Page com grade ciano, gradiente magenta e busca escura quadrada
- Barra de endereço sem pill (foco retangular) e chips "AI Mode" quadrados
- Tema de cor do perfil não sobrescreve mais as superfícies da NTP
- Sidebar inicia expandida

### v0.1.1

- Corrige crash ao soltar aba no folder (dangling raw_ptr no chip de drag)
- Corrige drag com uma única aba (ramo "mover janela" retornava antes do drag)
- Mantém system DnD de aba desligado: nunca destaca para outra janela
- Dropdown do folder com favicon + nome + X alinhado
- Documenta que o drag de aba → folder funciona

### Funcionalidades em v0.1.0

- Branding Goatai (nome, ícones, strings, NTP, atalho `.desktop`)
- Tema roxo/rosa (toolbar, abas, NTP, Material)
- Abas verticais sempre ativas com expansão automática no hover
- Folders de pins na sidebar: cores, rename, remover, dropdown com favicon + X
- Drag & drop: pin → folder e aba → folder; sem destacar abas para nova janela
- Extensões padrão: OpenCode Browse, uBlock Origin Lite, Tampermonkey
- Perfil do projeto em `.run/profile`

## Estrutura

| Caminho            | Papel                                                        |
| ------------------ | ------------------------------------------------------------ |
| `src/`             | Checkout upstream do Chromium 160 (não editar à mão)         |
| `depot_tools/`     | Ferramentas oficiais (gn, autoninja, gclient)                |
| `scripts/build.sh` | Compila `chrome` no `out/Default`                            |
| `scripts/run.sh`   | Roda o binário com perfil isolado em `.run/profile`          |
| `branding/`        | Recursos de marca (ícone, nome, tema) — a definir            |

O Chromium em `src/` fica intocado; customizações do GoatAI entram como
patches e recursos próprios, para facilitar o rebase no upstream.

## Build

```bash
./scripts/build.sh          # incremental
./scripts/build.sh -j 12    # limita paralelismo
./scripts/run.sh            # abre o navegador
```

Configuração atual (`src/out/Default/args.gn`):

```gn
is_debug = false
is_component_build = true   # link incremental rápido
symbol_level = 1
blink_symbol_level = 1
chrome_pgo_phase = 0
proprietary_codecs = true   # H.264/AAC
ffmpeg_branding = "Chrome"
treat_warnings_as_errors = false
```

## Estado

- [x] depot_tools + checkout `--no-history`
- [x] hooks (`gclient runhooks`)
- [x] primeiro build do `chrome`
- [x] primeira execução validada (headless e headful no niri)
- [x] branding Goatai (nome, ícones 1x/2x, NTP, strings, `.info`)
- [x] tema roxo/rosa (frame, toolbar, abas, NTP, Material primary/secondary)
- [x] abas verticais estilo Zen/Arc (recolhida por padrão, expande no hover)
- [x] folders de pins no topo da sidebar (drag & drop para mover pins)
- [x] extensões padrão (OpenCode Browse, uBlock Origin Lite, Tampermonkey)
- [x] atalho `.desktop` + ícones no menu de aplicativos
- [ ] instalação empacotada (AppImage/deb)
- [ ] ajustes de UX do NTP (wallpaper / atalhos)

## Extensões padrão

`extensions/external_extensions.json` define as extensões pré-instaladas via
`external_update_url` (baixadas do Chrome Web Store no primeiro uso do perfil):

| Extensão | ID |
| --- | --- |
| OpenCode Browse | `mfnicocicmmlkpjnaffgihfjhdgjkdjg` |
| uBlock Origin Lite | `ddkiahejlhfcafbddmgiahcphecmpfh` |
| Tampermonkey | `dhdgffkkebhmkfjojejmpbldmpobfkfo` |

`scripts/install-extensions.sh` copia o JSON para
`src/out/Default/extensions/`, de onde o Chromium lê (`DIR_EXTERNAL_EXTENSIONS`).
`build.sh` e `run.sh` chamam esse script automaticamente.

Obs.: o uBlock Origin clássico é MV2 e o Chromium 160 o desabilita
(`ShouldDisableLegacyExtensions()`); a versão MV3 oficial é o uBlock Origin Lite.

## Atalho no menu

```bash
./scripts/install-desktop.sh
```

Instala `~/.local/share/applications/goatai.desktop` (nome **Goatai**, ícone
`goatai`, perfil `.run/profile`) e os PNGs em
`~/.local/share/icons/hicolor/*/apps/goatai.png`.

## Binário

O artefato principal é **`src/out/Default/goatai`**. Um symlink
`src/out/Default/chrome` aponta para ele por compatibilidade com
ferramentas/scripts do Chromium. `run.sh` e o atalho `.desktop` usam `goatai`.

## Comando e navegador padrão

- Comando: `goatai` (script em `~/.local/bin/goatai`, instalado manualmente)
- Associações: `goatai.desktop` é o padrão para `http`, `https`, `text/html` e
  `application/xhtml+xml` em `~/.config/mimeapps.list`
- Fish: `BROWSER=goatai` em `~/.config/fish/config.fish`

## Windows

O Chromium não compila de Linux para Windows. Para uma build nativa no
Windows, siga `docs/BUILD_WINDOWS.md` e use os scripts
`scripts/windows/bootstrap.ps1` e `scripts/windows/build.ps1`.

Depois do build, `scripts/windows/package.ps1` gera o pacote portátil e
`scripts/windows/build-installer.ps1 -Portable <zip>` monta o instalador
(`Goatai-<versão>-setup.exe`, Inno Setup) sem recompilar nada: instala o
Goatai, prepara o Android SDK + o emulador `Goatai_Phone` (adb no PATH) e
abre um guia de chaves de API e do AGENTS.md. Passo a passo em
`docs/BUILD_WINDOWS.md` → "Instalador".

## Tema retrô vaporwave

Tema embutido, quadrado e com bordas neon (não depende de extensão):

- Paleta navy profundo (`#0A0420`), ciano neon (`#05D9E8`) e magenta (`#FF2A6D`)
  em `goatai_color_mixer.cc`.
- Cantos retos em todo o navegador: `LayoutProvider` zera os raios do Views,
  `layout_constants.cc` zera abas/toolbar, e o WebUI compartilhado
  (`cr_shared_vars.css`) zera os raios das páginas internas.
- Barra de endereço da WebUI (`webui_toolbar/location_bar.css`) quadrada, com
  borda ciano permanente e glow; chips/botões da toolbar também quadrados.
- New Tab Page com grade ciano, gradiente magenta, busca escura com borda neon,
  telhas, chips e "Customize Goatai" quadrados.
- O tema de cor do perfil é ignorado nas superfícies da NTP (telhas, chips,
  composebox) para a paleta Goatai sempre valer.

Para voltar ao visual padrão, reverta o patch:
`git -C src checkout ...` ou reaplique a árvore limpa e rode
`scripts/apply-branding.sh`.

## Painel Goatai IA

O ícone de chat com sparkle na toolbar abre o painel lateral direito.

- **Provedores**: GPT, Gemini, DeepSeek e Claude. O nome do modelo é editável
  para acompanhar atualizações dos provedores.
- **Chave de API**: guardada no perfil em `chrome.storage.local` (disco),
  então permanece entre reinícios. Não vai para páginas visitadas nem para
  logs. A segurança depende do acesso ao seu usuário no sistema.
- **Controle do navegador**: com "Permitir que a IA controle o navegador"
  ligado, ela pode abrir/alternar/fechar abas, navegar, ler o texto da página,
  clicar por seletor ou texto, digitar e rolar. Desligue o toggle para usar
  apenas como chat.
- A extensão fica em `extensions/goatai_ai` e é carregada pelo `goatai`
  (`--load-extension`). O painel nativo apenas hospeda essa página; as
  requisições saem do processo da extensão.

## Toolbar com auto-hide

A barra superior desliza para fora do topo quando você está usando a página e o
mouse não está sobre ela (animação de 500 ms, sem fade). Para trazê-la de volta:

- encoste o mouse na borda superior da janela (faixa de 4px);
- use Ctrl+L / Ctrl+K / Ctrl+E / Ctrl+T, Alt+D ou F6.

Ela permanece visível enquanto a omnibox ou qualquer menu/bolha da barra
estiverem abertos, e também enquanto o mouse estiver sobre ela. Em fullscreen
o auto-hide é desligado (o modo imersivo do Chromium assume).

## AppImage (Linux)

```bash
./scripts/package-appimage.sh
```

Gera `dist/Goatai-<versão>-x86_64.AppImage` (~275 MB), com binário, libs
componentizadas, recursos, locales (en-US/pt-BR/es), extensões padrão e a
extensão Goatai IA. O perfil fica em `~/.config/goatai/profile` (ou
`GOATAI_USER_DATA_DIR`). Se não houver FUSE2:
`APPIMAGE_EXTRACT_AND_RUN=1 ./Goatai-...AppImage`.

> O AppImage **não é distribuído nas releases** deste repositório: o build usa
> codecs proprietários (H.264/AAC) e distribuir esse binário publicamente pode
> ter implicações de patente/licença. Gere localmente para uso próprio.

Detalhes: `docs/PACKAGING_APPIMAGE.md`.

## Licença

BSD 3-Clause — veja `LICENSE` e `NOTICE`. O Goatai é baseado no Chromium,
Copyright 2015 The Chromium Authors, também sob BSD 3-Clause. Componentes de
terceiros do Chromium mantêm suas próprias licenças (veja `about:credits` no
navegador e `src/third_party`).
