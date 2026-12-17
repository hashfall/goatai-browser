# Goatai — contexto e regras do projeto

Registro de tudo que foi decidido/implementado para continuar o trabalho sem
redescobrir o contexto.

## Visão geral

- **Goatai** é um fork do Chromium **160.0.8187.0** (upstream não-branded),
  com identidade própria, tema retrô vaporwave, abas verticais, folders de
  pins, painel de IA e auto-hide da toolbar.
- Repositório: `https://github.com/hashfall/goatai-browser` (privado).
- Versão atual: **0.7.4** (`VERSION`), tag `v0.7.4`.
- Revisão do Chromium: `53b8c80407` (`windows/CHROMIUM_REVISION`).
- Commits do projeto: identidade `Goatai <dev@goatai.local>` via
  `git -c user.name=Goatai -c user.email=dev@goatai.local commit`.

## Perfil oficial (regra crítica)

`.run/profile` é o **perfil oficial** do usuário (histórico, abas, bookmarks,
extensões, chaves). **Nunca** apague, mova, limpe, renomeie ou sobrescreva
esse diretório nem partes dele (`Default/Preferences`, `Bookmarks`, `History`,
`Local Extension Settings`, etc.).

- Testes: use perfil novo em `/tmp/opencode/<nome>` ou uma cópia
  (`cp -a .run/profile /tmp/opencode/<nome>`); nunca o perfil real.
- Abrir o perfil real só para observar/screenshot, sem alterar estado.
- `--load-extension` e flags de teste podem ser usados no perfil real; reset
  não.

## Estrutura do repositório

```
src/                  checkout do Chromium (NÃO vai pro git; 29 GB)
depot_tools/          ferramentas (gn, autoninja, gclient)
scripts/              build.sh, run.sh, install-*.sh, package-appimage.sh
scripts/windows/      bootstrap.ps1, build.ps1
branding/             patch completo + recursos de marca
branding/patches/goatai-branding.patch
extensions/           external_extensions.json + goatai_ai/ (IA) + goatai_android/ (Android)
windows/              args.gn, CHROMIUM_REVISION, goatai.cmd
docs/                 BUILD_WINDOWS.md, PACKAGING_APPIMAGE.md
dist/                 AppImage/tools (gitignored)
.run/profile/         perfil oficial do usuário (gitignored)
```

## Build (Linux)

```bash
./scripts/build.sh          # autoninja chrome (paralelismo padrão)
./scripts/build.sh -j 8     # use -j 8: a máquina já crashou com carga alta
```

- `out/Default` é o build de **desenvolvimento (component)**
  (`is_component_build=true`), com `symbol_level=1`, `chrome_pgo_phase=0`,
  codecs proprietários (H.264/AAC).
- **Build de uso real (release)**: `./scripts/build-release.sh` gera
  `out/Release` **non-component** com `disable_fieldtrial_testing_config=true`
  e `dcheck_always_on=false`. É o binário usado pelo launcher/atalho
  (`src/out/Release/goatai`). Ver "Vídeo / VA-API" para o porquê.
- Binário: `src/out/Default/goatai` (~754 MB, sem strip). `chrome` é symlink.
- O script cria o symlink e roda `scripts/install-extensions.sh`.
- Build incremental típico: 1–3 min; link completo pode passar de 10 min.
- Antes de concluir qualquer mudança: compilar e testar (regra global).

## Execução / desktop

- `~/.local/bin/goatai`:
  ```bash
  exec .../src/out/Default/goatai \
    --load-extension=.../extensions/goatai_ai \
    --user-data-dir=.../.run/profile \
    --no-first-run --no-default-browser-check "$@"
  ```
- Atalho: `~/.local/share/applications/goatai.desktop` (`scripts/install-desktop.sh`),
  `StartupWMClass=goatai`, `MimeType` de browser.
- Padrão para `http`, `https`, `text/html`, `application/xhtml+xml` via
  `~/.config/mimeapps.list`; fish tem `BROWSER=goatai`.
- App ID/WM_CLASS: `goatai` (X11 e Wayland). `CHROME_DESKTOP` padrão do
  binário é `goatai.desktop`.

## Branding, patch e versionamento

Toda customização vive em `src/` e é publicada como patch:

```bash
# após editar src/ (incluindo arquivos novos):
git -C src add -N <arquivos novos>       # senão o git diff não os inclui
git -C src diff --binary -p > branding/patches/goatai-branding.patch
git -C src apply --reverse --check ../branding/patches/goatai-branding.patch
```

- `scripts/apply-branding.sh` reaplica o patch numa árvore limpa.
- **Arquivos novos precisam de `git add -N`** antes de gerar o patch (já
  esquecemos isso uma vez; o patch ficou sem o drag chip).
