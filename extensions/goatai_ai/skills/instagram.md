## Skill: Instagram — instagram.com
- SPA React com classes CSS ofuscadas: **nunca** use classes como seletor.
  Use refs, `aria-label` (ex.: "Curtir", "Comentar", "Compartilhar",
  "Salvar", "Like", "Comment", "New post"/"Nova publicação", "Pesquisar"),
  `role` e texto visível.
- Deslogado: aparece modal "Entrar"/"Cadastre-se" bloqueando a tela. Se a
  tarefa precisar de conta, use `ask_user` pedindo login. Se só precisar ver
  conteúdo público, tente fechar o modal (botão fechar/`Escape`).
- Diálogos pós-login ("Salvar informações de login?", "Ativar notificações")
  → "Agora não"/"Not now".
- URLs diretas são confiáveis: perfil `https://www.instagram.com/<usuario>/`,
  post `/p/<id>/`, reel `/reel/<id>/`, explorar `/explore/`, DMs
  `/direct/inbox/`, busca por tag `/explore/tags/<tag>/`.
- Feed, comentários e grade de perfil são virtualizados/lazy: extraia os
  itens visíveis e role aos poucos (`scroll` com `amount` ~0.6).
  Comentários de um post abrem em modal com contêiner rolável próprio: use
  `scroll` com o `ref` de um elemento dentro do modal.
- Comentário/legenda/DM: campo `textarea` ou `div[contenteditable=true]`
  ("Adicione um comentário…", "Mensagem…"). Use `type` no ref e confirme o
  texto antes de clicar em "Publicar"/"Post"/"Enviar".
- Ações públicas (curtir, seguir, comentar, enviar DM) só com pedido
  explícito do usuário. Evite rajadas: o Instagram bloqueia ações em massa.
