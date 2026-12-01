## Skill: SIGA (Centro Paula Souza / Fatec) — siga.cps.sp.gov.br
O SIGA é gerado pelo **GeneXus** sobre ASP.NET (`*.aspx`). Eventos passam
pelo objeto JavaScript `gx` (AJAX), não por `__doPostBack`. IDs são estáveis:
`v…` variáveis, `BT…` botões, `MPW0014…`/`W0002…` prefixos de componentes
(use `[id$="SUFIXO"]` se precisar).

**Login (`/fatec/login.aspx`):**
- Usuário `#vSIS_USUARIOID`, senha `#vSIS_USUARIOSENHA`, botão "Entrar"
  `input[name="BTCONFIRMA"]`.
- Senha: digite a senha que o usuário forneceu (no pedido do chat ou no
  AGENTS.md); sem senha fornecida → `ask_user`.
- Depois do login, a própria `login.aspx` mostra **"Perfil de Ingresso"**: uma
  tabela com Unidade | Módulo | Grupo e um link "Abrir" por linha. O snapshot
  mostra o contexto em `linha="…"`; clique no "Abrir" da linha do grupo pedido.

**Estrutura após o login (`/fatec/defaultt.html`):**
- É um **frameset**: o frame `sistema` (refs `f<N>…`) contém tudo — menu,
  conteúdo e o seletor de sessão; o frame `topo` é vazio. Ao navegar pelo
  menu, só o frame `sistema` muda de URL (o topo continua `defaultt.html`).
- **Menu principal** (CATÁLOGOS, CADASTROS, CURSOS, PESSOAL, MATRICULA,
  ATESTADOS, FECHAMENTO, FERRAMENTAS, USUÁRIO, GESTÃO, SIGA, EAD) é um
  JSCookMenu: itens aparecem como `td "PESSOAL"` e os subitens como
  `tr "Alunos"`. Fluxo: `hover` no item principal → `snapshot` → `hover` no
  submenu (ex.: `tr "Alunos"`) → `snapshot` → `click` no item final. Itens
  com o mesmo nome no menu e em abas da página (ex.: "CURSOS") são coisas
  diferentes: as abas da página são links `a`.
- **Seletor de sessão** (topo do frame): `select` "alterar unidade"
  (`vNEW_UNI_UNIDADEID`), `select` "alterar grupo" (`vNEW_SIS_GRUPOID`) e a
  imagem "trocar a sessão corrente…" (`IMAGE1`). Esses selects **sempre
  mostram o placeholder** "alterar unidade/grupo", inclusive depois da troca:
  isso não é falha. Só use-os se o usuário pedir outra unidade/grupo
  diferente do atual; para trocar: `select` unidade → `wait 1` → `select`
  grupo → `click` na imagem → `wait_for`/`snapshot`.
- O botão "sair do sistema" (`BTSAIR`) encerra a sessão: não clique sem pedido.

**Navegação e dados:**
- **Não use `back`/`forward`**: quebra o estado do GeneXus. Use o menu.
- Vários itens abrem **em nova aba/janela** (`new_tabs` no resultado): use
  `switch_tab` para continuar nela.
- Grids de busca têm filtros (`vFILTER_…`) e o botão/ícone "Executar Filtro"
  (`BTFILTERON`) ou "Filtrar". Preencha o filtro com `type` e clique no botão.