- Versão: `VERSION` + tag anotada + release (`gh release create`), com
  changelog no README. Tags existentes: v0.1.0, v0.1.1, v0.2.0, v0.2.1,
  v0.3.0, v0.4.0, v0.5.0–v0.5.4, v0.6.x, v0.7.0, v0.7.1, v0.7.2, v0.7.3, v0.7.4.
- Commits no repo raiz; `src/` nunca é commitado.

## Funcionalidades implementadas

### Marca
- Nome **Goatai**, ícones/strings, NTP, `.desktop`.
- Binário `goatai` (`_chrome_output_name` em `chrome/BUILD.gn`); corrigir
  `chrome_symbols`/`section_embedded` para o novo nome.
- `product_logo*`, `goatai_logo.png` na NTP.

### Tema vaporwave (`chrome/browser/ui/color/goatai_color_mixer.cc`)
- Navy `#0A0420`, ciano `#05D9E8`, magenta `#FF2A6D`.
- Cantos retos em Views (`ui/views/layout/layout_provider.cc`,
  `chrome/browser/ui/layout_constants.cc`) e WebUI
  (`ui/webui/resources/cr_elements/cr_shared_vars.css`).
- Barra de endereço quadrada + borda/glow ciano (WebUI
  `webui_toolbar/location_bar.css`, foco retangular em
  `location_bar_view.cc`), chips `AI Mode` quadrados, telhas/chips da NTP.
- NTP com grade ciano, gradiente magenta, searchbox escura e sem o botão
  "Customize Goatai" (`ntp-customize-buttons { display: none !important; }`
  no bloco Goatai de `new_tab_page/app.css`).
- NTP **sem Doodles do Google**: `new_tab_page/logo.ts` não chama
  `getDoodle()` (o Doodle do dia substituía o logo Goatai quando o buscador
  é o Google; de quebra, a NTP não faz essa requisição).

### Abas verticais e folders
- Abas verticais e auto-expansão (`vertical_tab_strip_*`).
- Folders de pins no topo da sidebar:
  `chrome/browser/ui/views/frame/vertical_tab_strip_folder_bar.{cc,h}`;
  cores, rename, remover, dropdown com favicon+nome+X.
- Drag: pin/aba → folder; nunca destacar para nova janela. System DnD de aba
  desligado; chip de drag em `goatai_tab_drag_chip.{cc,h}` (usa
  `views::ViewTracker`, não `raw_ptr`).
- Reordenar folders: arraste um folder sobre outro (lado esquerdo insere
  antes, direito depois). Implementado em `GoataiFolderTile::GetDropCallback`
  + `BookmarkModel::Move`.
- Reordenar **links dentro do folder**: no dropdown (`FolderPinList` +
  `FolderPinRow`), segurar e arrastar uma linha mostra uma linha ciano no
  ponto de inserção; ao soltar, `BookmarkModel::Move` no folder e as linhas
  são reordenadas sem fechar o dropdown (arrasto interno por eventos de
  mouse, sem DnD do sistema). Clique simples continua abrindo o link.
- Com o dropdown de um folder aberto, o painel de abas **fica expandido**
  (senão, com expand-on-hover, recolhia quando o mouse ia para o popup):
  `SetFolderPopupOpen()` segura um `kKeepExpanded` lock na própria barra
  (`popup_lock_`), solto quando o popup fecha e no `OnWidgetDestroying` da
  janela (o lock guarda `raw_ptr` para a região das abas; não deixar no
  popup, que pode sobreviver à região).
- **Favicons persistentes nos pins**: o favicon fica salvo na meta info do
  pin (`goatai.favicon` = `"<escala>:<PNG base64>"`, guarda o 2x se houver),
  então aparece mesmo se o site redireciona (o banco de favicons indexa a URL
  final, não a do pin) ou se o histórico for limpo. Fontes: a aba aberta pelo
  pin (`GoataiPinFaviconWatcher`, `FaviconDriverObserver`; só o **primeiro**
  ícone, porque sites como o WhatsApp trocam o ícone com contadores) e o
  `BookmarkNodeFaviconChanged` do modelo. Leitura via
  `VerticalTabStripFolderBar::GetPinFavicon()` (modelo → meta, com cache).
- `src/` local precisa estar igual ao patch do repo antes de regerar o patch
  no Linux: o patch tem trechos só do Windows (`chromium{,_doc}.ico`) que o
  `src/` do Linux não tem; ao regerar, preservar esses trechos (e os blocos
  binários dos PNGs, que mudam de codificação à toa) do patch atual.
- Sidebar collapsed: o folder bar mostra **1 ícone por linha** que os folders
  ocupariam expandidos (2 rows → 2 ícones, etc.), usando a largura uncollapsed
  para calcular `per_row`.
