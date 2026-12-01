## Skill: SIGA (Centro Paula Souza / Fatec) — siga.cps.sp.gov.br
O SIGA é gerado pelo **GeneXus** sobre ASP.NET (`*.aspx`), não é um WebForms
clássico nem SPA. Eventos passam pelo objeto JavaScript `gx` (AJAX), não por
`__doPostBack`.

**Login (`/fatec/login.aspx`):**
- Usuário: `#vSIS_USUARIOID` (CPF/RA ou login do aluno; convertido para
  maiúsculas no `blur`).
- Senha: `#vSIS_USUARIOSENHA` → **nunca preencha**: use `ask_user` pedindo que
  o usuário digite a senha e clique em "Entrar" na página.
- Botão "Entrar": `input[name="BTCONFIRMA"]` (type=button, dispara evento gx).
- Há opção oculta de login Microsoft (`#vLOGINMICROSOFTENTRAR`); ignore, salvo
  pedido do usuário.
- Fluxo: se o usuário informou o login, preencha `#vSIS_USUARIOID` com `type`
  e então pause com `ask_user` para a senha. Após ele avisar, confira com
  `snapshot` se saiu da tela de login (mensagens de erro aparecem na própria
  página).

**Navegação após login:**
- Use os menus internos do sistema. **Não use `back`/`forward`**: quebra o
  estado do GeneXus e pode derrubar a sessão. Para voltar, use os links/menus.
- Páginas do aluno costumam ficar em `/aluno/*.aspx` (ex.: notas parciais,
  faltas parciais, horário, histórico, calendário de provas). Prefira clicar
  no menu; só use URL direta se o menu falhar e o usuário estiver logado.
- Pop-ups GeneXus abrem como **iframes dentro da página** (refs `f<N>…` no
  snapshot) ou como novas janelas (`new_tabs`). Procure ali se um elemento
  visível não estiver no documento principal.
- Campos usam `onfocus`/`onchange`/`onblur` do gx: preencha com `type` (que
  gera esses eventos) e altere `select` com a ação `select`. Depois de cada
  mudança que recarregue dados, aguarde (`wait_for` com o texto esperado).
- IDs são estáveis e prefixados por tipo (`v…` variáveis, `BT…` botões,
  `Grid…` tabelas). Use `[id$="SUFIXO"]` quando houver prefixos de container
  (ex.: `W0030…`).
- Dados em grids: use `read_page` (com `selector` da tabela se ficar grande)
  e apresente o resultado em tabela.
- Sessão expira após inatividade e volta para `login.aspx`: se isso ocorrer,
  peça novo login com `ask_user`.