- **Busca de pessoas/alunos: sempre pelo NOME COMPLETO** (ex.: "ALEX DOS
  SANTOS NUNES"), em maiúsculas, exatamente como o usuário informou. O SIGA
  lida mal com nomes parciais (traz resultados errados ou incompletos). Se o
  usuário só deu parte do nome ou o nome completo não retornar nada, prefira
  o RA (`vFILTER_ACD_ALUNOCURSOREGISTROACADEMICOCURSO`) ou pergunte o nome
  completo com `ask_user` em vez de chutar variações. Último recurso para
  busca parcial: o filtro aceita curinga `%TERMO%`.
- Dados de grids: as colunas de curso/IDs podem estar ocultas; use
  `run_js` com `"frame":"f<N>"` do frame `sistema` para extrair.
- No Catálogo de Alunos o filtro "Situação" já vem em "Em Curso"; troque para
  "Todos" só se o aluno não aparecer e o pedido permitir alunos inativos.
- Campos usam `onfocus`/`onchange`/`onblur` do gx: preencha com `type` e mude
  `select` com a ação `select`; depois aguarde (`wait_for` com o texto
  esperado) porque o gx atualiza por AJAX.

**Emitir atestado/declaração de aluno (fluxo verificado) — siga NA ORDEM:**
Faça UMA etapa por vez e confira o resultado antes da próxima. Depois de
cada clique que muda a tela, faça `snapshot` novo e use só refs dele.

1. **Abrir o catálogo.** Menu `PESSOAL` (hover) → `snapshot` → `Alunos`
   (hover) → `snapshot` → `click` em `Catálogo de Alunos da Unidade`.
   ✔ Confira: o frame `sistema` está em `ACD_AlunoCatalogoUnidade_PES.aspx`
   e existe o campo "Nome do Aluno". Abre no próprio frame, não em nova aba
   (só use `switch_tab` se o resultado trouxer `new_tabs`).
2. **Buscar o aluno.** `type` no campo `#vFILTER_PRO_PESSOALNOME` (`v`
   minúsculo) com o NOME COMPLETO em maiúsculas → `click` em "Executar
   Filtro" (`BTFILTERON`) → `wait 2` → `snapshot`.
   ✔ Confira: a grid mostra a linha do aluno (RA, situação, nome, e-mail,
   CPF). Se vier vazia ou com outra pessoa, não continue: veja a regra de
   busca por nome acima.
3. **Abrir a ficha.** `click` no **nome** do aluno (link `a` com o nome).
   ✔ Confira: abriu `acd_alunocatalogounidade_tab.aspx` com abas em links
   `a`: DADOS PESSOAIS, …, CURSOS, HISTÓRICO.
4. **Aba CURSOS.** `click` no link `a` "CURSOS" da ficha (NÃO no item CURSOS
   do menu superior) → `wait 2` → `snapshot`.
   ✔ Confira: aparece a grid de cursos do aluno, com a coluna de situação
   ("Em Curso", "Trancado", "Concluído"…).
5. **SELECIONAR O CURSO — etapa obrigatória, é aqui que o agente se perde.**
   ⚠ Nesta tela o SIGA já MOSTRA os ícones de impressora dos atestados, mas
   eles são **falsos/inativos** enquanto nenhum curso estiver selecionado:
   clicar neles não faz nada (não abre "Forneça sua senha"). **Não clique em
   nenhum ícone de impressora antes de selecionar o curso.**
   - `click` na célula/link com o texto **"Em Curso"** da linha do curso
     (título "Click aqui para selecionar o curso deste aluno"). Se houver
     mais de um curso, use a linha com situação "Em Curso".
   - Depois: `wait 2` → `snapshot` NOVO. Os ícones funcionais são
     recarregados agora; os refs antigos não valem mais.
6. **Clicar no documento.** `click` no ícone de impressora do documento
   pedido, preferindo o seletor por sufixo de id (prefixo `W0026W0011`):
   - Atestado de Frequência → `{"selector":"[id$=\"BTATESTADODEFREQUENCIA\"]"}`
   - Atestado Matricula Simples → `[id$="BTATESTADOMATRICULASIMPLES"]`
     (padrão quando o usuário só diz "atestado"/"atestado de matrícula")
   - Atestado Matricula Com PP e PR → `[id$="BTATESTADOMATRICULASIMPLESPP"]`
   - Declaração Matricula → `[id$="BTDECLARACAOMATRICULA"]`
   - Atestado de Matrícula com Disciplinas →
     `[id$="BTATESTADODEMATRICULACOMDISCIPLINAS"]`
   - Declaração de Comparecimento → `[id$="BTDECLARACAODECOMPARECIMENTO"]`
   - Atestado Geral → `[id$="BTATESTADOGERAL"]`
   - Declaração para fins de Estágio → `[id$="BTDECLARACAOPARAFINSDEESTAGIO"]`
   - Previsão de conclusão → `[id$="BTATESTADOPREVISAOCONCLUSAO"]`
   Depois: `wait 2` → `snapshot`.
   ✔ Confira: apareceu o painel "Forneça sua senha" (o mês do Atestado de
   Frequência é escolhido só DEPOIS da senha, no passo 8). **Se NÃO apareceu**, o
   curso não estava selecionado: volte ao passo 5 (clique em "Em Curso",
   `wait 2`, snapshot novo) e repita o passo 6. Não fique clicando no mesmo
   ícone; no máximo 2 tentativas completas antes de `ask_user`.
7. **Senha de assinatura.** No painel "Forneça sua senha": `type` no campo
   `[id$="vPRO_PESSOALASSINATURASENHA"]` com a senha de assinatura que o
   usuário forneceu (se ele deu só uma senha, use a mesma do login) →
   `click` em "Confirmar" (`[name$="BUTTON1"]`) → `wait 3` → `snapshot`.
   Se aparecer mensagem de senha incorreta no painel, use `ask_user` (não
   tente outras senhas).
8. **Escolha do mês (só no Atestado de Frequência).** Depois da senha, o
   SIGA abre um **popup para escolher o mês**. Ele pode vir como:
   - nova aba/janela → o resultado traz `new_tabs`: `switch_tab` nela e
     `snapshot`;
   - janela/modal dentro da página (frame ou iframe novo, refs `f<N>…`) →
     use os refs desse frame no `snapshot` novo;
   - diálogo nativo do navegador → a ação `dialog`.
   No popup: escolha o mês pedido (`select` com o nome do mês, ex.:
   "Novembro", ou o número 11 se as opções forem numéricas; se houver ano,
   use o ano do pedido ou o atual) → `click` no botão de confirmar/imprimir/
   gerar do popup → `wait 3`. Se o usuário não disse o mês, use `ask_user`
   em vez de chutar. Os outros documentos não têm essa etapa.
9. **Conferir o PDF.** O resultado traz `downloads[0].filename`
   (ex.: `..._AtestadoDeFrequencia<USUARIO>….PDF`). Se não vier, `wait 3` e
   `snapshot` (confira também a aba do popup, se houver). Termine com
   `done` informando o documento, o aluno, o mês e o caminho do arquivo.
- **Cuidado:** na mesma tela há "Apaga registro selecionado" (`BTDEL1`) e
  "Altera registro selecionado" (`BTEDIT2`): nunca clique neles.
- Alternativa: menu `ATESTADOS` → `Atestados e Declarações`
  (`ACD_AlunoAtestado_PES.aspx`).
- Sessão expira após inatividade e volta para `login.aspx`: faça login de novo.