- O folder bar acompanha o **hover**: `UpdateFolderBarCollapseState()` usa
  `controller_collapsed && !is_expanded_on_hover_`; no hover mostra
  folders+pins+"+", e volta ao collapsed ao sair (sem sumir).
- O topo da sidebar vertical **não tem** os botões "Tab groups"/"Tab search":
  o `TabStripComboButton` foi removido em
  `vertical_tab_strip_top_container.cc` (combo nulo) e `browser_view.cc`
  (TabSearchBubbleHost) ganhou guarda para o combo ausente. Ficam só o
  colapsar e o "+" de nova aba.
- Durante a animação de largura (`BeginWidthAnimation`/`EndWidthAnimation`),
  o folder bar congela a altura de partida e comprime as linhas
  (`row_step`) para os ícones se sobreporem sem empurrar as abas; ao terminar,
  a altura final é aplicada.
- O auto-hide é congelado enquanto o botão esquerdo está pressionado/drag:
  `mouse_button_down_` no `ToolbarAutoHideController` (press/release/move com
  `EF_LEFT_MOUSE_BUTTON`); evita esconder a barra no meio do DnD.
- `ToolbarAutoHideController` é `views::WidgetObserver`: no
  `OnWidgetDestroying` chama `Shutdown()` (remove o focus listener, destrói o
  EventMonitor e zera os `raw_ptr`), senão o destrutor liberava `raw_ptr`
  pendurado e o Chromium abortava no fechamento ("Restore pages?").
- Correções de crash/drag em `tab_drag_controller.cc`.

### Auto-hide da toolbar (estilo drawer)
- `chrome/browser/ui/views/frame/toolbar_auto_hide.{cc,h}` (dono:
  `BrowserView`), criado em `BrowserView::AddedToWidget`.
- Comportamento:
  - esconde quando a página está em foco e o mouse não está na barra;
  - revela ao encostar o mouse no topo (faixa de 4 px), ou com
    **Ctrl+L/K/E/T, Alt+D, F6**;
  - fica visível com omnibox/menus/bolhas abertos (foco fora do conteúdo);
  - desligado em fullscreen (ImmersiveMode cuida).
- Animação: **500 ms**, sem fade. A barra mantém a altura cheia e desliza via
  `transform` (layer), enquanto o conteúdo acompanha via
  `BrowserView::SetToolbarAutoHideHeight()` e o layout
  `browser_view_tabbed_layout_impl.cc`.
- `BrowserView::IsToolbarVisible()` inclui `toolbar_->GetVisible()` para o
  layout recolher o espaço.
- O `CustomCornersBackground` exige layer com
  `SetFillsBoundsOpaquely(false)`.
- A ação `kActionSidePanelShowGoataiChat`/`kGoataiChat` vem da WebUI toolbar
  fixada; a entrada é registrada no startup em
  `browser_window_features.cc` (a ação não registra sozinha).
- O clique da ação WebUI dispara `Toggle` duas vezes (press/release);
  debounce de 500 ms em `SidePanelCoordinator::Toggle` para
  `kGoataiChat`.

### Moldura
- Sem o "X" de fechar a janela no Linux:
  `opaque_browser_frame_view_layout.cc` (`kClose` → `HideButton` em Linux).
  Fechar fica com o niri/atalho do sistema.

## Painel Goatai IA

- Botão de chat com sparkle na toolbar (ação fixada) abre o **side panel
  nativo** direito.
- O painel nativo (`views::WebView` + `SidePanelEntry kGoataiChat`) hospeda a
  página da extensão `extensions/goatai_ai`, porque `chrome.send` não funciona
  em WebUI TopChrome/WebView; a página de extensão tem APIs completas.
- Provedores: GPT (OpenAI), Gemini, DeepSeek, Claude; modelo editável.
- Chave: `chrome.storage.local` (disco, persiste). Não vai para páginas nem
  logs; requisições partem da extensão. (Existe um backend nativo com OSCrypt
  em `chrome/browser/ui/webui/goatai_chat/`, mas o painel usa a extensão.)
