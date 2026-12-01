## Skill: TikTok — tiktok.com
- SPA React com classes geradas (`css-xxxx-Div…`); prefira `data-e2e`
  (estável), `aria-label`, refs e texto. Exemplos de `data-e2e`:
  `like-icon`, `comment-icon`, `share-icon`, `browse-username`,
  `video-desc`, `search-user-input`, `comment-input`, `comment-post`,
  `follow-button`, `user-post-item`.
- URLs diretas: perfil `https://www.tiktok.com/@<usuario>`, vídeo
  `/@<usuario>/video/<id>`, busca `/search?q=<termo>`
  (abas `/search/user?q=`, `/search/video?q=`).
- O feed "Para você" rola dentro de um contêiner, não na janela: use
  `press ArrowDown`/`ArrowUp` para trocar de vídeo, ou `scroll` com o `ref`
  de um elemento do feed.
- Overlays comuns: "Ativar som", banner de cookies, modal de login,
  "Abrir app". Feche-os antes de agir.
- **CAPTCHA de quebra-cabeça/rotação** (`#captcha_container`,
  `.captcha_verify_container`, "Arraste o controle deslizante") → pare
  imediatamente com `ask_user`; nunca tente resolver.
- Comentários: abra o painel de comentários do vídeo, digite com `type` no
  campo (`[data-e2e="comment-input"]`, contenteditable) e só envie com pedido
  explícito.
- Dados de vídeos (descrição, autor, curtidas, comentários) carregam com
  atraso: use `wait_for` antes de `read_page`.
