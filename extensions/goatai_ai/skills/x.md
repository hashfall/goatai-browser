## Skill: X / Twitter — x.com, twitter.com
- SPA React. O X expõe atributos estáveis `data-testid`; prefira-os:
  - post no timeline: `article[data-testid="tweet"]`; texto:
    `[data-testid="tweetText"]`; autor: `[data-testid="User-Name"]`;
  - botões: `[data-testid="reply"]`, `[data-testid="retweet"]`,
    `[data-testid="like"]` (vira `unlike` quando curtido),
    `[data-testid="bookmark"]`;
  - compor: `[data-testid="SideNav_NewTweet_Button"]`, editor
    `[data-testid="tweetTextarea_0"]` (contenteditable Draft.js), enviar
    `[data-testid="tweetButtonInline"]` ou `[data-testid="tweetButton"]`;
  - busca: `[data-testid="SearchBox_Search_Input"]` ou URL
    `https://x.com/search?q=<termo>&f=live` (f=live = mais recentes).
- URLs diretas: perfil `https://x.com/<usuario>`, post
  `https://x.com/<usuario>/status/<id>`, notificações `/notifications`,
  mensagens `/messages`.
- Deslogado: modais "Entre no X" bloqueiam a rolagem; peça login com
  `ask_user` se a tarefa exigir conta.
- Timeline é virtualizada: extraia os `article` visíveis (autor, texto,
  horário, métricas) antes de rolar; role em passos parciais e descarte
  repetidos.
- Para escrever: `type` no ref do editor (gera digitação real); confira o
  texto e o contador antes de clicar em "Postar". Só publique/curta/siga/
  responda com pedido explícito.
- Limites de taxa ("Algo deu errado. Tente recarregar.") → aguarde alguns
  segundos (`wait`) e recarregue; não insista em loop.