- Agente de navegação (extensão 0.3.0+; 0.4.0 com `android_*`), **sem limite de etapas** (limite
  opcional nas configurações; botão ■ para parar):
  - `agent/base.md`: regras fixas (ciclo observar→agir→verificar, segurança,
    `ask_user` para senha/2FA/CAPTCHA/pagamento). `skills/*.md`: SIGA
    (GeneXus), Instagram, X, TikTok — ativadas pelo domínio da aba ou por
    palavras do pedido.
  - AGENTS.md do usuário: carregado/editado nas configurações
    (`goatai.agents` no storage), complementa as regras fixas.
  - `tools.js`: `snapshot` com refs (`e12`, `f<frameId>e7` em iframes),
    `read_page` paginado, `screenshot` (visão), `click`/`hover`/`type`/`press`
    via **chrome.debugger (CDP, eventos isTrusted)** com fallback JS,
    `select`, `scroll` (detecta contêiner rolável), `wait_for`, `run_js`,
    abas. Espera de carregamento + DOM quieto após ações; detecta novas abas,
    modais e obstrução de clique. `type` recusa `input[type=password]`.
  - Histórico compactado (resultados antigos resumidos, só a última captura).
  - Launchers passam `--silent-debugger-extension-api` (sem infobar do CDP).
- A extensão é copiada pelo AppRun para um caminho fixo
  (`~/.config/goatai/extensions/goatai_ai`) porque o ID de extensão unpacked
  depende do caminho; sem isso a chave salva se perderia.
- Arquivos: `extensions/goatai_ai/{manifest.json,panel.html,panel.css,panel.js}`.

## Goatai Sync (GitHub)

- Sincroniza **todos os favoritos** (barra, outros, celular; inclui as pastas
  e pins do Goatai com `goatai.color`/`goatai.favicon`) e os **grupos de abas
  salvos** com um repo **privado** `goatai-sync` do usuário (arquivo
  `sync.json`, um commit por envio). Abas soltas, histórico e chaves não vão.
- Página `chrome://goatai-sync` (login, status, "Sincronizar agora", sair,
  Client ID, nome do repo, token pessoal); atalho no menu de contexto da barra
  de pastas ("Sync with GitHub...").
- Código: `chrome/browser/goatai_sync/` (serviço `KeyedService` + factory,
  merge em `goatai_sync_merge.cc`), WebUI em
  `chrome/browser/ui/webui/goatai_sync/` + `resources/goatai_sync/`.
  Constante do host fica local no `.cc` (não em `webui_url_constants.h`, que
  recompila metade do browser).
- Login: device flow do GitHub (escopo `repo`). Precisa do **Client ID de um
  OAuth App** com "Enable Device Flow": `Ov23ctyHFKJPkB13Lj2k`, embutido em
  `kBuiltinClientId` (`goatai_sync_prefs.h`; público, não é segredo). A página
  aceita outro Client ID ou um token pessoal. Token cifrado com OSCrypt no pref `goatai.sync.token`.
- Merge 3-way por item com a base em `<perfil>/Goatai Sync.json` (base,
  aliases, sha, etag): lado que mudou vence; os dois mudaram → local vence;
  apagado de um lado e editado do outro → mantém. Listas de filhos mescladas
  por vizinho; ciclos/órfãos vão para "Outros favoritos". 1ª sync de um PC casa
  itens equivalentes (mesma pasta/tipo/título/URL; grupos pelo título) via
  aliases, para não duplicar a "Goatai Pins". Títulos de abas dos grupos não
  contam como mudança (contadores mudam sozinhos).
- Grupos: `components/saved_tab_groups/public/goatai_tab_group_sync.h`
  (implementado em `tab_group_sync_service_impl.cc`): grava como mudança local
  (persiste) e, se o grupo estiver aberto, dispara `HandleTabGroupUpdated/
  Removed(REMOTE)` para a janela abrir/fechar/navegar abas.
- Quando sincroniza: ao abrir (4 s), 8 s após mudança local (só se diferir da
  base), a cada 3 min (GET condicional com ETag → 304). Conflito no PUT
  (409/422) → baixa de novo e refaz o merge (até 4 tentativas). Recusa repo
  público.
- Teste sem GitHub: `--goatai-sync-api-base=` e `--goatai-sync-oauth-base=`
  apontam para um servidor falso; validado com 2–3 perfis headless (dedupe da
  Goatai Pins, edições concorrentes, exclusão, grupo aberto nos dois PCs
  recebendo aba/cor/título, exclusão fechando o grupo do outro PC).

## Painel Goatai Android

- Extensão `extensions/goatai_android` (ID fixo
  `mapfbhmcmmlkkhlmelcnodkdkpjpecia` pela `key` do manifest; não depende do
  caminho). Carregada por `--load-extension=<goatai_ai>,<goatai_android>`.
- **Dock**: a entrada `kGoataiChat` virou um dock com dois painéis lado a lado
  (`goatai_chat_side_panel_web_view.cc`): `GoataiDockController` (dono: a
  própria `SidePanelEntry`, via propriedade owned) guarda quais painéis estão
  abertos e ajusta a largura (`SidePanel::SetPanelWidth`; Android fixo em
  400 px, IA flexível; ao esconder grava no pref só a largura da IA). Header
  nativo do side panel desligado; cada painel tem o próprio cabeçalho com X.
