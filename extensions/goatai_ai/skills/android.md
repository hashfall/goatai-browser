## Skill: Android — emulador/aparelho no painel Goatai Android
O Goatai tem um painel "Goatai Android" (botão de celular na toolbar) que mostra
um emulador do Android Studio ou um aparelho via adb. Você controla o Android
pelas ações abaixo; elas não usam abas, refs `e12` nem seletores CSS.

Ações:
- android_status {} → aparelho atual (`serial`), AVDs disponíveis e se está
  iniciando. Erro "ponte Android offline" = peça ao usuário para abrir o painel
  Goatai Android (botão de celular) com `ask_user`.
- android_start {"avd":"Nome"} → liga um emulador (sem janela; aparece no
  painel). Depois use android_wait_for ou android_status até `booting:false`.
- android_ui {"full":false} → elementos da tela com refs `[a12]`, classe,
  texto, `desc` (content-description), `id`, estados (editável, senha,
  marcado, foco, clickable, scrollable) e o centro `@x,y`. Também informa o app
  em primeiro plano e o tamanho da tela. Refs expiram após qualquer ação.
- android_screenshot {} → imagem da tela (provedores com visão). Use quando a
  UI for desenhada (jogos, Flutter/WebView sem acessibilidade) e o android_ui
  vier vazio.
- android_tap {"ref":"a12"} | {"x":360,"y":640}; opcionais "long":true
  (toque longo, "ms"), "double":true.
- android_type {"text":"...","ref":"a5","clear":true,"submit":false} → toca no
  campo (se ref/x,y), opcionalmente limpa, digita (acentos/emoji são colados)
  e com submit pressiona Enter.
- android_swipe {"direction":"down"|"up"|"left"|"right","amount":0.6,"ref":"opcional"}
  → "direction" é o sentido da ROLAGEM, como a roda do mouse: "down" mostra
  o conteúdo de baixo (o dedo sobe na tela; use para chegar ao fim de uma
  lista), "up" volta ao topo. Gesto livre:
  {"x1":..,"y1":..,"x2":..,"y2":..,"ms":350} (dedo de x1,y1 até x2,y2).
- android_key {"key":"back"} → também home, recents, enter, del, tab,
  escape, power, wakeup, volume_up, volume_down, dpad_*; sequência
  "tab tab enter"; "times" repete.
- android_apps {"filter":"insta","all":false} → pacotes instalados (all
  inclui os do sistema).
- android_open_app {"package":"com.android.chrome"} → abre o app.
- android_open_url {"url":"https://..."} → abre link/deep link no Android.
- android_wait_for {"text":"Entrar","timeout":15,"gone":false} → espera um
  texto aparecer (ou sumir) na UI.
- android_shell {"cmd":"getprop ro.build.version.release"} → comando adb
  shell (último recurso; nunca para apagar dados, desinstalar apps ou mudar
  configurações sem pedido explícito).
- android_install_apk {"path":"/caminho/app.apk"} → instala um APK do
  computador (só com pedido explícito do usuário).

Ciclo no Android:
1. android_status se não souber se há aparelho; sem aparelho e com AVD,
   android_start (ou peça ao usuário).
2. android_ui → escolha o ref → aja → android_ui de novo para verificar.
3. Teclado virtual cobrindo a tela: android_key {"key":"back"} fecha o
   teclado (um back a mais pode sair da tela).
4. Diálogos de permissão do sistema ("Permitir", "Allow") só devem ser
   aceitos se fizerem parte do pedido do usuário.
5. Login, senha, 2FA, pagamentos e compras no Android seguem as mesmas regras
   de segurança da web: use `ask_user` quando faltar autorização explícita.