- Ação da toolbar do Android: ID **dinâmico** (`GoataiAndroidActionId()`,
  `ActionIdMap::CreateActionId`) para não mexer em `chrome_action_id.h` (que
  recompilaria quase todo o browser). Destaque dos botões feito pelo dock
  (`PinnedToolbarActions::UpdateActionState`).
- Ao abrir o painel Android o navegador sobe a ponte
  `bridge/goatai_android_bridge.py --watch-parent` (Python stdlib, porta
  `127.0.0.1:27190`, log em `~/.local/share/goatai/android/bridge.log`). Ela
  só aceita WebSocket com Origin da extensão; sai quando o navegador morre e
  desliga o emulador que ela própria ligou.
- Vídeo: scrcpy-server **5.0.1** (baixado com SHA-256 fixo para
  `~/.local/share/goatai/android/` ou `/usr/share/scrcpy/scrcpy-server`).
  O protocolo do scrcpy muda a cada versão: ao atualizar, conferir
  `doc/develop.md` e `ControlMessageReader.java` da tag. Os metadados do
  aparelho só chegam depois que **todos** os sockets conectam.
- Dump de UI: `bridge/goatai-uidump.jar` (fonte em `bridge/uidump/`,
  `build.sh` recompila com javac+d8). O `uiautomator dump` padrão falha
  ("could not get idle state") em telas com animação contínua.
- Goatai IA → Android: `chrome.runtime.sendMessage(<id android>)`; o service
  worker da Goatai Android só atende a extensão chamada "Goatai IA".
- Emulador iniciado pela ponte usa `-gpu host` (Radeon 680M via RADV/
  radeonsi mesmo com `-no-window`), com fallback `swiftshader_indirect`
  (`GOATAI_ANDROID_GPU` muda o modo). O `auto` sem janela caía em software
  (llvmpipe): qemu a ~400% de CPU e snapshot invalidado a cada boot (boot do
  zero). Com host: ~50–70% e boot por snapshot em ~10 s.
- **Arrastar e soltar** arquivos na tela do Android: o painel envia em
  pedaços de 1 MiB (`upload_begin/chunk/end`) e a ponte grava em
  `~/.local/share/goatai/android/uploads/`; `.apk` → `adb install -r -t` (o
  temporário mantém a extensão, senão o adb recusa); outros →
  `/sdcard/Download/` + indexação no MediaStore (SCAN_FILE do scrcpy ou
  broadcast), então fotos/vídeos aparecem na galeria.
- **Ajustes do emulador (⚙ no painel)**: CPUs, RAM e armazenamento do AVD
  (`hw.cpu.ncore`, `hw.ramSize`, `disk.dataPartition.size` no `config.ini`,
  achado pelo `path=` do `<nome>.ini`: um AVD renomeado no Android Studio
  mantém a pasta antiga). Comandos da ponte `avd_config`, `avd_config_set` e
  `restart_emulator`. Limites: CPUs até **6** (o emulador ignora acima:
  "does not support more than 6 cores"), RAM até 75% da máquina (deixando ≥4
  GB), armazenamento 2–512 GB; diminuir exige "apagar dados" (flag em
  `~/.local/share/goatai/android/wipe-<avd>` → `-wipe-data` no próximo boot).
  Com o emulador ligado, salvar reinicia. VRAM não é ajustável (`-gpu host`
  usa a GPU do computador). Mudar o hardware invalida o snapshot rápido
  (próximo boot é completo).
- `--parent-pid <pid>` na ponte: vigia outro processo (útil para trocar a
  ponte de um navegador já aberto sem reiniciá-lo).
- Teste: `--goatai-open-android` (e `--goatai-open-chat`) abrem o dock no
  startup.
- Extensões não podem ter arquivos começando com `_` (ex.: `__pycache__`):
  o Chrome recusa carregar.

## AppImage (Linux)

```bash
./scripts/package-appimage.sh
```

- Saída: `dist/Goatai-<versão>-x86_64.AppImage` (~275 MB).
- Inclui binário, `.so` componentizadas, `.pak`, `icudtl.dat`, snapshots,
  `resources/`, `hyphen-data/`, locales en-US/pt-BR/es, extensões padrão e a
  Goatai IA.
- `strip` só nas cópias; originais intactos.
- Perfil: `~/.config/goatai/profile` (`GOATAI_USER_DATA_DIR` para outro).
- `AppRun` passa `--disable-setuid-sandbox` (namespace sandbox).
- Sem FUSE2: `APPIMAGE_EXTRACT_AND_RUN=1`.
- **Não** anexar AppImage às releases públicas: codecs proprietários
  (H.264/AAC). O pacote é para uso local; detalhes em
  `docs/PACKAGING_APPIMAGE.md`.

## Windows

- **Não** compila de Linux; precisa de Windows real. Validado em 2026-12 com
  Windows 11 (26200), **VS 2026 (18.11)** + **SDK 10.0.28000.0**,
  16 threads / 32 GB, `-Jobs 16`. (Chromium 160 lista VS 2026 em
  `build/vs_toolchain.py`; VS 2022 com o SDK 28000 também serve.)
- `docs/BUILD_WINDOWS.md`; `scripts/windows/bootstrap.ps1` (fetch na revisão
  fixa + patch) e `build.ps1` (gn/ninja + extensões).
- `windows/args.gn` release **não-componente**, sem PGO/LTO. No Windows o
  binário real é `chrome.dll` (~340 MB) + `chrome.exe` (stub de 3 MB).
- Execução: `windows\goatai.cmd` (perfil `.run\profile`, as três extensões
  via `--load-extension` — IA, Android e uBlock Origin Lite —,
  `--disable-field-trial-config` e `--silent-debugger-extension-api`).
- **Controles da janela no Windows**: os botões nativos
  (`BrowserCaptionButtonContainer` da moldura) ficam escondidos e sem tamanho
  em janelas normais (`BrowserFrameViewWin::LayoutCaptionButtons`); com o
  auto-hide eles ficavam por trás do conteúdo e paravam de responder. No lugar,
  `chrome/browser/ui/views/toolbar/goatai_window_controls.{cc,h}` desenha
  minimizar/maximizar-restaurar/fechar no fim da toolbar (deslizam com ela;
  fechar com hover magenta). `BrowserView::NonClientHitTest` devolve
  `HTMINBUTTON`/`HTMAXBUTTON`/`HTCLOSE` sobre eles (HTMAXBUTTON mantém o Snap
  Layouts do Windows 11). Popups/apps continuam com os botões nativos.
- No Windows o exe ainda é `chrome.exe` (rename só no Linux para não quebrar
  chrome_elf/instalador).
- Armadilhas do caminho Windows (já corrigidas nos scripts):
  - `depot_tools` precisa do `bootstrap\win_tools.bat` (Python/CIPD próprio);
    sem isso o `fetch` falha com `python3_bin_reldir.txt not found`.
  - `gclient sync --revision` busca o **histórico inteiro**; o bootstrap faz
    `git fetch --depth=1 origin <revisão>` antes.
  - `core.autocrlf=false` no checkout do Chromium (patch é LF).
  - O patch do branding já esteve commitado em **CRLF** e o `git apply`
    falhava nos binários; hoje é LF e validado com `--reverse --check`.
  - `$PSScriptRoot` vem vazio no bloco `param()` do PowerShell 5.1.
  - Ícones do Windows em `branding/icons/win/` substituem
    `chrome/app/theme/chromium/win/chromium{,_doc}.ico`.
- Validado: NTP/tema/abas verticais, painel IA (extensão carregada), páginas
  web e fechamento limpo (sem processos órfãos). Copyright do RC usa ano
  literal (o RC do Windows não expande `@LASTCHANGE_YEAR@`).
- Pacote portátil: `scripts/windows/package.ps1` gera pasta + zip + sha256
  (runtime, locales en-US/pt-BR/es, as três extensões e `Goatai.cmd`).
  Inclui o `<versão>.manifest` SxS (registra `chrome_elf.dll`); sem ele o
  Windows dá "side-by-side configuration is incorrect".
- **Instalador próprio (Inno Setup 6.7.4)**: `scripts/windows/build-installer.ps1
  -Portable <zip do package.ps1> [-InstallInno]` gera
  `dist\Goatai-<versão>-setup.exe` (~154 MB) **sem recompilar o Chromium**
  (usa o pacote portátil; as extensões são trocadas pelas do repo). Arquivos
  em `scripts/windows/installer/` (`goatai.iss`, `android_setup.py`,
  `welcome/index.html`). O que ele faz:
  - instala em `C:\Program Files\Goatai` (pasta fixa: o ID da Goatai IA
    depende do caminho), atalhos do usuário (perfil em
    `%LOCALAPPDATA%\Goatai\profile`), desinstalador;
  - Python embutido 3.14.4 (SHA-256 fixo): o `pythonw` renomeado para
    `python.exe` + `python314.dll`/`._pth` ficam **ao lado do chrome.exe**
    (o Goatai chama `python` e o Windows procura primeiro na pasta do
    executável), sem mexer no PATH do sistema e sem janela de console; o
    Python completo (com console) fica em `python\`;
  - página com o texto oficial da **licença do Android SDK** (tirado do
    `repository2-4.xml`) e caixa "Aceito"; silencioso exige
    `/ACCEPTSDKLICENSE=yes`;
  - ativa a **Plataforma do Hipervisor** (WHPX) se estiver desligada e pede
    reinicialização;
  - `android_setup.py` (sem Java/sdkmanager): lê os índices do Google,
    baixa platform-tools, emulador estável e
    `system-images;android-35;google_apis_playstore;x86_64` (~2,1 GB, 4
    conexões com Range: o CDN limita ~0,4 MB/s por conexão), confere SHA-1,
    grava `package.xml` e `licenses/`, cria o AVD `Goatai_Phone`, define
    `ANDROID_HOME`/`ANDROID_SDK_ROOT` e põe `platform-tools` no PATH do
    usuário; com WHPX já ativo faz o primeiro boot (snapshot);
  - abre o Goatai no guia `welcome/index.html` (chaves de API de cada
    provedor, AGENTS.md, Android, segurança), que fica no menu Iniciar.
- A ponte no Windows: SDK padrão `%LOCALAPPDATA%\Android\Sdk`, procura
  `adb.exe`/`emulator.exe` e cria os processos com `CREATE_NO_WINDOW` (sem
  isso cada adb abriria um console, já que a ponte roda no pythonw).
- Armadilhas do instalador: `#define` do ISPP com aspas simples (com aspas
  duplas o `""` vira `"`); `lzma2/ultra64` com várias threads estoura a
  memória do ISCC (32 bits) → `lzma2/max` + `LZMAUseSeparateProcess`; o
  `.iss` e o `.ps1` precisam de UTF-8 **com BOM** (senão os acentos quebram);
  em modo silencioso a página da licença precisa ser pulada (senão o Inno
  aborta com "Failed to proceed to next wizard page"); `tempfile.mkdtemp`
  (Python 3.13+ no Windows) cria pasta com ACL só do dono e, rodando elevado,
  o SDK ficava inacessível ao usuário ("adb não encontrado") → `os.makedirs`
  + `icacls /reset` no SDK.
- Instalador: extensão unpacked com `declarativeNetRequest` (uBO Lite) grava os
  rulesets indexados em `<extensão>/_metadata/generated_indexed_rulesets`;
  em `Program Files` o usuário não escreve e o Chrome acusa
  "ublock-filters.json: Internal error while parsing rules" (o erro é de
  escrita, não de parse). Dar escrita só no `_metadata` não basta: a cada
  carregamento o Chrome apaga o `_metadata` vazio (`MaybeCleanupMetadataFolder`)
  e recusa arquivos extras nele. Por isso o instalador põe o uBO Lite em
  `%LOCALAPPDATA%\Goatai\extensions\ublock_origin_lite` (por usuário, como o
  perfil); o `--load-extension` dos atalhos aponta para lá.
- Passo a passo completo para gerar o instalador em outro PC:
  `docs/BUILD_WINDOWS.md` → "Instalador".
- Teste na VM `win11` (libvirt) pelo QEMU guest agent (`guest-exec` como
  SYSTEM); para rodar como o usuário: tarefa agendada com
  `LogonType Interactive` e `RunLevel Highest`.
- Bloqueador no Windows: o Chromium **ignora**
  `extensions/external_extensions.json` (só lê o registro do Windows; o JSON
  vale para Linux/macOS) e o uBlock Origin clássico (MV2) não carrega nesta
  revisão. O pacote e o instalador embutem o **uBlock Origin Lite** (MV3) em
  `extensions/ublock_origin_lite` (CRX oficial da Web Store, `_metadata`
  removido, 31,7 MB) e os launchers passam no `--load-extension`. O ID
  unpacked depende do caminho (o manifest do CRX não tem `key`).
- Pendente: assinatura de código (sem ela o SmartScreen avisa),
  `mini_installer` e o painel Android depender de `adb`/emulador (o
  instalador já baixa o SDK).

## Vídeo / VA-API (performance)

- O build é **component** e o `va_stubs.cc` é compilado em três DSOs
  (`libcontent.so`, `libmedia_gpu.so`, `libcomponents_viz_service.so`). Os
  ponteiros dos stubs eram `static` (internos), então só a cópia inicializada
  pelo `gpu_main` (libcontent) funcionava; a cópia do `libmedia_gpu.so` ficava
  zerada.
- Nos codecs **VP9/AV1** o destrutor de `ScopedVABuffer` roda dentro do
  `libmedia_gpu.so` e chamava `vaDestroyBuffer` pelo stub local (NULL) →
  SIGSEGV no processo GPU → fallback para software (dav1d/libvpx) → YouTube
  travado. H.264 escapava porque usa outro caminho de destruição de buffers.
- Correção: `tools/generate_stubs/generate_stubs.py` emite os ponteiros como
  globais com `visibility("default")`, compartilhando uma única tabela entre os
  DSOs. Verificação: `chrome://gpu` deve mostrar
  **Video Decode: Hardware accelerated**; nos media-internals o decoder deve
  ser `VaapiVideoDecoder`, sem "fallback after initial decode error".
- Se um dia o build virar **não-component**, o problema deixa de existir por
  construção (uma única cópia dos stubs); além disso o build non-component
  tende a ser mais rápido (sem indireções de PLT/componentes).
- **Stutter de YouTube / 1 fps (v0.6.5)**: builds **não-branded** aplicam por
  padrão o `testing/variations/fieldtrial_testing_config.json` (milhares de
  estudos experimentais de teste). Isso quebrava o render da página
  (~1 fps com o vídeo pausado), o clipboard entre apps e gerava flags V8
  inexistentes (`V8Flag_scavenger_direct_old_allocation` em cada processo).
  O build component e `dcheck_always_on=true` (default de build não-oficial;
  crashava em `layer_tree_view.cc` por acúmulo de presentation callbacks)
  agravavam.
- Correção: build **release non-component** em `out/Release` com
  `disable_fieldtrial_testing_config=true` e `dcheck_always_on=false`
  (`scripts/build-release.sh`); launcher/atalho apontam para ele e passam
  `--disable-field-trial-config`. Validado com cópia do perfil real: YouTube
  1080p, **0 frames perdidos** em 8 s, renderer ~15%, GPU ~9% e clipboard ok.

## Privacidade / telemetria

- Build não-branded, sem `use_official_google_api_keys`: UMA, upload de
  crash, variations e RLZ **não** estão ativos; não é o pipeline comercial do
  Chrome.
- Auditoria ociosa (perfil temp, extensões off, about:blank) mostrou:
  `update.googleapis.com`, CDNs `gvt1` (component updater),
  `clients2.google.com/time` (Network Time), warm-up do Google
  (`www.google.com/search/warmup.html`, `async/folae`) e `fonts.gstatic.com`.
  Nada de UMA/crash/variations.
- Se quiser cortar: `--disable-component-update`,
  `--disable-background-networking`, trocar o motor de busca.

## Testes e armadilhas do ambiente

- **Use perfil temporário**; nunca o `.run/profile`.
- `/tmp` é tmpfs de 9.7 GB: perfis de teste enchem rápido; limpe
  `/tmp/opencode/<perfis>` após usar. "database or disk is full" derruba o
  browser (shortcuts DB).
- Janela em multi-monitor: `xdotool getwindowgeometry` pode dar posição
  `1920,0`; clicks precisam do offset da janela. Prefira `import -window <id>`
  para capturar.
- A janela pode ser redimensionada pelo niri (936/1888 px); escolha a janela
  com `WIDTH > 600` e ignore os helpers 10x10.
- Side panel: o botão da toolbar é uma **ação WebUI fixada**; o clique chega
  via `SidePanelCoordinator::Toggle`. Para testar sem clique, use
  `--goatai-open-chat` (switch de dev).
- O painel da IA precisa de `--load-extension`; o launcher já passa.
- `--ozone-platform=x11` para capturas/clicks via XWayland; sem ele a janela é
  Wayland e o xdotool não a vê.
- Build com paralelismo alto já derrubou o PC; use `-j 8`.
- `gn gen` quebra se o rename do binário não ajustar `chrome_symbols` e
  `section_embedded`.
- WebUI normal (`content::WebUIController`) tem `chrome.send`; TopChrome/
  BrowserUI não tem. Por isso o painel usa página de extensão.
- `CustomCornersBackground` + layer: `fills_bounds_opaquely` deve ser false.
- Extensão unpacked: ID depende do caminho; mantenha o caminho estável.

## Comandos úteis

```bash
# build + rodar (dev, component)
./scripts/build.sh -j 8
./scripts/run.sh
# build release non-component (uso real)
./scripts/build-release.sh -j 12

# patch
git -C src add -N <novos>
git -C src diff --binary -p > branding/patches/goatai-branding.patch
git -C src apply --reverse --check ../branding/patches/goatai-branding.patch

# appimage
./scripts/package-appimage.sh

# release
VERSION=... ; git tag -a vX.Y.Z -m "..." && git push origin main vX.Y.Z
gh release create vX.Y.Z --title ... --notes ... [asset]
```

## Próximos passos possíveis

- Build Windows + `mini_installer` (máquina Windows).
- Streaming das respostas da IA.
- Confirmação antes de `type`/`click` sensíveis e botão "parar".
- Build release não-componente para um AppImage menor.
